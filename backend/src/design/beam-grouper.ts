import type { BeamElement, BeamGroup, BeamDirection, EtabsModel, Joint, SupportInfo } from '../types/index.js';

const TOLERANCE = 0.05; // metros — tolerancia para colinealidad

// ─── Agrupar elementos Frame colineales en vigas reales ───────────────────────
//
// Una "viga real" es la secuencia de elementos Frame consecutivos que:
//   1. Pertenecen al mismo piso (Story)
//   2. Sus nodos están alineados en el mismo eje (X o Y) con la tolerancia dada
//   3. Son consecutivos: el nodo J de un elemento coincide con el nodo I del siguiente
//
export function groupBeamElements(model: EtabsModel): BeamGroup[] {
  const { beamElements, joints } = model;
  const groups: BeamGroup[] = [];
  const processed = new Set<number>();

  for (const elem of beamElements) {
    if (processed.has(elem.uniqueName)) continue;

    // BFS/chain: extender la cadena en ambas direcciones
    const chain = buildChain(elem, beamElements, joints, processed);
    if (chain.length === 0) continue;

    const group = buildGroup(chain, joints, model.sections, model.elementStations);
    if (group) groups.push(group);
  }

  return groups.sort((a, b) => {
    const s = a.story.localeCompare(b.story);
    if (s !== 0) return s;
    return a.id.localeCompare(b.id);
  });
}

// ─── Construir cadena de elementos consecutivos colineales ────────────────────
function buildChain(
  start: BeamElement,
  allElements: BeamElement[],
  joints: Map<number, Joint>,
  processed: Set<number>
): BeamElement[] {
  const chain: BeamElement[] = [start];
  processed.add(start.uniqueName);

  const jiI = joints.get(start.ptI);
  const jiJ = joints.get(start.ptJ);
  if (!jiI || !jiJ) return chain;

  const dir = getDirection(jiI, jiJ);
  if (dir === 'diagonal') return chain; // no agrupar diagonales

  // Construir índice rápido: nodo → elementos del mismo piso
  const byStory = allElements.filter(
    e => e.story === start.story && !processed.has(e.uniqueName)
  );
  const byPtI = new Map<number, BeamElement[]>();
  const byPtJ = new Map<number, BeamElement[]>();
  for (const e of byStory) {
    if (!byPtI.has(e.ptI)) byPtI.set(e.ptI, []);
    if (!byPtJ.has(e.ptJ)) byPtJ.set(e.ptJ, []);
    byPtI.get(e.ptI)!.push(e);
    byPtJ.get(e.ptJ)!.push(e);
  }

  // Extender hacia adelante (siguiendo nodo J del último elemento)
  let tail = chain[chain.length - 1];
  while (true) {
    const next = findNext(tail.ptJ, byPtI, joints, dir, start.story);
    if (!next || processed.has(next.uniqueName)) break;
    chain.push(next);
    processed.add(next.uniqueName);
    tail = next;
    // Actualizar índice local
    byPtI.get(next.ptI)?.splice(byPtI.get(next.ptI)!.indexOf(next), 1);
  }

  // Extender hacia atrás (siguiendo nodo I del primer elemento)
  let head = chain[0];
  while (true) {
    const prev = findPrev(head.ptI, byPtJ, joints, dir, start.story);
    if (!prev || processed.has(prev.uniqueName)) break;
    chain.unshift(prev);
    processed.add(prev.uniqueName);
    head = prev;
    byPtJ.get(prev.ptJ)?.splice(byPtJ.get(prev.ptJ)!.indexOf(prev), 1);
  }

  return chain;
}

function findNext(
  ptJ: number,
  byPtI: Map<number, BeamElement[]>,
  joints: Map<number, Joint>,
  dir: BeamDirection,
  story: string
): BeamElement | undefined {
  const candidates = byPtI.get(ptJ) ?? [];
  for (const c of candidates) {
    if (c.story !== story) continue;
    const jI = joints.get(c.ptI);
    const jJ = joints.get(c.ptJ);
    if (!jI || !jJ) continue;
    if (getDirection(jI, jJ) === dir) return c;
  }
  return undefined;
}

function findPrev(
  ptI: number,
  byPtJ: Map<number, BeamElement[]>,
  joints: Map<number, Joint>,
  dir: BeamDirection,
  story: string
): BeamElement | undefined {
  const candidates = byPtJ.get(ptI) ?? [];
  for (const c of candidates) {
    if (c.story !== story) continue;
    const jI = joints.get(c.ptI);
    const jJ = joints.get(c.ptJ);
    if (!jI || !jJ) continue;
    if (getDirection(jI, jJ) === dir) return c;
  }
  return undefined;
}

