import type { BeamElement, BeamGroup, BeamDirection, EtabsModel, Joint, SupportInfo, GridLines } from '../types/index.js';

const TOLERANCE = 0.05;        // m — colinealidad
const SUPPORT_TOL = 0.03;      // m — un face offset ≥ 3 cm indica columna/muro real
const AXIS_SNAP_TOL = 0.5;     // m — máximo offset entre eje del grupo y gridLine para asignar nombre

// ─── Agrupar elementos Frame colineales en vigas reales ───────────────────────
export function groupBeamElements(model: EtabsModel): BeamGroup[] {
  const { beamElements, joints } = model;
  const groups: BeamGroup[] = [];
  const processed = new Set<number>();

  for (const elem of beamElements) {
    if (processed.has(elem.uniqueName)) continue;
    const chain = buildChain(elem, beamElements, joints, processed);
    if (chain.length === 0) continue;
    const group = buildGroup(chain, joints, model.sections, model.elementStations);
    if (group) groups.push(group);
  }

  // Asignar nombres "V-<eje>" usando los gridLines de ETABS. Si dos grupos
  // caen sobre el mismo eje (mismo story + mismo axisLabel), se agrega sufijo
  // incremental (V-A, V-A', V-A'') por orden del axisValue para que el
  // ingeniero los distinga aunque ETABS los haya modelado paralelos.
  assignGroupNames(groups, model.gridLines);

  return groups.sort((a, b) => {
    const s = a.story.localeCompare(b.story);
    if (s !== 0) return s;
    return a.id.localeCompare(b.id);
  });
}

// ─── Nombres "V-<eje>" / "N-<n>" con dedup por eje repetido en el mismo piso ──
//
// Convención (NSR-10 Colombia, pedida por el ingeniero):
//   · VIGAS (prefijo V): nombre = eje de la grilla ETABS por el que pasan.
//       - En dirección X → eje perpendicular es alfabético (A, B, C…) → V-A, V-B
//       - En dirección Y → eje perpendicular es numérico (1, 2, 3…)   → V-2, V-3
//   · NERVIOS (prefijo N): numerados secuencialmente por dirección+piso,
//       siguiendo la convención del eje al que son paralelos:
//       - Dirección X (paralelo a ejes X numéricos)   → N-1, N-2, N-3…
//       - Dirección Y (paralelo a ejes Y alfabéticos) → N-A, N-B, N-C…
//
// Clasificación viga/nervio: por prefijo del sectionName (ETABS no distingue
// nervios de vigas en su `designType`, que es "Beam" para ambos). Se usa el
// prefijo convencional del nombre de sección: "V_…" = viga, "N_…" = nervio.
// Fallback: ancho < 0.15 m → nervio.
function assignGroupNames(groups: BeamGroup[], gridLines: GridLines): void {
  // Paso 1: clasificar + nombrar inicialmente
  for (const g of groups) {
    const isJoist = classifyAsJoist(g);
    const { axisLabel } = resolveAxisLabel(g, gridLines);
    g.axisLabel = axisLabel;

    if (!isJoist) {
      // Viga: nombre por eje de la grilla; sin match claro → V-SE+ordenada
      g.name = axisLabel
        ? `V-${axisLabel}`
        : `V-SE${round1(g.axisValue)}`;
    }
    // Los nervios se numeran en el paso 2 (requiere orden por story+dir+axisValue)
  }

  // Paso 2: dedup por (story, axisLabel) para VIGAS. Si dos vigas distintas
  // caen sobre el mismo eje (vigas de borde paralelas en ETABS) la 2ª/3ª
  // llevan sufijo ' / '' para distinguirlas.
  const byKey = new Map<string, BeamGroup[]>();
  for (const g of groups) {
    if (classifyAsJoist(g)) continue;
    if (!g.axisLabel) continue;
    const key = `${g.story}||${g.axisLabel}`;
    const arr = byKey.get(key) ?? [];
    arr.push(g);
    byKey.set(key, arr);
  }
  for (const arr of byKey.values()) {
    if (arr.length < 2) continue;
    arr.sort((a, b) => a.axisValue - b.axisValue);
    for (let i = 1; i < arr.length; i++) {
      arr[i].name = `V-${arr[i].axisLabel}${"'".repeat(i)}`;
    }
  }

  // Paso 3: NERVIOS numerados secuencialmente por (story, direction). N-1 para
  // dir X (sigue convención numérica), N-A para dir Y (convención alfabética).
  const joistBuckets = new Map<string, BeamGroup[]>();
  for (const g of groups) {
    if (!classifyAsJoist(g)) continue;
    const key = `${g.story}||${g.direction}`;
    const arr = joistBuckets.get(key) ?? [];
    arr.push(g);
    joistBuckets.set(key, arr);
  }
  for (const [key, arr] of joistBuckets) {
    arr.sort((a, b) => a.axisValue - b.axisValue);
    const direction = key.split('||')[1] as BeamDirection;
    arr.forEach((g, idx) => {
      g.name = direction === 'X'
        ? `N-${idx + 1}`                        // paralelos a ejes numéricos
        : `N-${String.fromCharCode(65 + idx)}`; // paralelos a ejes alfabéticos: A, B, C...
    });
  }
}

