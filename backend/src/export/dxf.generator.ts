/**
 * Generador DXF profesional NSR-10
 *
 * Arquitectura:
 *   · Unidades: metros nativos ($INSUNITS=6, sin escalado).
 *   · Capas: convención CC_* (CivilCode).
 *   · Vigas y nervios: geometría DIRECTA en model space (sin bloque contenedor).
 *     Esto garantiza compatibilidad con copy/paste de AutoCAD.
 *   · Bloques reutilizables para símbolos pequeños:
 *       - CC_B_Eje:       círculo + ATTDEF LABEL
 *       - CC_B_Estribo_A: óvalo (zona confinada) + ATTDEFs QTY, SPEC
 *       - CC_B_Estribo_B: óvalo (zona central) + ATTDEFs QTY, SPEC
 *   · Cotas como entidades DIMENSION tipo AcDbAlignedDimension (editables en AutoCAD).
 *   · Columnas como HATCH solid.
 *   · Barras longitudinales como LWPOLYLINE con ganchos integrados.
 */

import type { BeamDesignResult, BarRun, StirrupZone } from '../types/index.js';
import type { JoistDesignResult } from '../types/joist.types.js';
import { DxfDocument, DxfBlock } from './dxf-core/index.js';
import type { Pt, EntityOptions } from './dxf-core/index.js';
import { hookLengths } from '../design/rebar.js';

// ─── Canvas: proxy que aplica offset a todas las coordenadas ─────────────────
// Permite reutilizar las funciones de dibujo con offsets distintos (para
// posicionar vigas en diferentes partes del pliego sin BLOCK/INSERT).
class Canvas {
  constructor(private target: DxfDocument | DxfBlock, private ox: number, private oy: number) {}
  private p(pt: Pt): Pt { return [pt[0] + this.ox, pt[1] + this.oy]; }
  line(p1: Pt, p2: Pt, opts: EntityOptions = {}): this {
    this.target.line(this.p(p1), this.p(p2), opts); return this;
  }
  lwpolyline(verts: { x: number; y: number; bulge?: number }[], opts: EntityOptions & { closed?: boolean; constantWidth?: number } = {}): this {
    this.target.lwpolyline(verts.map(v => ({ x: v.x + this.ox, y: v.y + this.oy, bulge: v.bulge })), opts); return this;
  }
  text(pos: Pt, text: string, height: number, opts: EntityOptions & { style?: string; hAlign?: 'left'|'center'|'right'; vAlign?: 'base'|'bottom'|'middle'|'top'; rotation?: number } = {}): this {
    this.target.text(this.p(pos), text, height, opts); return this;
  }
  insert(blockName: string, pos: Pt, opts: EntityOptions & { scaleX?: number; scaleY?: number; rotation?: number; attributes?: Record<string, string> } = {}): this {
    this.target.insert(blockName, this.p(pos), opts); return this;
  }
  solid(p1: Pt, p2: Pt, p3: Pt, p4: Pt | undefined, opts: EntityOptions = {}): this {
    this.target.solid(this.p(p1), this.p(p2), this.p(p3), p4 ? this.p(p4) : undefined, opts); return this;
  }
  hatch(boundary: Pt[], opts: EntityOptions & { patternName?: string; patternScale?: number; patternAngle?: number } = {}): this {
    this.target.hatch(boundary.map(p => this.p(p)), opts); return this;
  }
  alignedDim(p1: Pt, p2: Pt, dimLinePos: Pt, opts: EntityOptions & { textOverride?: string; dimStyle?: string } = {}): this {
    this.target.alignedDim(this.p(p1), this.p(p2), this.p(dimLinePos), opts); return this;
  }
}

// ─── Capas CC_* (colores ACI) ────────────────────────────────────────────────
const LAY = {
  VIGAS:    'CC_VIGAS',          // contorno de viga (verde oscuro)
  COL:      'CC_COLUMNAS',       // columnas (naranja)
  REFUERZO: 'CC_REFUERZO',       // barras principales (azul)
  COTAS:    'CC_COTAS',          // cotas (rojo)
  EJES:     'CC_EJES',           // líneas de eje (dashdot, rojo)
  CIRCULO_EJE: 'CC_CIRCULO_EJES',// círculos de eje (rojo)
  ESTRIBOS: 'CC_ESTRIBOS',       // óvalos de estribos (rojo)
  TEXTO:    'CC_TEXTO',          // textos generales (rojo)
  TITULO:   'CC_TITULO',         // marco de título (verde oscuro)
  PROYECCION: 'CC_PROYECCION',   // líneas auxiliares (dashed)
} as const;

const DIMSTYLE = 'CC_DIM';                 // texto centrado en la línea de cota
const DIMSTYLE_SPLICE = 'CC_DIM_SPLICE';   // texto centrado en la línea de cota (traslapos, textOverride)
const TEXTSTYLE = 'CC_TEXT';

// ─── Alturas de texto (metros, antes del escalado) ───────────────────────────
const TH     = 0.15;
const TH_BIG = 0.22;

// ─── Layout Y (metros) ────────────────────────────────────────────────────────
const BEAM_H    = 2.10;
const Y_BOT     = 1.10;
const Y_TOP     = Y_BOT + BEAM_H;              // 3.20
const Y_DT      = Y_TOP + 0.20;                // 3.40 — cotas superiores
const Y_EJE     = Y_DT  + 0.30;                // 3.70 — centros círculos de eje
const Y_DB1     = Y_BOT  - 0.30;               // 0.80 — cotas inferiores (apoyo+vanos)
const Y_DB2     = Y_BOT  - 0.55;               // 0.55 — cota total
const TOTAL_H   = Y_EJE + 0.28;                // 3.98