// ─── Construir el BeamGroup a partir de la cadena ────────────────────────────
function buildGroup(
  chain: BeamElement[],
  joints: Map<number, Joint>,
  sections: Map<string, import('../types/index.js').BeamSection>,
  elementStations?: Map<number, import('../types/index.js').ElementStationInfo>
): BeamGroup | null {
  if (chain.length === 0) return null;

  const firstElem = chain[0];
  const lastElem  = chain[chain.length - 1];
  const jStart    = joints.get(firstElem.ptI);
  const jEnd      = joints.get(lastElem.ptJ);
  if (!jStart || !jEnd) return null;

  const dir = getDirection(jStart, jEnd);
  const axisValue = dir === 'X' ? jStart.y : jStart.x;

  const totalLength = chain.reduce((s, e) => s + e.length, 0);

  // Offsets acumulados de inicio de cada elemento
  const offsets: number[] = [];
  let acc = 0;
  for (const e of chain) {
    offsets.push(acc);
    acc += e.length;
  }

  // Sección predominante (usar la del primer elemento)
  const section = sections.get(firstElem.sectionName);
  if (!section) return null;

  // Nodos de todos los puntos de la viga (inicio de cada elemento + último nodo)
  const nodeCoords: { x: number; y: number }[] = chain.map(e => {
    const j = joints.get(e.ptI)!;
    return { x: j.x, y: j.y };
  });
  const jLast = joints.get(lastElem.ptJ)!;
  nodeCoords.push({ x: jLast.x, y: jLast.y });

  // ─── Apoyos: ancho de columnas/muros desde las estaciones de cara ─────────────
  const supports: SupportInfo[] = [];

  // Apoyo izquierdo: primera estación del primer elemento = cara derecha del apoyo izquierdo
  const stFirst = elementStations?.get(firstElem.uniqueName);
  const leftFace  = stFirst?.first  ?? 0;
  const leftWidth = leftFace * 2;    // asumiendo simetría (cara = mitad del apoyo)
  supports.push({
    position: 0,
    width: round2(Math.max(0.20, leftWidth)),
    label: 'Apoyo Izquierdo',
  });

  // Apoyos interiores: entre elementos consecutivos del grupo
  for (let i = 0; i < chain.length - 1; i++) {
    const stI = elementStations?.get(chain[i].uniqueName);
    const stJ = elementStations?.get(chain[i + 1].uniqueName);
    const rightFaceI = stI ? chain[i].length - stI.last : 0;  // mitad derecha del apoyo
    const leftFaceJ  = stJ?.first ?? 0;                        // mitad izquierda del apoyo
    const interiorWidth = round2(Math.max(0.20, rightFaceI + leftFaceJ));
    const globalPos = offsets[i + 1] - rightFaceI;
    supports.push({
      position: round2(globalPos),
      width: interiorWidth,
      label: `Apoyo Interior ${i + 1}`,
    });
  }

  // Apoyo derecho: última estación del último elemento
  const stLast = elementStations?.get(lastElem.uniqueName);
  const rightFace  = stLast ? lastElem.length - stLast.last : 0;
  const rightWidth = rightFace * 2;
  supports.push({
    position: round2(totalLength - Math.max(0.20, rightWidth)),
    width: round2(Math.max(0.20, rightWidth)),
    label: 'Apoyo Derecho',
  });

  // Longitud libre (entre caras extremas de apoyos)
  const clearLength = round2(
    (supports[supports.length - 1].position) - (supports[0].position + supports[0].width)
  );

  // ID única
  const label = dir === 'X'
    ? `y${round2(axisValue)}`
    : `x${round2(axisValue)}`;
  const id = `${firstElem.story}_${dir}_${label}_${round2(Math.min(jStart.x, jEnd.x, jStart.y, jEnd.y))}`;

  return {
    id,
    story: firstElem.story,
    direction: dir,
    axisValue,
    elements: chain,
    totalLength: round2(totalLength),
    section,
    offsets,
    nodeCoords,
    supports,
    clearLength: Math.max(0, clearLength),
  };
}

// ─── Utilidades ───────────────────────────────────────────────────────────────