// Determina si un BeamGroup es NERVIO (vs viga) por prefijo de sección o ancho.
function classifyAsJoist(g: BeamGroup): boolean {
  const name = (g.section.name ?? '').trim();
  if (/^N[_\s-]/i.test(name)) return true;   // "N_0.10x0.40"
  if (/^V[_\s-]/i.test(name)) return false;  // "V_0.30x0.40"
  return g.section.width < 0.15;              // fallback por ancho
}

function round1(v: number): number { return Math.round(v * 10) / 10; }

function resolveAxisLabel(
  g: BeamGroup,
  gridLines: GridLines,
): { axisLabel: string; dxFromAxis: number } {
  // Vigas en dirección X van sobre un eje tipo "Y" (línea con y=const)
  const candidates = g.direction === 'X' ? gridLines.y : g.direction === 'Y' ? gridLines.x : [];
  if (candidates.length === 0) return { axisLabel: '', dxFromAxis: Infinity };
  let best = candidates[0];
  let bestDx = Math.abs(best.ordinate - g.axisValue);
  for (let i = 1; i < candidates.length; i++) {
    const dx = Math.abs(candidates[i].ordinate - g.axisValue);
    if (dx < bestDx) { best = candidates[i]; bestDx = dx; }
  }
  return bestDx <= AXIS_SNAP_TOL
    ? { axisLabel: best.id, dxFromAxis: bestDx }
    : { axisLabel: '', dxFromAxis: bestDx };
}

// ─── Cadena de frames colineales consecutivos ────────────────────────────────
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
  if (dir === 'diagonal') return chain;

  const byStory = allElements.filter(e => e.story === start.story && !processed.has(e.uniqueName));
  const byPtI = new Map<number, BeamElement[]>();
  const byPtJ = new Map<number, BeamElement[]>();
  for (const e of byStory) {
    (byPtI.get(e.ptI) ?? byPtI.set(e.ptI, []).get(e.ptI)!).push(e);
    (byPtJ.get(e.ptJ) ?? byPtJ.set(e.ptJ, []).get(e.ptJ)!).push(e);
  }

  let tail = chain[chain.length - 1];
  while (true) {
    const next = findConnected(tail.ptJ, byPtI, joints, dir, start.story);
    if (!next || processed.has(next.uniqueName)) break;
    chain.push(next); processed.add(next.uniqueName); tail = next;
    byPtI.get(next.ptI)?.splice(byPtI.get(next.ptI)!.indexOf(next), 1);
  }

  let head = chain[0];
  while (true) {
    const prev = findConnected(head.ptI, byPtJ, joints, dir, start.story);
    if (!prev || processed.has(prev.uniqueName)) break;
    chain.unshift(prev); processed.add(prev.uniqueName); head = prev;
    byPtJ.get(prev.ptJ)?.splice(byPtJ.get(prev.ptJ)!.indexOf(prev), 1);
  }

  return chain;
}

function findConnected(
  nodeId: number,
  index: Map<number, BeamElement[]>,
  joints: Map<number, Joint>,
  dir: BeamDirection,
  story: string
): BeamElement | undefined {
  const candidates = index.get(nodeId) ?? [];
  for (const c of candidates) {
    if (c.story !== story) continue;
    const jI = joints.get(c.ptI);
    const jJ = joints.get(c.ptJ);
    if (!jI || !jJ) continue;
    if (getDirection(jI, jJ) === dir) return c;
  }
  return undefined;
}