// ─── Posición de filas de barras dentro de la viga ───────────────────────────
const BAR_OFF_TOP = 0.25;            // distancia polyline refuerzo top al borde superior
const BAR_OFF_BOT = 0.14;            // distancia polyline refuerzo bot al borde inferior
const BAR_SEP     = 0.30;            // separación bastón ↔ barra base
const LBL_OFF     = 0.00;            // baseline del texto justo sobre el polyline
const PIECE_SEP   = 0.05;
// Pata visible del gancho = 12·db (NSR-10 C.7.1), redondeada a 5 cm por calibre.
// Se obtiene vía hookLengths(run.bar.diameter).leg — ya no es constante.
const HOOK_V      = 0.04;            // inset horizontal dentro del apoyo (independiente del db)

// ─── Bloque de título ─────────────────────────────────────────────────────────
const TITLE_W = 2.20;

// ─── Óvalos de estribo ────────────────────────────────────────────────────────
const OVAL_RX = 0.50;
const OVAL_RY = 0.22;

// ─── Layout pliego ────────────────────────────────────────────────────────────
const PLIEGO_W      = 42.0;
const PLIEGO_GAP_H  = 1.0;
const PLIEGO_GAP_V  = 1.90;
const PLIEGO_ROW_DY = BEAM_H + PLIEGO_GAP_V;    // 4.0
const PLIEGO_STR_DY = 2.5;

// ─── Interfaces públicas ──────────────────────────────────────────────────────
export interface AxisLabels {
  x: Record<string, string>;
  y: Record<string, string>;
}

// ══════════════════════════════════════════════════════════════════════════════
// SETUP: capas, estilos, bloques reutilizables
// ══════════════════════════════════════════════════════════════════════════════
function setupDocument(): DxfDocument {
  const doc = new DxfDocument({
    unitsScale: 1,            // sin escala — coordenadas nativas en metros
    insUnits: 6,              // metros
    textStyleDefault: TEXTSTYLE,
    dimStyleDefault: DIMSTYLE,
  });

  // Linetypes
  doc.addLinetype({
    name: 'DASHDOT',
    description: '__ . __ . __ . __',
    pattern: [0.5, -0.1, 0.001, -0.1],
  });
  doc.addLinetype({
    name: 'DASHED2',
    description: '_ _ _ _ _',
    pattern: [0.25, -0.125],
  });

  // Layers (color ACI, lineweight 1/100 mm)
  doc.addLayer({ name: LAY.VIGAS,       color: 3,  lineweight: 70 });   // verde oscuro, 0.70mm
  doc.addLayer({ name: LAY.COL,         color: 40, lineweight: 50 });   // naranja
  doc.addLayer({ name: LAY.REFUERZO,    color: 5,  lineweight: 60 });   // azul, 0.60mm
  doc.addLayer({ name: LAY.COTAS,       color: 1,  lineweight: 18 });   // rojo, 0.18mm
  doc.addLayer({ name: LAY.EJES,        color: 1,  linetype: 'DASHDOT', lineweight: 18 });
  doc.addLayer({ name: LAY.CIRCULO_EJE, color: 3,  lineweight: 25 });
  doc.addLayer({ name: LAY.ESTRIBOS,    color: 1,  lineweight: 25 });
  doc.addLayer({ name: LAY.TEXTO,       color: 1,  lineweight: 18 });
  doc.addLayer({ name: LAY.TITULO,      color: 3,  lineweight: 50 });
  doc.addLayer({ name: LAY.PROYECCION,  color: 8,  linetype: 'DASHED2', lineweight: 13 });

  // Text style
  doc.addTextStyle({ name: TEXTSTYLE, font: 'romans.shx', fixedHeight: 0 });

  // Dim style estándar (texto centrado sobre la línea de cota)
  doc.addDimStyle({
    name: DIMSTYLE,
    textStyle: TEXTSTYLE,
    textHeight: 0.125,
    arrowSize: 0.10,
    extensionLineOffset: 0.03,
    extensionLineExtension: 0.08,
    dimLineGap: 0.04,
    decimals: 2,
    scaleFactor: 1,
    textColor: 1,
    lineColor: 1,
    textVerticalAlign: 'centered',
  });
  // Dim style para traslapos (texto centrado sobre la línea)
  doc.addDimStyle({
    name: DIMSTYLE_SPLICE,
    textStyle: TEXTSTYLE,
    textHeight: 0.125,
    arrowSize: 0.10,
    extensionLineOffset: 0.03,
    extensionLineExtension: 0.08,
    dimLineGap: 0.04,
    decimals: 2,
    scaleFactor: 1,
    textColor: 1,
    lineColor: 1,
    textVerticalAlign: 'centered',
  });

  // Bloques reutilizables
  defineEjeBlock(doc);
  defineEstriboBlock(doc, 'CC_B_Estribo_A');
  defineEstriboBlock(doc, 'CC_B_Estribo_B');

  return doc;
}

// ─── CC_B_Eje: círculo con ATTDEF LABEL centrado ─────────────────────────────
function defineEjeBlock(doc: DxfDocument): void {
  const R = 0.18;
  const block = doc.addBlock('CC_B_Eje');
  block.circle([0, 0], R, { layer: LAY.CIRCULO_EJE });
  block.attDef('LABEL', 'Etiqueta eje', '1', [0, 0], TH, {
    layer: LAY.EJES,
    style: TEXTSTYLE,
    hAlign: 'center',
    vAlign: 'middle',
  });
}