function getDirection(jI: Joint, jJ: Joint): BeamDirection {
  const dx = Math.abs(jJ.x - jI.x);
  const dy = Math.abs(jJ.y - jI.y);
  if (dy < TOLERANCE && dx >= TOLERANCE) return 'X';
  if (dx < TOLERANCE && dy >= TOLERANCE) return 'Y';
  return 'diagonal';
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ─── Construir BeamGroup desde agrupación manual del usuario ─────────────────
export function buildGroupFromCustom(
  custom: { id: string; name: string; story: string; frameIds: number[]; sectionName: string },
  model: EtabsModel
): BeamGroup | null {
  const elements = custom.frameIds
    .map(id => model.beamElements.find(e => e.uniqueName === id))
    .filter((e): e is BeamElement => e !== undefined);

  if (elements.length === 0) return null;

  // Ordenar frames por conectividad (cadena)
  const ordered = orderFramesByChain(elements);

  const firstElem = ordered[0];
  const lastElem  = ordered[ordered.length - 1];
  const jStart = model.joints.get(firstElem.ptI);
  const jEnd   = model.joints.get(lastElem.ptJ);
  if (!jStart || !jEnd) return null;

  // Dirección dominante (tolerante a pequeñas diagonales)
  const dx = Math.abs(jEnd.x - jStart.x);
  const dy = Math.abs(jEnd.y - jStart.y);
  const direction: BeamDirection = dx >= dy ? 'X' : 'Y';
  const axisValue = direction === 'X' ? jStart.y : jStart.x;

  const totalLength = round2(ordered.reduce((s, e) => s + e.length, 0));

  const offsets: number[] = [];
  let acc = 0;
  for (const e of ordered) { offsets.push(acc); acc += e.length; }

  const section = model.sections.get(custom.sectionName)
               ?? model.sections.get(firstElem.sectionName);
  if (!section) return null;

  const nodeCoords: { x: number; y: number }[] = ordered.map(e => {
    const j = model.joints.get(e.ptI)!;
    return { x: j.x, y: j.y };
  });
  nodeCoords.push({ x: jEnd.x, y: jEnd.y });

  // Apoyos (mismo algoritmo que buildGroup)
  const supports: SupportInfo[] = [];
  const stFirst = model.elementStations?.get(firstElem.uniqueName);
  const leftFace  = stFirst?.first ?? 0;
  supports.push({ position: 0, width: round2(Math.max(0.20, leftFace * 2)), label: 'Apoyo Izquierdo' });

  for (let i = 0; i < ordered.length - 1; i++) {
    const stI = model.elementStations?.get(ordered[i].uniqueName);
    const stJ = model.elementStations?.get(ordered[i + 1].uniqueName);
    const rightFaceI = stI ? ordered[i].length - stI.last : 0;
    const leftFaceJ  = stJ?.first ?? 0;
    const globalPos  = offsets[i + 1] - rightFaceI;
    supports.push({
      position: round2(globalPos),
      width: round2(Math.max(0.20, rightFaceI + leftFaceJ)),
      label: `Apoyo Interior ${i + 1}`,
    });
  }

  const stLast = model.elementStations?.get(lastElem.uniqueName);
  const rightFace = stLast ? lastElem.length - stLast.last : 0;
  supports.push({
    position: round2(totalLength - Math.max(0.20, rightFace * 2)),
    width: round2(Math.max(0.20, rightFace * 2)),
    label: 'Apoyo Derecho',
  });

  const clearLength = round2(
    supports[supports.length - 1].position - (supports[0].position + supports[0].width)
  );

  return {
    id: custom.id,
    story: custom.story,
    direction,
    axisValue,
    elements: ordered,
    totalLength,
    section,
    offsets,
    nodeCoords,
    supports,
    clearLength: Math.max(0, clearLength),
  };
}

// Ordenar frames por conectividad (ptJ de un frame = ptI del siguiente)
function orderFramesByChain(elements: BeamElement[]): BeamElement[] {
  if (elements.length <= 1) return [...elements];
  const ptJSet = new Set(elements.map(e => e.ptJ));
  const starts = elements.filter(e => !ptJSet.has(e.ptI));
  let current = starts[0] ?? elements[0];
  const ordered: BeamElement[] = [current];
  const remaining = new Map(elements.map(e => [e.uniqueName, e]));
  remaining.delete(current.uniqueName);

  while (remaining.size > 0) {
    const next = [...remaining.values()].find(e => e.ptI === current.ptJ)
              ?? [...remaining.values()].find(e => e.ptJ === current.ptJ);
    if (!next) break;
    ordered.push(next);
    remaining.delete(next.uniqueName);
    current = next;
  }
  // Añadir desconectados al final
  for (const e of remaining.values()) ordered.push(e);
  return ordered;
}