// ─── BeamGroup con detección correcta de voladizos ───────────────────────────
//
// Modelo:
//   · Un "apoyo real" existe donde ETABS reporta un face offset ≥ SUPPORT_TOL
//     (indicando columna/muro rígido). Ancho del apoyo = suma de los dos face
//     offsets en ese joint (uno del elemento anterior + uno del siguiente).
//   · Extremos de la viga: si el primer face offset del primer elemento es < TOL,
//     el extremo izquierdo es VOLADIZO (sin columna). Idem derecha.
//   · Un voladizo se representa como SupportInfo con width=0, isCantilever=true,
//     en la posición del extremo de la viga.
//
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

  const offsets: number[] = [];
  let acc = 0;
  for (const e of chain) { offsets.push(acc); acc += e.length; }

  const section = sections.get(firstElem.sectionName);
  if (!section) return null;

  const nodeCoords: { x: number; y: number }[] = chain.map(e => {
    const j = joints.get(e.ptI)!;
    return { x: j.x, y: j.y };
  });
  nodeCoords.push({ x: jEnd.x, y: jEnd.y });

  // Face offsets por elemento
  const faceL = chain.map(e => elementStations?.get(e.uniqueName)?.first ?? 0);
  const faceR = chain.map((e, i) => {
    const st = elementStations?.get(e.uniqueName);
    return st ? Math.max(0, e.length - st.last) : 0;
  });

  // ─── Extremo izquierdo ───────────────────────────────────────────────────
  // Si face offset del primer elemento < TOL → voladizo (extremo libre)
  const supports: SupportInfo[] = [];
  const leftIsCantilever = faceL[0] < SUPPORT_TOL;
  const rightIsCantilever = faceR[chain.length - 1] < SUPPORT_TOL;
  let cantileverLeft = 0;
  let cantileverRight = 0;

  if (leftIsCantilever) {
    // Extremo libre: insertar un "apoyo fantasma" width=0 isCantilever=true
    supports.push({ position: 0, width: 0, label: 'Voladizo Izquierdo', isCantilever: true });
  } else {
    // Columna real en el nodo izquierdo. Se asume simetría: width = 2 × face
    // (la mitad del apoyo está fuera de la viga, la otra mitad dentro).
    const width = round2(faceL[0] * 2);
    supports.push({ position: 0, width, label: 'Apoyo Izquierdo' });
  }

  // ─── Apoyos interiores (uno por cada joint interior de la cadena) ────────
  for (let i = 0; i < chain.length - 1; i++) {
    const rightFaceI = faceR[i];              // face offset dentro del elemento i
    const leftFaceJ  = faceL[i + 1];          // face offset dentro del elemento i+1
    const interiorWidth = round2(rightFaceI + leftFaceJ);
    const globalPos = round2(offsets[i + 1] - rightFaceI);
    supports.push({
      position: globalPos,
      width: Math.max(0.20, interiorWidth),   // mínimo visual 20 cm
      label: `Apoyo Interior ${i + 1}`,
    });
  }

  // ─── Extremo derecho ─────────────────────────────────────────────────────
  if (rightIsCantilever) {
    supports.push({ position: round2(totalLength), width: 0, label: 'Voladizo Derecho', isCantilever: true });
  } else {
    const width = round2(faceR[chain.length - 1] * 2);
    supports.push({
      position: round2(totalLength - width),
      width,
      label: 'Apoyo Derecho',
    });
  }

  // ─── Longitudes de voladizo (desde la columna real más cercana hasta el extremo) ──
  if (leftIsCantilever) {
    // Primer apoyo real = supports[1]
    const firstRealSupport = supports[1];
    cantileverLeft = firstRealSupport ? round2(firstRealSupport.position) : 0;
  }
  if (rightIsCantilever) {
    // Último apoyo real = supports[supports.length - 2]
    const lastRealSupport = supports[supports.length - 2];
    if (lastRealSupport) {
      const rightFaceOfLastReal = lastRealSupport.position + lastRealSupport.width;
      cantileverRight = round2(totalLength - rightFaceOfLastReal);
    }
  }

  // ─── clearLength: vano libre entre primer y último apoyo real ────────────
  const realSupports = supports.filter(s => !s.isCantilever);
  const clearLength = realSupports.length >= 2
    ? round2(
        realSupports[realSupports.length - 1].position -
        (realSupports[0].position + realSupports[0].width)
      )
    : round2(totalLength);

  const label = dir === 'X' ? `y${round2(axisValue)}` : `x${round2(axisValue)}`;
  const id = `${firstElem.story}_${dir}_${label}_${round2(Math.min(jStart.x, jEnd.x, jStart.y, jEnd.y))}`;

  return {
    id,
    name: '',          // se completa en assignGroupNames()
    axisLabel: '',     // idem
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
    cantileverLeft,
    cantileverRight,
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

function round2(v: number): number { return Math.round(v * 100) / 100; }

// ─── BeamGroup desde agrupación manual del usuario ────────────────────────────
export function buildGroupFromCustom(
  custom: { id: string; name: string; story: string; frameIds: number[]; sectionName: string },
  model: EtabsModel
): BeamGroup | null {
  const elements = custom.frameIds
    .map(id => model.beamElements.find(e => e.uniqueName === id))
    .filter((e): e is BeamElement => e !== undefined);
  if (elements.length === 0) return null;

  const ordered = orderFramesByChain(elements);
  // Reutilizar buildGroup con el id/story del custom
  const base = buildGroup(ordered, model.joints, model.sections, model.elementStations);
  if (!base) return null;

  const firstElem = ordered[0];
  const lastElem  = ordered[ordered.length - 1];
  const jStart = model.joints.get(firstElem.ptI);
  const jEnd   = model.joints.get(lastElem.ptJ);
  if (!jStart || !jEnd) return null;
  const dx = Math.abs(jEnd.x - jStart.x);
  const dy = Math.abs(jEnd.y - jStart.y);
  const direction: BeamDirection = dx >= dy ? 'X' : 'Y';

  const section = model.sections.get(custom.sectionName) ?? base.section;

  return {
    ...base,
    id: custom.id,
    story: custom.story,
    direction,
    section,
  };
}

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
  for (const e of remaining.values()) ordered.push(e);
  return ordered;
}