// ─── CC_B_Estribo_A/B: óvalo con ATTDEFs QTY y SPEC apilados ─────────────────
function defineEstriboBlock(doc: DxfDocument, name: string): void {
  const block = doc.addBlock(name);
  // Óvalo de 36 vértices alrededor del origen
  const N = 36;
  const verts = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * 2 * Math.PI;
    return { x: OVAL_RX * Math.cos(a), y: OVAL_RY * Math.sin(a) };
  });
  block.lwpolyline(verts, { layer: LAY.ESTRIBOS, closed: true });

  // Dos líneas de texto: cantidad arriba, especificación abajo
  const ESTR_TH = 0.10;
  const halfSep = ESTR_TH * 0.75;
  block.attDef('QTY', 'Cantidad',       '0 est.',   [0,  halfSep], ESTR_TH, {
    layer: LAY.ESTRIBOS, style: TEXTSTYLE, hAlign: 'center', vAlign: 'middle',
  });
  block.attDef('SPEC', 'Especificación', '#3@10cm', [0, -halfSep], ESTR_TH, {
    layer: LAY.ESTRIBOS, style: TEXTSTYLE, hAlign: 'center', vAlign: 'middle',
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// PUNTO DE ENTRADA — generatePliegoDXF (varias vigas en pliego)
// ══════════════════════════════════════════════════════════════════════════════
export function generatePliegoDXF(
  results: BeamDesignResult[],
  axisLabels?: Partial<AxisLabels>,
  nameMap?: Record<string, string>,
): string {
  const sorted = [...results].sort((a, b) => {
    const sa = a.beamGroup.story.localeCompare(b.beamGroup.story);
    if (sa !== 0) return sa;
    const da = a.beamGroup.direction.localeCompare(b.beamGroup.direction);
    if (da !== 0) return da;
    return a.beamGroup.axisValue - b.beamGroup.axisValue;
  });

  const storyGroups: { story: string; beams: BeamDesignResult[] }[] = [];
  for (const r of sorted) {
    const last = storyGroups[storyGroups.length - 1];
    if (last && last.story === r.beamGroup.story) last.beams.push(r);
    else storyGroups.push({ story: r.beamGroup.story, beams: [r] });
  }

  const doc = setupDocument();
  let yBase = 0;
  let idx   = 1;

  for (const { story, beams } of storyGroups) {
    let rowY = yBase;
    let curX = 0;
    for (const beam of beams) {
      const beamName = nameMap?.[beam.beamGroupId];
      const bW = TITLE_W + beam.beamGroup.totalLength;
      if (curX > 0 && curX + bW > PLIEGO_W) {
        curX = 0;
        rowY -= PLIEGO_ROW_DY;
      }
      // Dibujar DIRECTO en model space con offset (curX, rowY)
      const canvas = new Canvas(doc, curX, rowY);
      drawBeamIntoBlock(canvas, beam, idx, beamName, axisLabels);
      curX += bW + PLIEGO_GAP_H;
      idx++;
    }
    // Etiqueta del piso ENCIMA de la primera fila
    const labelY = yBase + TOTAL_H + 0.50;
    doc.text([PLIEGO_W / 2, labelY], story, 0.30, {
      layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
    });
    doc.line([0, labelY - 0.18], [PLIEGO_W, labelY - 0.18], { layer: LAY.COTAS });
    yBase = rowY - PLIEGO_ROW_DY - PLIEGO_STR_DY;
  }

  return doc.toDxf();
}

// ══════════════════════════════════════════════════════════════════════════════
// PUNTO DE ENTRADA — generateBeamDXF (una fila por viga)
// ══════════════════════════════════════════════════════════════════════════════
export function generateBeamDXF(
  results: BeamDesignResult[],
  axisLabels?: Partial<AxisLabels>,
  nameMap?: Record<string, string>,
): string {
  const sorted = [...results].sort((a, b) => {
    const sa = a.beamGroup.story.localeCompare(b.beamGroup.story);
    if (sa !== 0) return sa;
    const da = a.beamGroup.direction.localeCompare(b.beamGroup.direction);
    if (da !== 0) return da;
    return a.beamGroup.axisValue - b.beamGroup.axisValue;
  });

  const doc = setupDocument();
  let yBase = 0;
  for (let i = 0; i < sorted.length; i++) {
    const name = nameMap?.[sorted[i].beamGroupId];
    const canvas = new Canvas(doc, 0, yBase);
    drawBeamIntoBlock(canvas, sorted[i], i + 1, name, axisLabels);
    yBase -= TOTAL_H + 0.55;
  }
  return doc.toDxf();
}

// ══════════════════════════════════════════════════════════════════════════════
// drawBeamIntoBlock — dibuja una viga COMPLETA dentro del bloque dado
// Coordenadas LOCALES: origen (0,0) = esquina inferior izq del bloque
// ══════════════════════════════════════════════════════════════════════════════
function drawBeamIntoBlock(
  block: Canvas,
  res: BeamDesignResult,
  idx: number,
  beamName: string | undefined,
  axisLabels?: Partial<AxisLabels>,
): void {
  const { beamGroup: g, shear, longitudinalLayout: layout } = res;
  const Lm = g.totalLength;
  const loM = shear.confinedLength;

  const xT  = TITLE_W;
  const yBB = Y_BOT;
  const yBT = Y_TOP;
  const yMid = (yBB + yBT) / 2;

  const sups = g.supports.map(s => ({
    xL: xT + s.position,
    xR: xT + s.position + s.width,
    xC: xT + s.position + s.width / 2,
    w:  s.width,
    isCantilever: s.isCantilever ?? false,
    label: s.label,
  }));

  // ── 1. Bloque de título ──────────────────────────────────────────────────
  drawTitleBlock(block, 0, g, idx, beamName);

  // ── 2. Ejes (INSERT CC_B_Eje) solo para apoyos reales ────────────────────
  // Una sola línea de eje continua cruzando toda la altura del despiece,
  // desde debajo del borde inferior hasta la base del círculo del eje arriba.
  for (let i = 0; i < sups.length; i++) {
    if (sups[i].isCantilever) continue;
    const xe = sups[i].xC;
    const label = resolveAxisLabel(i, g, axisLabels) ?? String(i + 1);
    block.line([xe, yBB - 0.30], [xe, Y_EJE - 0.18], { layer: LAY.EJES });
    block.insert('CC_B_Eje', [xe, Y_EJE], { attributes: { LABEL: label } });
  }

  // ── 3. Contorno de viga como LWPOLYLINE cerrada ──────────────────────────
  block.lwpolyline([
    { x: xT,      y: yBB },
    { x: xT + Lm, y: yBB },
    { x: xT + Lm, y: yBT },
    { x: xT,      y: yBT },
  ], { layer: LAY.VIGAS, closed: true });

  // ── 4. Columnas como HATCH (solo apoyos reales) ──────────────────────────
  for (const s of sups) {
    if (s.isCantilever) continue;
    block.hatch(
      [[s.xL, yBB], [s.xR, yBB], [s.xR, yBT], [s.xL, yBT]],
      { layer: LAY.COL, patternName: 'ANSI31', patternScale: 0.05, patternAngle: 45 },
    );
    // Contorno de la columna encima del hatch
    block.lwpolyline([
      { x: s.xL, y: yBB },
      { x: s.xR, y: yBB },
      { x: s.xR, y: yBT },
      { x: s.xL, y: yBT },
    ], { layer: LAY.COL, closed: true });
  }

  // ── 5. Barras longitudinales ──────────────────────────────────────────────
  const axisCenters = sups.filter(s => !s.isCantilever).map(s => s.xC);
  drawBarRuns(block, layout.topBars,    xT, Lm, yBT, 'top', axisCenters);
  drawBarRuns(block, layout.bottomBars, xT, Lm, yBB, 'bot', axisCenters);

  // ── 6. Óvalos de estribos ────────────────────────────────────────────────
  drawStirrupOvals(block, sups, yMid, loM, shear.zones);

  // ── 7. Cotas superiores (DIMENSIONs reales) ─────────────────────────────
  for (let i = 0; i < sups.length - 1; i++) {
    const span = sups[i + 1].xL - sups[i].xR;
    if (span < 0.15) continue;
    block.alignedDim(
      [sups[i].xR, Y_DT], [sups[i + 1].xL, Y_DT],
      [(sups[i].xR + sups[i + 1].xL) / 2, Y_DT + 0.15],
      { layer: LAY.COTAS, dimStyle: DIMSTYLE },
    );
  }

  // ── 8. Cotas inferiores (voladizos + apoyos + vanos) ────────────────────
  drawBottomDimensions(block, sups, xT, Lm);

  // ── 9. Cota total ────────────────────────────────────────────────────────
  block.alignedDim(
    [xT, Y_DB2], [xT + Lm, Y_DB2],
    [xT + Lm / 2, Y_DB2 - 0.15],
    { layer: LAY.COTAS, dimStyle: DIMSTYLE, textOverride: `${Lm.toFixed(2)} m` },
  );

  // ── 10. Etiquetas de voladizo (si aplica) ────────────────────────────────
  if (g.cantileverLeft > 0.01) {
    const xL = xT + g.cantileverLeft / 2;
    block.text([xL, yBT + 0.08], `VOLADIZO L=${g.cantileverLeft.toFixed(2)} m`,
      TH * 0.9, { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center' });
  }
  if (g.cantileverRight > 0.01) {
    const xR = xT + Lm - g.cantileverRight / 2;
    block.text([xR, yBT + 0.08], `VOLADIZO L=${g.cantileverRight.toFixed(2)} m`,
      TH * 0.9, { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center' });
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Barras: UNA LWPOLYLINE por grupo (ganchos integrados)
// ══════════════════════════════════════════════════════════════════════════════
function drawBarRuns(
  block: Canvas,
  runs: BarRun[],
  xT: number, Lm: number,
  yFace: number,
  face: 'top' | 'bot',
  axisCenters: number[] = [],                 // xC de apoyos reales (sin cantilevers)
): void {
  const tc = face === 'top' ? -1 : +1;       // dirección hacia el centro de la viga
  const hookUp = face === 'bot';

  runs.forEach((run) => {
    const baseY = face === 'top' ? yFace - BAR_OFF_TOP : yFace + BAR_OFF_BOT;
    const y     = run.isBase ? baseY : baseY + tc * BAR_SEP;

    if (run.isBase && run.pieces && run.pieces.length > 1) {
      drawBarWithSplices(block, run, xT, y, Lm, hookUp, tc);
    } else {
      drawSingleBar(block, run, xT, y, Lm, hookUp, tc);
      // Para refuerzo adicional (bastón) dibujar cotas al eje más cercano
      if (!run.isBase && axisCenters.length > 0) {
        drawBastonAxisDims(block, run, xT, y, axisCenters);
      }
    }
  });
}

// ─── Cotas de referencia para bastones: distancias a los ejes cubiertos ──────
//
// Para un bastón que abarca desde x1 a x2, encuentra el eje más a la izquierda
// Y el más a la derecha dentro del rango. Dibuja:
//   x1 → primer eje (extensión izquierda del bastón respecto al eje)
//   último eje → x2 (extensión derecha)
// Si el bastón no cubre ningún eje (poco común), no dibuja nada.
//
function drawBastonAxisDims(
  block: Canvas,
  run: BarRun,
  xT: number, y: number,
  axisCenters: number[],
): void {
  const x1 = xT + run.from;
  const x2 = xT + run.to;
  const inside = axisCenters.filter(xc => xc >= x1 && xc <= x2).sort((a, b) => a - b);
  if (inside.length === 0) return;

  const firstAxis = inside[0];
  const lastAxis  = inside[inside.length - 1];

  // La cota va 0.15 m DEBAJO del polyline (al lado opuesto al label)
  const yDim = y - 0.15;

  if (firstAxis - x1 > 0.10) {
    block.alignedDim(
      [x1, y], [firstAxis, y],
      [(x1 + firstAxis) / 2, yDim],
      { layer: LAY.COTAS, dimStyle: DIMSTYLE_SPLICE, textOverride: (firstAxis - x1).toFixed(2) },
    );
  }
  if (x2 - lastAxis > 0.10) {
    block.alignedDim(
      [lastAxis, y], [x2, y],
      [(lastAxis + x2) / 2, yDim],
      { layer: LAY.COTAS, dimStyle: DIMSTYLE_SPLICE, textOverride: (x2 - lastAxis).toFixed(2) },
    );
  }
}

// ─── Una sola barra (corrida sin empalme o bastón) como LWPOLYLINE ───────────
function drawSingleBar(
  block: Canvas,
  run: BarRun,
  xT: number, y: number, Lm: number,
  hookUp: boolean, tc: number,
): void {
  const x1 = xT + run.from;
  const x2 = xT + run.to;
  const useHookL = run.hookLeft  ?? (run.from < 0.05);
  const useHookR = run.hookRight ?? (run.to > Lm - 0.05);
  const hookLeg = hookLengths(run.bar.diameter).leg;
  const hookDy  = hookUp ? +hookLeg : -hookLeg;

  const verts: { x: number; y: number }[] = [];
  if (useHookL) {
    verts.push({ x: x1 + HOOK_V, y: y + hookDy });
    verts.push({ x: x1 + HOOK_V, y });
  } else {
    verts.push({ x: x1, y });
  }
  if (useHookR) {
    verts.push({ x: x2 - HOOK_V, y });
    verts.push({ x: x2 - HOOK_V, y: y + hookDy });
  } else {
    verts.push({ x: x2, y });
  }

  block.lwpolyline(verts, { layer: LAY.REFUERZO });

  // Etiqueta con la longitud REAL del polyline (incluye ganchos)
  // SIEMPRE por encima del polyline — vAlign:'bottom' → gap de LBL_OFF al polyline
  const actualLen = polylineLength(verts);
  const label     = relabelWithLength(run.label, actualLen);
  const xMid = (x1 + x2) / 2;
  const yLbl = y + LBL_OFF;
  block.text([xMid, yLbl], label, TH, {
    layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center', vAlign: 'bottom',
  });
}

// ─── Suma de longitudes de segmentos de una polilínea ────────────────────────
function polylineLength(verts: { x: number; y: number }[]): number {
  let L = 0;
  for (let i = 0; i < verts.length - 1; i++) {
    const dx = verts[i + 1].x - verts[i].x;
    const dy = verts[i + 1].y - verts[i].y;
    L += Math.hypot(dx, dy);
  }
  return L;
}

// ─── Reemplaza el "L=X.XX m" dentro del label con la longitud real ───────────
function relabelWithLength(label: string, realLen: number): string {
  return label.replace(/L=\d+\.\d+\s*m/, `L=${realLen.toFixed(2)} m`);
}

// ─── Barra corrida con empalmes (piezas alternadas en zigzag) ────────────────
function drawBarWithSplices(
  block: Canvas,
  run: BarRun,
  xT: number, yBase: number, Lm: number,
  hookUp: boolean, tc: number,
): void {
  const pieces    = run.pieces!;
  const splicePts = run.splices ?? [];
  const lap       = run.lapLength ?? 0;
  const nBar      = run.count;
  const barNum    = run.bar.number;
  const hookLeg   = hookLengths(run.bar.diameter).leg;
  const hookDy    = hookUp ? +hookLeg : -hookLeg;

  pieces.forEach((piece, i) => {
    const x1 = xT + piece.from;
    const x2 = xT + piece.to;
    const yP = yBase + tc * (i % 2) * PIECE_SEP;

    const useHookL = piece.from < 0.02;
    const useHookR = piece.to > Lm - 0.02;

    const verts: { x: number; y: number }[] = [];
    if (useHookL) {
      verts.push({ x: x1 + HOOK_V, y: yP + hookDy });
      verts.push({ x: x1 + HOOK_V, y: yP });
    } else {
      verts.push({ x: x1, y: yP });
    }
    if (useHookR) {
      verts.push({ x: x2 - HOOK_V, y: yP });
      verts.push({ x: x2 - HOOK_V, y: yP + hookDy });
    } else {
      verts.push({ x: x2, y: yP });
    }
    block.lwpolyline(verts, { layer: LAY.REFUERZO });

    // Label con longitud REAL del polyline (siempre encima, gap LBL_OFF)
    const actualLen = polylineLength(verts);
    const xMidPiece = (x1 + x2) / 2;
    const yLblPiece = yP + LBL_OFF;
    block.text([xMidPiece, yLblPiece],
      `${nBar}#${barNum}  L=${actualLen.toFixed(2)} m`, TH,
      { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center', vAlign: 'bottom' });
  });

  // ─── Traslapos como DIMENSION alineada (solo valor, texto centrado) ──────
  splicePts.forEach((splicePt) => {
    const xs = xT + splicePt;
    const xe = xs + lap;
    const yDim = yBase + tc * (PIECE_SEP + 0.10);
    block.alignedDim(
      [xs, yBase], [xe, yBase],
      [(xs + xe) / 2, yDim],
      { layer: LAY.COTAS, dimStyle: DIMSTYLE_SPLICE, textOverride: lap.toFixed(2) },
    );
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// Óvalos de estribos — INSERTs de CC_B_Estribo_A / CC_B_Estribo_B
// ══════════════════════════════════════════════════════════════════════════════
function drawStirrupOvals(
  block: Canvas,
  sups: Array<{xL:number; xR:number; w:number; isCantilever: boolean}>,
  yMid: number,
  loM: number,
  zones: StirrupZone[],
): void {
  const zA = zones[0];
  const zB = zones[1];

  for (let i = 0; i < sups.length - 1; i++) {
    const spanL = sups[i].xR;
    const spanR = sups[i + 1].xL;
    const spanW = spanR - spanL;
    if (spanW < OVAL_RX * 2.5) continue;

    const loEff = Math.min(loM, spanW * 0.35);
    const cxA1 = spanL + Math.max(OVAL_RX + 0.05, loEff / 2);
    const cxA2 = spanR - Math.max(OVAL_RX + 0.05, loEff / 2);
    const cxB  = (spanL + spanR) / 2;

    const OVAL_GAP = 0.05;
    const rightFits  = cxA2 - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP;
    const centerFits = rightFits
      && cxB - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP
      && cxB + OVAL_RX + OVAL_GAP < cxA2 - OVAL_RX;

    insertStirrupOval(block, cxA1, yMid, zA, loEff, 'CC_B_Estribo_A');
    if (centerFits) {
      const midW = spanW - 2 * loEff;
      insertStirrupOval(block, cxB, yMid, zB, midW, 'CC_B_Estribo_B');
    }
    if (rightFits) {
      insertStirrupOval(block, cxA2, yMid, zA, loEff, 'CC_B_Estribo_A');
    }
  }
}

function insertStirrupOval(
  block: Canvas,
  cx: number, cy: number,
  zone: StirrupZone,
  zoneLen: number,
  blockName: string,
): void {
  const nEst = Math.floor(zoneLen * 100 / zone.spacing) + 1;
  block.insert(blockName, [cx, cy], {
    layer: LAY.ESTRIBOS,
    attributes: {
      QTY:  `${nEst} est.`,
      SPEC: `#${zone.bar.number}@${zone.spacing}cm`,
    },
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// Cotas inferiores (apoyos + vanos entre caras)
// ══════════════════════════════════════════════════════════════════════════════
function drawBottomDimensions(
  block: Canvas,
  sups: Array<{xL:number; xR:number; xC:number; w:number; isCantilever: boolean; label: string}>,
  xT: number, Lm: number,
): void {
  // Para cada apoyo real: cotas desde xL hasta xC y de xC hasta xR
  // Para cantilevers (width=0): cota desde el extremo hasta el apoyo real adyacente
  for (let i = 0; i < sups.length; i++) {
    const s = sups[i];
    if (s.isCantilever) continue;

    // Anterior: si no hay, o es cantilever → cota desde xT (si i=0) al borde izq del apoyo
    const prev = sups[i - 1];
    const prevRight = prev ? prev.xR : xT;
    if (s.xL - prevRight > 0.05) {
      block.alignedDim(
        [prevRight, Y_DB1], [s.xL, Y_DB1],
        [(prevRight + s.xL) / 2, Y_DB1 - 0.08],
        { layer: LAY.COTAS, dimStyle: DIMSTYLE },
      );
    }
    // Cota del ancho del apoyo (xL a xR)
    if (s.w > 0.01) {
      block.alignedDim(
        [s.xL, Y_DB1], [s.xR, Y_DB1],
        [s.xC, Y_DB1 - 0.08],
        { layer: LAY.COTAS, dimStyle: DIMSTYLE },
      );
    }
    // Siguiente: si último, cota desde xR al extremo derecho
    if (i === sups.length - 1 || sups[i + 1]?.isCantilever) {
      const endX = xT + Lm;
      if (endX - s.xR > 0.05) {
        block.alignedDim(
          [s.xR, Y_DB1], [endX, Y_DB1],
          [(s.xR + endX) / 2, Y_DB1 - 0.08],
          { layer: LAY.COTAS, dimStyle: DIMSTYLE },
        );
      }
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Bloque de título (dibujado dentro del bloque de viga)
// ══════════════════════════════════════════════════════════════════════════════
function drawTitleBlock(
  block: Canvas, xOrig: number,
  g: BeamDesignResult['beamGroup'],
  idx: number,
  beamName: string | undefined,
): void {
  const cX  = xOrig + TITLE_W / 2;
  const yB  = Y_BOT;
  const yT  = Y_TOP;
  const yDiv = yB + BEAM_H * 0.52;

  // Marco rectangular
  block.lwpolyline([
    { x: xOrig,                  y: yB },
    { x: xOrig + TITLE_W - 0.06, y: yB },
    { x: xOrig + TITLE_W - 0.06, y: yT },
    { x: xOrig,                  y: yT },
  ], { layer: LAY.TITULO, closed: true });
  block.line([xOrig, yDiv], [xOrig + TITLE_W - 0.06, yDiv], { layer: LAY.TITULO });

  // Zona superior: nombre + piso
  const yCupMid = (yDiv + yT) / 2;
  const mainLabel = beamName ?? `V-${idx}`;
  block.text([cX, yCupMid + TH_BIG * 0.5], mainLabel, TH_BIG, {
    layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
  });
  block.text([cX, yCupMid - TH * 0.8], g.story, TH, {
    layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
  });

  // Zona inferior: sección y f'c
  const yCdnMid = (yB + yDiv) / 2;
  const lines = [
    `(${(g.section.width * 100).toFixed(0)} x ${(g.section.depth * 100).toFixed(0)}) cm`,
    `f'c = ${g.section.fc} MPa`,
  ];
  const step = TH * 1.6;
  const yStart = yCdnMid + (lines.length - 1) * step / 2;
  lines.forEach((ln, i) => {
    block.text([cX, yStart - i * step], ln, TH, {
      layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
    });
  });
}

// ─── Resolver etiqueta de eje para cada apoyo ────────────────────────────────
function resolveAxisLabel(
  supIdx: number,
  group: BeamDesignResult['beamGroup'],
  axisLabels?: Partial<AxisLabels>,
): string | undefined {
  if (!axisLabels) return undefined;
  const nc = group.nodeCoords;
  if (supIdx >= nc.length) return undefined;
  if (group.direction === 'X') {
    const key = (Math.round(nc[supIdx].x * 100) / 100).toFixed(2);
    return axisLabels.x?.[key];
  }
  const key = (Math.round(nc[supIdx].y * 100) / 100).toFixed(2);
  return axisLabels.y?.[key];
}

// ══════════════════════════════════════════════════════════════════════════════
// NERVIOS
// ══════════════════════════════════════════════════════════════════════════════
const J_TOTAL_H = Y_EJE + 0.28;

export function generateJoistPliegoDXF(
  results:      JoistDesignResult[],
  nameMap?:     Record<string, string>,
  axisLabelsX?: Record<string, string>,
  axisLabelsY?: Record<string, string>,
): string {
  const sorted = [...results].sort((a, b) => {
    const ss = a.joistGroup.story.localeCompare(b.joistGroup.story);
    if (ss !== 0) return ss;
    return a.joistGroup.direction.localeCompare(b.joistGroup.direction);
  });

  const storyGroups: { story: string; joists: JoistDesignResult[] }[] = [];
  for (const r of sorted) {
    const last = storyGroups[storyGroups.length - 1];
    if (last && last.story === r.joistGroup.story) last.joists.push(r);
    else storyGroups.push({ story: r.joistGroup.story, joists: [r] });
  }

  const doc = setupDocument();
  let yBase = 0;
  let idx   = 1;

  for (const { story, joists } of storyGroups) {
    let rowY = yBase;
    let curX = 0;

    for (const joist of joists) {
      const bW = TITLE_W + joist.joistGroup.totalLength;
      if (curX > 0 && curX + bW > PLIEGO_W) {
        curX = 0;
        rowY -= PLIEGO_ROW_DY;
      }
      const canvas = new Canvas(doc, curX, rowY);
      drawJoistIntoBlock(canvas, joist, idx, nameMap?.[joist.joistGroupId], axisLabelsX, axisLabelsY);
      curX += bW + PLIEGO_GAP_H;
      idx++;
    }

    const labelY = yBase + J_TOTAL_H + 0.50;
    doc.text([PLIEGO_W / 2, labelY], story, 0.30, {
      layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
    });
    doc.line([0, labelY - 0.18], [PLIEGO_W, labelY - 0.18], { layer: LAY.COTAS });

    yBase = rowY - PLIEGO_ROW_DY - PLIEGO_STR_DY;
  }
  return doc.toDxf();
}

// ─── Nervio ──────────────────────────────────────────────────────────────────
function drawJoistIntoBlock(
  block: Canvas,
  res: JoistDesignResult,
  idx: number,
  customName: string | undefined,
  axisLabelsX?: Record<string, string>,
  axisLabelsY?: Record<string, string>,
): void {
  const g = res.joistGroup;
  const L = g.totalLength;
  const xT = TITLE_W;
  const yBB = Y_BOT;
  const yBT = Y_TOP;

  const rawSups = (g.supports ?? []);
  const sups = rawSups.map(s => ({
    xL: xT + s.position,
    xR: xT + s.position + s.width,
    xC: xT + s.position + s.width / 2,
    w: s.width,
    isCantilever: s.isCantilever ?? false,
    label: s.label,
  }));

  // Título
  drawJoistTitleBlock(block, 0, res, idx, customName, axisLabelsX, axisLabelsY);

  // Ejes (solo apoyos reales)
  for (let i = 0; i < sups.length; i++) {
    if (sups[i].isCantilever) continue;
    const xe = sups[i].xC;
    let lbl: string | undefined;
    if (i < g.nodeCoords.length) {
      const key = g.direction === 'X'
        ? (Math.round(g.nodeCoords[i].x * 100) / 100).toFixed(2)
        : (Math.round(g.nodeCoords[i].y * 100) / 100).toFixed(2);
      lbl = g.direction === 'X' ? axisLabelsX?.[key] : axisLabelsY?.[key];
    }
    const axisLbl = lbl ?? String(i + 1);
    block.line([xe, yBB - 0.30], [xe, Y_EJE - 0.18], { layer: LAY.EJES });
    block.insert('CC_B_Eje', [xe, Y_EJE], { attributes: { LABEL: axisLbl } });
  }

  // Contorno
  block.lwpolyline([
    { x: xT,     y: yBB },
    { x: xT + L, y: yBB },
    { x: xT + L, y: yBT },
    { x: xT,     y: yBT },
  ], { layer: LAY.VIGAS, closed: true });

  // Apoyos (HATCH) — solo apoyos reales
  for (const s of sups) {
    if (s.isCantilever) continue;
    block.hatch(
      [[s.xL, yBB], [s.xR, yBB], [s.xR, yBT], [s.xL, yBT]],
      { layer: LAY.COL, patternName: 'ANSI31', patternScale: 0.05, patternAngle: 45 },
    );
    block.lwpolyline([
      { x: s.xL, y: yBB },
      { x: s.xR, y: yBB },
      { x: s.xR, y: yBT },
      { x: s.xL, y: yBT },
    ], { layer: LAY.COL, closed: true });
  }

  // Barras inferiores (corrida) y superiores (bastones)
  const axisCentersJ = sups.filter(s => !s.isCantilever).map(s => s.xC);
  drawBarRuns(block, res.bottomBars as unknown as BarRun[], xT, L, yBB, 'bot', axisCentersJ);

  if (res.topBars.length > 0) {
    const topAll  = res.topBars as unknown as BarRun[];
    const anchors = topAll.filter(b => b.isBase);
    const bastones = topAll.filter(b => !b.isBase);

    if (anchors.length > 0) drawBarRuns(block, anchors, xT, L, yBT, 'top', axisCentersJ);

    const rowAssignments: BarRun[][] = [[], []];
    for (const bast of bastones) {
      const overlapsAnchor = anchors.some(a => bast.from < a.to && bast.to > a.from);
      if (overlapsAnchor) {
        rowAssignments[0].push({ ...bast, isBase: false });
      } else {
        const conflict = rowAssignments[1].some(b => bast.from < b.to && bast.to > b.from);
        if (conflict) rowAssignments[0].push({ ...bast, isBase: false });
        else          rowAssignments[1].push({ ...bast, isBase: true });
      }
    }
    for (const bast of rowAssignments[0]) drawBarRuns(block, [bast], xT, L, yBT, 'top', axisCentersJ);
    for (const bast of rowAssignments[1]) drawBarRuns(block, [bast], xT, L, yBT, 'top', axisCentersJ);
  }

  // Zonas de ganchos de cortante
  if (res.hookZones.length > 0) {
    const yHook = Y_DB1 - 0.05;
    for (const hz of res.hookZones) {
      const x1 = xT + hz.from;
      const x2 = xT + hz.to;
      const xMid = (x1 + x2) / 2;
      block.lwpolyline([
        { x: x1, y: yHook + 0.07 },
        { x: x1, y: yHook },
        { x: x2, y: yHook },
        { x: x2, y: yHook + 0.07 },
      ], { layer: LAY.COTAS });
      block.text([xMid, yHook - 0.14], hz.label, TH * 0.85, {
        layer: LAY.COTAS, style: TEXTSTYLE, hAlign: 'center',
      });
    }
  }

  // Cotas superiores (DIMENSIONs reales)
  for (let i = 0; i < sups.length - 1; i++) {
    const span = sups[i + 1].xL - sups[i].xR;
    if (span < 0.15) continue;
    block.alignedDim(
      [sups[i].xR, Y_DT], [sups[i + 1].xL, Y_DT],
      [(sups[i].xR + sups[i + 1].xL) / 2, Y_DT + 0.15],
      { layer: LAY.COTAS, dimStyle: DIMSTYLE },
    );
  }

  // Cotas inferiores + total
  drawBottomDimensions(block, sups, xT, L);
  block.alignedDim(
    [xT, Y_DB2], [xT + L, Y_DB2],
    [xT + L / 2, Y_DB2 - 0.15],
    { layer: LAY.COTAS, dimStyle: DIMSTYLE, textOverride: `${L.toFixed(2)} m` },
  );
}

function drawJoistTitleBlock(
  block: Canvas, xOrig: number,
  res: JoistDesignResult, idx: number,
  customName: string | undefined,
  axisLabelsX?: Record<string, string>,
  axisLabelsY?: Record<string, string>,
): void {
  const g = res.joistGroup;
  const cX  = xOrig + TITLE_W / 2;
  const yB  = Y_BOT;
  const yT  = Y_TOP;
  const yDiv = yB + BEAM_H * 0.52;

  block.lwpolyline([
    { x: xOrig,                  y: yB },
    { x: xOrig + TITLE_W - 0.06, y: yB },
    { x: xOrig + TITLE_W - 0.06, y: yT },
    { x: xOrig,                  y: yT },
  ], { layer: LAY.TITULO, closed: true });
  block.line([xOrig, yDiv], [xOrig + TITLE_W - 0.06, yDiv], { layer: LAY.TITULO });

  const axisKey = (Math.round(g.axisValue * 100) / 100).toFixed(2);
  const axisLabel = g.direction === 'X' ? axisLabelsY?.[axisKey] : axisLabelsX?.[axisKey];
  const storyLine = axisLabel ? `${g.story} - ${g.direction} - Eje ${axisLabel}` : `${g.story} - ${g.direction}`;

  const yCupMid = (yDiv + yT) / 2;
  const mainLabel = customName ?? `N-${idx}`;
  block.text([cX, yCupMid + TH_BIG * 0.5], mainLabel, TH_BIG, {
    layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
  });
  block.text([cX, yCupMid - TH * 0.8], storyLine, TH, {
    layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center',
  });

  const yCdnMid = (yB + yDiv) / 2;
  const bCm = Math.round(g.section.width * 100);
  const hCm = Math.round(g.section.depth * 100);
  block.text([cX, yCdnMid + TH * 1.10], `${bCm}x${hCm} cm`, TH,
    { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center' });
  block.text([cX, yCdnMid], `Barra: #${res.bar.number}`, TH,
    { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center' });
  block.text([cX, yCdnMid - TH * 1.10], `f'c=${g.section.fc} MPa`, TH * 0.9,
    { layer: LAY.TEXTO, style: TEXTSTYLE, hAlign: 'center' });
}

// ─── Re-exportar constantes de layout para el SVG preview del frontend ───────
export const DXF_LAYOUT = {
  TITLE_W, BEAM_H, Y_BOT, Y_TOP, Y_EJE, TOTAL_H,
  BAR_OFF_TOP, BAR_OFF_BOT, BAR_SEP, OVAL_RX, OVAL_RY, TH,
} as const;
