/**
 * Generador DXF — Despiece profesional NSR-10
 * Unidades: METROS | Viga visual: 2.10 m | X escala real
 *
 * Reglas de dibujo de barras:
 *  • UNA línea por grupo (corrida o bastón) sin importar cuántas barras
 *  • Texto de la barra VA SOBRE la línea, centrado en su longitud
 *  • Gancho a 90° donde la barra entra a la columna
 *  • Marca de corte donde el bastón termina
 *  • Fuente: Times New Roman
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Drawing = require('dxf-writer');
import type { BeamDesignResult, BarRun } from '../types/index.js';
import type { JoistDesignResult }        from '../types/joist.types.js';

// ─── Colores ACI ──────────────────────────────────────────────────────────────
const C_VIG  = 84;   // verde oscuro  — viga
const C_COL  = 30;   // naranja       — columnas
const C_BAR  = 5;    // azul          — barras
const C_TXT  = 1;    // rojo          — todos los textos y cotas
const C_OVAL = 1;    // rojo          — óvalos de estribos
const C_EJE  = 4;    // cian          — ejes numerados
const C_MKO  = 84;   // verde oscuro  — marco título

// ─── Alturas de texto (metros) ───────────────────────────────────────────────
const TH     = 0.15;   // texto estándar
const TH_BIG = 0.22;   // nombre viga "V-1"

// ─── Layout Y fijo (metros desde el origen del bloque) ───────────────────────
const BEAM_H    = 2.10;              // altura visual de la viga en el plano
const Y_BOT     = 1.10;              // cara inferior del rectángulo viga
const Y_TOP     = Y_BOT + BEAM_H;   // = 3.20  cara superior
const Y_DT      = Y_TOP + 0.20;     // = 3.40  cota vanos libres (0.20m sobre la viga)
const Y_EJE     = Y_DT  + 0.30;     // = 3.70  centros círculos de eje (sobre la cota)
const Y_DB1     = Y_BOT  - 0.30;    // = 0.80  cota col+vanos (abajo)
const Y_DB2     = Y_BOT  - 0.55;    // = 0.55  cota total
const TOTAL_H   = Y_EJE + 0.28;     // = 3.98  alto total del bloque

// ─── Posición de filas de barras DENTRO de la viga ───────────────────────────
const BAR_OFF   = 0.14;   // offset desde cara interior hacia el centro de la viga
const BAR_SEP   = 0.30;   // separación corrida→bastón (0.30 m como indicó el ingeniero)
const LBL_OFF   = 0.10;   // distancia de la etiqueta a la línea de barra (más pegada)
const PIECE_SEP = 0.05;   // separación visual entre piezas del traslapo (mínima)

// ─── Bloque de título ─────────────────────────────────────────────────────────
const TITLE_W = 2.20;  // ancho del bloque

// ─── Óvalos de estribos (más grandes para texto legible) ─────────────────────
const OVAL_RX = 0.50;  // semi-eje X → ancho 1.00 m
const OVAL_RY = 0.22;  // semi-eje Y → alto  0.44 m

// ─── Helpers de texto ─────────────────────────────────────────────────────────
function clean(s: string) {
  return s.replace(/[·•]/g,'-').replace(/×/g,'x')
          .replace(/['']/g,"'").replace(/[^\x00-\x7E]/g,'?');
}
function cxOf(s: string, h: number, cx: number) {
  return cx - s.length * h * 0.54 / 2;
}
function cyOf(cy: number, h: number) { return cy - h * 0.38; }

// ─── Wrapper dxf-writer ───────────────────────────────────────────────────────
class DW {
  d: typeof Drawing;

  constructor() {
    this.d = new Drawing();
    this.d.setUnits('Meters');
    [
      ['VIG',  C_VIG ], ['COL', C_COL], ['BAR', C_BAR ],
      ['TXT',  C_TXT ], ['OVAL',C_OVAL],['EJE', C_EJE ],
      ['COTA', C_TXT ], ['MKO', C_MKO],
    ].forEach(([n,c]) => this.d.addLayer(n as string, c as number, 'CONTINUOUS'));
  }

  lay(n: string) { this.d.setActiveLayer(n); return this; }
  ln(x1:number, y1:number, x2:number, y2:number) { this.d.drawLine(x1,y1,x2,y2); return this; }
  cr(x:number, y:number, r:number) { this.d.drawCircle(x,y,r); return this; }

  // Texto centrado en (cx, cy) — cy es el centro visual
  txC(cx:number, cy:number, h:number, txt:string, lay='TXT') {
    this.d.setActiveLayer(lay);
    this.d.drawText(cxOf(txt,h,cx), cyOf(cy,h), h, 0, clean(txt));
    return this;
  }

  rect(x:number, y:number, w:number, h:number, lay:string) {
    this.d.setActiveLayer(lay);
    this.ln(x,y,x+w,y).ln(x+w,y,x+w,y+h).ln(x+w,y+h,x,y+h).ln(x,y+h,x,y);
    return this;
  }

  // Relleno diagonal de columna
  colFill(x:number, y:number, w:number, h:number) {
    this.d.setActiveLayer('COL');
    const sp = Math.min(w * 0.10, 0.06);
    for (let d = sp; d < w+h; d += sp) {
      const x1=x+Math.max(0,d-h), y1=y+Math.min(d,h);
      const x2=x+Math.min(d,w),   y2=y+Math.max(0,d-w);
      if (x1<x+w&&x2>x)
        this.ln(Math.max(x,x1),Math.min(y+h,y1),Math.min(x+w,x2),Math.max(y,y2));
    }
    this.rect(x,y,w,h,'COL');
    return this;
  }

  // Elipse con segmentos
  ellipse(cx:number, cy:number, rx:number, ry:number) {
    this.d.setActiveLayer('OVAL');
    const N=36; let px=cx+rx, py=cy;
    for (let i=1;i<=N;i++){
      const a=(i/N)*2*Math.PI, nx=cx+rx*Math.cos(a), ny=cy+ry*Math.sin(a);
      this.ln(px,py,nx,ny); px=nx; py=ny;
    }
    return this;
  }

  // Gancho a 90° correcto:
  //   hSz = recubrimiento (segmento horizontal de entrada a la columna = 0.04m)
  //   vSz = longitud real del gancho (≈ 12·db: para #6=0.23m, usar 0.20m visual)
  hook(x:number, y:number, dir:'L'|'R', up:boolean, hSz=0.04, vSz=0.20) {
    this.d.setActiveLayer('BAR');
    const dx = dir==='R' ?  hSz : -hSz;  // entra hacia el interior de la columna
    const dy = up        ? -vSz :  vSz;  // top→abajo (up=true→dy negativo), bot→arriba
    this.ln(x, y, x+dx, y);              // segmento horizontal = recubrimiento
    this.ln(x+dx, y, x+dx, y+dy);        // gancho 90° = longitud de doblez
    return this;
  }

  // Marca de corte de bastón (≡ doble tick)
  cut(x:number, y:number, sz=0.07) {
    this.d.setActiveLayer('BAR');
    this.ln(x,y-sz,x,y+sz)
        .ln(x-sz*.5,y-sz*.8,x+sz*.5,y-sz*.8)
        .ln(x-sz*.5,y+sz*.8,x+sz*.5,y+sz*.8);
    return this;
  }

  // Cota horizontal con flechas y texto
  cota(x1:number, yc:number, x2:number, lbl:string) {
    if (Math.abs(x2-x1) < 0.01) return this;
    this.d.setActiveLayer('COTA');
    const tk=0.055, aw=0.05;
    this.ln(x1,yc,x2,yc).ln(x1,yc-tk,x1,yc+tk).ln(x2,yc-tk,x2,yc+tk);
    this.ln(x1,yc,x1+aw,yc+aw*.4).ln(x1,yc,x1+aw,yc-aw*.4);
    this.ln(x2,yc,x2-aw,yc+aw*.4).ln(x2,yc,x2-aw,yc-aw*.4);
    this.txC((x1+x2)/2, yc+TH*.65, TH, lbl, 'COTA');
    return this;
  }

  // Genera el DXF con fuente Times New Roman, pesos de línea profesionales
  toDxf(): string {
    let dxf = this.d.toDxfString();
    // Fuente Times New Roman
    dxf = dxf.replace(/3\ntxt(\r?\n)/i, '3\nTimes New Roman$1');
    // Contorno de viga: 0.70mm — máxima jerarquía visual
    dxf = dxf.replace(/0\nLINE\n8\nVIG\n/g, '0\nLINE\n8\nVIG\n370\n70\n');
    // Barras longitudinales: 0.60mm
    dxf = dxf.replace(/0\nLINE\n8\nBAR\n/g, '0\nLINE\n8\nBAR\n370\n60\n');
    // Columnas: 0.50mm
    dxf = dxf.replace(/0\nLINE\n8\nCOL\n/g, '0\nLINE\n8\nCOL\n370\n50\n');
    // Cotas y ejes: 0.18mm (fino)
    dxf = dxf.replace(/0\nLINE\n8\nCOTA\n/g, '0\nLINE\n8\nCOTA\n370\n18\n');
    dxf = dxf.replace(/0\nLINE\n8\nEJE\n/g,  '0\nLINE\n8\nEJE\n370\n18\n');
    return dxf;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// PUNTO DE ENTRADA — genera el DXF completo de todas las vigas
// ══════════════════════════════════════════════════════════════════════════════
// Etiquetas de ejes asignadas por el usuario en la web
// Key = coordenada global redondeada (2 decimales), Value = etiqueta (A,B,C / 1,2,3)
export interface AxisLabels {
  x: Record<string, string>;  // ejes verticales (vigas en dirección X)
  y: Record<string, string>;  // ejes horizontales (vigas en dirección Y)
}

// ─── Constantes layout pliego ─────────────────────────────────────────────────
const PLIEGO_W      = 42.0;              // ancho disponible en metros
const PLIEGO_GAP_H  = 1.0;              // espacio horizontal entre vigas (borde derecho → borde izquierdo)
const PLIEGO_GAP_V  = 1.90;             // separación entre borde inferior de una fila y borde superior de la siguiente (entre rectángulos de viga)
const PLIEGO_ROW_DY = BEAM_H + PLIEGO_GAP_V;  // = 2.10 + 1.90 = 4.0 m (step entre yOrig de filas consecutivas)
const PLIEGO_STR_DY = 2.5;              // espacio extra entre pisos

// ─── Layout pliego: filas de 40 m, agrupado piso a piso ──────────────────────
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

  // Agrupar por piso manteniendo el orden del sort
  const storyGroups: { story: string; beams: BeamDesignResult[] }[] = [];
  for (const r of sorted) {
    const last = storyGroups[storyGroups.length - 1];
    if (last && last.story === r.beamGroup.story) {
      last.beams.push(r);
    } else {
      storyGroups.push({ story: r.beamGroup.story, beams: [r] });
    }
  }

  const dw = new DW();
  let yBase = 0;
  let idx   = 1;

  for (const { story, beams } of storyGroups) {
    // Etiqueta del piso y línea separadora ENCIMA de la primera fila
    const labelY = yBase + TOTAL_H + 0.50;
    dw.txC(PLIEGO_W / 2, labelY, 0.30, story, 'TXT');
    dw.lay('COTA').ln(0, labelY - 0.18, PLIEGO_W, labelY - 0.18);

    let rowY = yBase;
    let curX = 0;

    for (const beam of beams) {
      const bW = TITLE_W + beam.beamGroup.totalLength;

      // Si no cabe en la fila actual y la fila ya tiene vigas → nueva fila
      if (curX > 0 && curX + bW > PLIEGO_W) {
        curX  = 0;
        rowY -= PLIEGO_ROW_DY;
      }

      drawBeam(dw, beam, curX, rowY, idx++, axisLabels, nameMap);
      curX += bW + PLIEGO_GAP_H;
    }

    // Posición de inicio del siguiente piso
    yBase = rowY - PLIEGO_ROW_DY - PLIEGO_STR_DY;
  }

  return dw.toDxf();
}

export function generateBeamDXF(
  results: BeamDesignResult[],
  axisLabels?: Partial<AxisLabels>,
  nameMap?: Record<string, string>,
): string {
  // Ordenar: por piso → dirección X antes que Y → posición axisValue
  const sorted = [...results].sort((a, b) => {
    const sa = a.beamGroup.story.localeCompare(b.beamGroup.story);
    if (sa !== 0) return sa;
    const da = a.beamGroup.direction.localeCompare(b.beamGroup.direction);
    if (da !== 0) return da;
    return a.beamGroup.axisValue - b.beamGroup.axisValue;
  });

  const dw = new DW();
  let yBase = 0;
  for (let i = 0; i < sorted.length; i++) {
    drawBeam(dw, sorted[i], 0, yBase, i + 1, axisLabels, nameMap);
    yBase -= TOTAL_H + 0.55;
  }
  return dw.toDxf();
}

// ══════════════════════════════════════════════════════════════════════════════
// DIBUJO COMPLETO DE UNA VIGA
// ══════════════════════════════════════════════════════════════════════════════
function drawBeam(dw: DW, res: BeamDesignResult, xOrig:number, yOrig:number, idx:number, axisLabels?: Partial<AxisLabels>, nameMap?: Record<string, string>): void {
  const { beamGroup:g, shear, longitudinalLayout:layout, config } = res;
  const Lm  = g.totalLength;
  const loM = shear.confinedLength;

  const xT  = xOrig + TITLE_W;      // inicio del haz en X
  const yBB = yOrig + Y_BOT;        // cara inferior del rectángulo viga
  const yBT = yOrig + Y_TOP;        // cara superior
  const yMid = (yBB + yBT) / 2;

  // Apoyos en coordenadas absolutas
  const sups = g.supports.map(s => ({
    xL: xT + s.position,
    xR: xT + s.position + s.width,
    xC: xT + s.position + s.width / 2,
    w:  s.width,
  }));

  // ── 1. BLOQUE DE TÍTULO ────────────────────────────────────────────────────
  const beamName = nameMap?.[res.beamGroupId];
  drawTitle(dw, xOrig, yOrig, g, config, idx, beamName);

  // ── 2. EJES: círculo + número/etiqueta real (sin cruz interior) ──────────
  const yEje = yOrig + Y_EJE;
  dw.d.setActiveLayer('EJE');
  for (let i = 0; i < sups.length; i++) {
    const xe = sups[i].xC, R = 0.18;

    // Etiqueta real asignada por el usuario, o número secuencial como fallback
    const axisLbl = resolveAxisLabel(i, g, axisLabels) ?? String(i + 1);

    // Línea de eje desde la viga hasta el círculo (y desde abajo)
    dw.ln(xe, yBT + 0.03, xe, yEje - R);
    dw.ln(xe, yBB,        xe, yBB - 0.08);

    // Círculo de eje — SIN cruz interior (eliminada por solicitud del usuario)
    dw.cr(xe, yEje, R);

    // Etiqueta del eje centrada en el círculo
    dw.txC(xe, yEje, TH, axisLbl, 'EJE');
  }

  // ── 3. VIGA: CONTORNO (línea más gruesa para jerarquía visual) ───────────
  // Dibujar el rectángulo de la viga con mayor grosor
  dw.d.setActiveLayer('VIG');
  dw.ln(xT,    yBB,    xT+Lm, yBB   );  // cara inferior
  dw.ln(xT,    yBT,    xT+Lm, yBT   );  // cara superior
  dw.ln(xT,    yBB,    xT,    yBT   );  // cara izquierda
  dw.ln(xT+Lm, yBB,    xT+Lm, yBT   );  // cara derecha

  // ── 4. COLUMNAS con etiqueta C1, C2… ─────────────────────────────────────
  for (let i = 0; i < sups.length; i++) {
    const s = sups[i];
    dw.colFill(s.xL, yBB, s.w, BEAM_H);
  }

  // ── 5. BARRAS LONGITUDINALES ──────────────────────────────────────────────
  // La función recibe el layout (barras ya ordenadas: corridas primero)
  drawBarRuns(dw, layout.topBars,    xT, Lm, yBT, 'top');
  drawBarRuns(dw, layout.bottomBars, xT, Lm, yBB, 'bot');

  // ── 6. ÓVALOS DE ESTRIBOS ────────────────────────────────────────────────
  drawOvals(dw, sups, yMid, loM, shear.zones);

  // ── 7. COTAS SUPERIORES (0.15m sobre la viga, sin línea de referencia) ───
  const yCT = yOrig + Y_DT;
  // NOTA: no se dibuja la línea horizontal de referencia (eliminada por el usuario)
  for (let i = 0; i < sups.length-1; i++) {
    dw.cota(sups[i].xR, yCT, sups[i+1].xL,
      `${(sups[i+1].xL - sups[i].xR).toFixed(2)}`);
  }

  // ── 8. COTAS INFERIORES ───────────────────────────────────────────────────
  const yC1 = yOrig + Y_DB1;
  const yC2 = yOrig + Y_DB2;
  const S = sups;
  dw.cota(xT, yC1, S[0].xC, `${(S[0].w/2).toFixed(2)}`);
  for (let i = 0; i < S.length-1; i++) {
    if (i > 0) dw.cota(S[i].xL, yC1, S[i].xC, `${(S[i].w/2).toFixed(2)}`);
    dw.cota(S[i].xR, yC1, S[i+1].xL,
      `${(S[i+1].xL - S[i].xR).toFixed(2)}`);
    dw.cota(S[i+1].xL, yC1, S[i+1].xC, `${(S[i+1].w/2).toFixed(2)}`);
  }
  dw.cota(S[S.length-1].xC, yC1, xT+Lm, `${(S[S.length-1].w/2).toFixed(2)}`);
  dw.cota(xT, yC2, xT+Lm, `${Lm.toFixed(2)} m`);

  // ── 9. ETIQUETAS DE COLUMNA (C1, C2…) bajo cada apoyo ────────────────────
  dw.d.setActiveLayer('COTA');
  sups.forEach((s, i) => {
    const bCm = Math.round(s.w * 100);
    // Etiqueta con número de eje y sección de la columna
    dw.txC(s.xC, yOrig + Y_DB2 - TH * 1.3, TH * 0.85, `C${i+1} (b=${bCm}cm)`, 'COTA');
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// BARRAS: UNA LÍNEA POR GRUPO, CORRIDAS CON PIEZAS SEPARADAS Y TRASLAPO CLARO
// ══════════════════════════════════════════════════════════════════════════════
// Dirección "hacia el centro" desde una cara de la viga
function towardCenter(face: 'top'|'bot'): number { return face === 'top' ? -1 : +1; }

function drawBarRuns(
  dw: DW,
  runs: import('../types/index.js').BarRun[],
  xT: number, Lm: number,
  yFace: number,
  face: 'top'|'bot',
): void {
  const tc     = towardCenter(face);   // +1 para bot, -1 para top
  const hookUp = face === 'bot';

  runs.forEach((run, _idx) => {
    const baseY = face === 'top' ? yFace - BAR_OFF : yFace + BAR_OFF;
    const y     = run.isBase ? baseY : baseY + tc * BAR_SEP;

    if (run.isBase && run.pieces && run.pieces.length > 1) {
      drawCorridaWithSplices(dw, run, xT, y, Lm, hookUp, tc);
    } else {
      // ── BASTÓN u otra barra ────────────────────────────────────────────────
      const x1 = xT + run.from;
      const x2 = xT + run.to;

      dw.d.setActiveLayer('BAR');
      dw.ln(x1, y, x2, y);

      const useHookL = run.hookLeft  ?? (run.from < 0.05);
      const useHookR = run.hookRight ?? (run.to > Lm - 0.05);
      if (useHookL) dw.hook(x1, y, 'R', !hookUp);
      else          dw.cut(x1, y);
      if (useHookR) dw.hook(x2, y, 'L', !hookUp);
      else          dw.cut(x2, y);

      // Etiqueta ENCIMA de la barra (hacia el interior de la viga)
      const xMid = (x1 + x2) / 2;
      const yLbl = y + tc * LBL_OFF;   // LBL_OFF = 0.17 m
      dw.txC(xMid, yLbl, TH, run.label, 'TXT');
    }
  });
}

// ─── Corrida: piezas separadas, etiqueta "N#D X.XX m" encima de cada pieza ───
//
// Layout:
//  Pieza 1: ─────────────9.00m──────────────▌    (etiqueta: "4#6  9.00 m")
//  Pieza 2:           ▌──────────9.00m──────────────▌  (etiqueta: "4#6  9.00 m")
//  Pieza 3:                    ▌────4.76m────  (etiqueta: "4#6  4.76 m")
//
//  Cada pieza va desplazada PIECE_SEP hacia el interior para que se vean
//  los tres niveles. Los corchetes de traslapo ocupan el espacio entre niveles.
//
function drawCorridaWithSplices(
  dw: DW,
  run: import('../types/index.js').BarRun,
  xT: number, yBase: number, Lm: number,
  hookUp: boolean, tc: number,
): void {
  const pieces    = run.pieces!;
  const splicePts = run.splices ?? [];
  const lap       = run.lapLength ?? 0;
  const nBar      = run.count;
  const barNum    = run.bar.number;
  const tk        = TH * 0.60;   // alto del tick de extremo de pieza

  // Corridas intercaladas: pieza 0 en nivel base, pieza 1 en nivel +PIECE_SEP,
  // pieza 2 vuelve al nivel base, pieza 3 sube otra vez → patrón zigzag
  pieces.forEach((piece, i) => {
    const x1 = xT + piece.from;
    const x2 = xT + piece.to;
    // i par → nivel base  |  i impar → nivel desplazado (hacia interior)
    const yP  = yBase + tc * (i % 2) * PIECE_SEP;

    // ─ Línea de la pieza ──────────────────────────────────────────────────────
    dw.d.setActiveLayer('BAR');
    dw.ln(x1, yP, x2, yP);

    // ─ Extremos: gancho o tick ────────────────────────────────────────────────
    if (piece.from < 0.02) dw.hook(x1, yP, 'R', !hookUp);
    else { dw.d.setActiveLayer('BAR'); dw.ln(x1, yP-tk, x1, yP+tk); }

    if (piece.to > Lm - 0.02) dw.hook(x2, yP, 'L', !hookUp);
    else { dw.d.setActiveLayer('BAR'); dw.ln(x2, yP-tk, x2, yP+tk); }

    // ─ Etiqueta "N#D  X.XX m" encima de la pieza (hacia el interior de la viga)
    const xMidPiece = (x1 + x2) / 2;
    const yLblPiece = yP + tc * LBL_OFF;
    dw.txC(xMidPiece, yLblPiece, TH, `${nBar}#${barNum}  ${piece.length.toFixed(2)} m`, 'TXT');
  });

  // ─── Corchetes de traslapo — en el espacio entre los dos niveles de barras ──
  splicePts.forEach((splicePt, si) => {
    const xs   = xT + splicePt;
    const xe   = xs + lap;
    // Las piezas si e si+1 alternan entre nivel 0 y nivel PIECE_SEP
    const yA   = yBase + tc * (si % 2)       * PIECE_SEP;  // nivel de pieza si
    const yB   = yBase + tc * ((si + 1) % 2) * PIECE_SEP;  // nivel de pieza si+1
    const yMid = (yA + yB) / 2;
    const bH   = Math.abs(yB - yA) * 0.42;

    dw.d.setActiveLayer('TXT');
    dw.ln(xs, yMid - bH, xs, yMid + bH);    // vertical izq
    dw.ln(xe, yMid - bH, xe, yMid + bH);    // vertical der
    dw.ln(xs, yMid, xe, yMid);              // horizontal central
    // Flechas en los extremos
    const aw = bH * 0.35;
    dw.ln(xs, yMid, xs + aw, yMid + aw*0.4);
    dw.ln(xs, yMid, xs + aw, yMid - aw*0.4);
    dw.ln(xe, yMid, xe - aw, yMid + aw*0.4);
    dw.ln(xe, yMid, xe - aw, yMid - aw*0.4);
    // Etiqueta "ls=X.XX m"
    dw.txC((xs+xe)/2, yMid + tc * TH * 0.75, TH * 0.88, `ls=${lap.toFixed(2)} m`, 'TXT');
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// ÓVALOS DE ESTRIBOS — A=confinado, B=central
// ══════════════════════════════════════════════════════════════════════════════
function drawOvals(
  dw: DW,
  sups: Array<{xL:number;xR:number;w:number}>,
  yMid: number, loM: number,
  zones: import('../types/index.js').StirrupZone[],
): void {
  const zA = zones[0], zB = zones[1];

  for (let i = 0; i < sups.length-1; i++) {
    const spanL = sups[i].xR, spanR = sups[i+1].xL;
    const spanW = spanR - spanL;
    if (spanW < OVAL_RX * 2.5) continue;

    const loEff = Math.min(loM, spanW * 0.35);
    const cxA1  = spanL + Math.max(OVAL_RX + 0.05, loEff / 2);
    const cxA2  = spanR - Math.max(OVAL_RX + 0.05, loEff / 2);
    const cxB   = (spanL + spanR) / 2;

    // Óvalo: DENTRO de la elipse va la especificación completa del estribo
    // Formato: "N#D@Scm" donde N = cantidad de estribos en esa zona
    // Ejemplo: "27 #3@11cm" o "35 #3@20cm"
    const drawOval = (cx:number, z: typeof zA, zoneLen: number) => {
      // Calcular cantidad de estribos en la zona
      const nEst = Math.floor(zoneLen * 100 / z.spacing) + 1;
      // Línea 1: cantidad de estribos
      const line1 = `${nEst} est.`;
      // Línea 2: calibre y espaciado
      const line2 = `#${z.bar.number}@${z.spacing}cm`;

      // Dibujar el óvalo
      dw.ellipse(cx, yMid, OVAL_RX, OVAL_RY);

      // Texto en 2 líneas dentro del óvalo, centrado
      // La separación entre líneas es TH * 1.15
      const halfSep = TH * 0.60;
      dw.txC(cx, yMid + halfSep, TH * 0.88, line1, 'OVAL');
      dw.txC(cx, yMid - halfSep, TH * 0.88, line2, 'OVAL');
    };

    // Mínima holgura visual entre óvalos adyacentes
    const OVAL_GAP = 0.05;
    // El óvalo derecho es independiente del central: solo verifica que no
    // solape al izquierdo. Esto evita que desaparezca en vanos cortos (~3-4 m)
    // donde el centro del vano no tiene espacio para un tercer óvalo.
    const rightFits  = cxA2 - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP;
    // El óvalo central requiere holgura con AMBOS extremos.
    const centerFits = rightFits
      && cxB - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP
      && cxB + OVAL_RX + OVAL_GAP < cxA2 - OVAL_RX;

    drawOval(cxA1, zA, loEff);
    if (centerFits) {
      const midW = spanW - 2 * loEff;
      drawOval(cxB, zB, midW);
    }
    if (rightFits) drawOval(cxA2, zA, loEff);
  }
}

// ─── Resolver etiqueta de eje para cada apoyo ─────────────────────────────────
//
// Para cada apoyo (columna) de la viga, busca la etiqueta real que el usuario
// asignó en la plataforma web (panel "Ejes" del edificio).
//
// Lógica:
//   · Viga en dirección X → los apoyos están en posiciones X variables,
//     las etiquetas vienen de axisLabels.x (keyed por coordenada global X)
//   · Viga en dirección Y → los apoyos están en posiciones Y variables,
//     las etiquetas vienen de axisLabels.y (keyed por coordenada global Y)
//
function resolveAxisLabel(
  supIdx:     number,
  group:      BeamDesignResult['beamGroup'],
  axisLabels?: Partial<AxisLabels>,
): string | undefined {
  if (!axisLabels) return undefined;
  // Cada apoyo i corresponde directamente al nodo i de la viga
  // (joint = centro de columna = coordenada del eje que el usuario etiquetó)
  const nc = group.nodeCoords;
  if (supIdx >= nc.length) return undefined;

  if (group.direction === 'X') {
    const key = (Math.round(nc[supIdx].x * 100) / 100).toFixed(2);
    return axisLabels.x?.[key];
  } else {
    const key = (Math.round(nc[supIdx].y * 100) / 100).toFixed(2);
    return axisLabels.y?.[key];
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// BLOQUE DE TÍTULO
// ══════════════════════════════════════════════════════════════════════════════
function drawTitle(
  dw: DW, xOrig:number, yOrig:number,
  g: BeamDesignResult['beamGroup'],
  _config: BeamDesignResult['config'],
  idx: number,
  beamName?: string,
): void {
  const cX  = xOrig + TITLE_W / 2;
  const yB  = yOrig + Y_BOT;
  const yT  = yOrig + Y_TOP;
  const yDiv= yB + BEAM_H * 0.52;

  dw.rect(xOrig, yB, TITLE_W - 0.06, BEAM_H, 'MKO');
  dw.lay('MKO').ln(xOrig, yDiv, xOrig + TITLE_W - 0.06, yDiv);

  // Zona superior: nombre definitivo de la viga + piso
  // Si el usuario asignó un nombre → ese es el nombre definitivo (sin V-N)
  // Si no hay nombre asignado  → V-N es el nombre definitivo
  const yCupMid  = (yDiv + yT) / 2;
  const mainLabel = beamName ?? `V-${idx}`;
  dw.txC(cX, yCupMid + TH_BIG * 0.8, TH_BIG, mainLabel, 'TXT');
  dw.txC(cX, yCupMid - TH     * 0.5, TH,      g.story,  'TXT');

  // Zona inferior: datos técnicos
  const yCdnMid = (yB + yDiv) / 2;
  const lines = [
    `(${(g.section.width*100).toFixed(0)} x ${(g.section.depth*100).toFixed(0)}) cm`,
    `f'c = ${g.section.fc} MPa`,
  ];
  const step   = TH * 1.6;
  const yStart = yCdnMid + (lines.length - 1) * step / 2;
  lines.forEach((ln, i) => dw.txC(cX, yStart - i * step, TH, ln, 'TXT'));
}

// ──────────────────────────────────────────────────────────────────────────────
// Re-exportar constantes de layout para el SVG preview del frontend
// ──────────────────────────────────────────────────────────────────────────────
export const DXF_LAYOUT = {
  TITLE_W, BEAM_H, Y_BOT, Y_TOP, Y_EJE, TOTAL_H,
  BAR_OFF, BAR_SEP, OVAL_RX, OVAL_RY, TH,
} as const;

// ══════════════════════════════════════════════════════════════════════════════
// DESPIECE DE NERVIOS (LOSA NERVADA)
// ══════════════════════════════════════════════════════════════════════════════

// Altura total del bloque de nervio (igual que vigas: incluye círculos de eje)
const J_TOTAL_H = Y_EJE + 0.28;

export function generateJoistPliegoDXF(
  results:      JoistDesignResult[],
  nameMap?:     Record<string, string>,
  axisLabelsX?: Record<string, string>,   // "X.XX" → etiqueta eje vertical (dir Y joists)
  axisLabelsY?: Record<string, string>,   // "Y.XX" → etiqueta eje horizontal (dir X joists)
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

  const dw  = new DW();
  let yBase = 0;
  let idx   = 1;

  for (const { story, joists } of storyGroups) {
    const labelY = yBase + J_TOTAL_H + 0.50;
    dw.txC(PLIEGO_W / 2, labelY, 0.30, story, 'TXT');
    dw.lay('COTA').ln(0, labelY - 0.18, PLIEGO_W, labelY - 0.18);

    let rowY = yBase;
    let curX = 0;

    for (const joist of joists) {
      const bW = TITLE_W + joist.joistGroup.totalLength;
      if (curX > 0 && curX + bW > PLIEGO_W) {
        curX  = 0;
        rowY -= PLIEGO_ROW_DY;
      }
      drawJoist(dw, joist, curX, rowY, idx++, nameMap, axisLabelsX, axisLabelsY);
      curX += bW + PLIEGO_GAP_H;
    }
    yBase = rowY - PLIEGO_ROW_DY - PLIEGO_STR_DY;
  }

  return dw.toDxf();
}

// ─── Título del nervio ────────────────────────────────────────────────────────
function drawJoistTitle(
  dw: DW, xOrig: number, yOrig: number,
  res: JoistDesignResult, idx: number,
  customName?: string,
  axisLabelsX?: Record<string, string>,
  axisLabelsY?: Record<string, string>,
): void {
  const g   = res.joistGroup;
  const cX  = xOrig + TITLE_W / 2;
  const yB  = yOrig + Y_BOT;
  const yT  = yOrig + Y_TOP;
  const yDiv = yB + BEAM_H * 0.52;

  dw.rect(xOrig, yB, TITLE_W - 0.06, BEAM_H, 'MKO');
  dw.lay('MKO').ln(xOrig, yDiv, xOrig + TITLE_W - 0.06, yDiv);

  // Eje estructural: dir X → eje en Y (axisLabelsY); dir Y → eje en X (axisLabelsX)
  const axisKey   = (Math.round(g.axisValue * 100) / 100).toFixed(2);
  const axisLabel = g.direction === 'X'
    ? axisLabelsY?.[axisKey]
    : axisLabelsX?.[axisKey];
  const storyLine = axisLabel
    ? `${g.story} - ${g.direction} - Eje ${axisLabel}`
    : `${g.story} - ${g.direction}`;

  // Zona superior: nombre + piso/dirección/eje
  const yCupMid  = (yDiv + yT) / 2;
  const mainLabel = customName ?? `N-${idx}`;
  dw.txC(cX, yCupMid + TH_BIG * 0.7, TH_BIG, mainLabel, 'TXT');
  dw.txC(cX, yCupMid - TH     * 0.6, TH, storyLine, 'TXT');

  // Zona inferior: sección y calibre
  const yCdnMid = (yB + yDiv) / 2;
  const bCm = Math.round(g.section.width  * 100);
  const hCm = Math.round(g.section.depth  * 100);
  dw.txC(cX, yCdnMid + TH * 1.10, TH,       `${bCm}x${hCm} cm`, 'TXT');
  dw.txC(cX, yCdnMid,             TH,       `Barra: #${res.bar.number}`, 'TXT');
  dw.txC(cX, yCdnMid - TH * 1.10, TH * 0.9, `f'c=${g.section.fc} MPa`, 'TXT');
}

// ─── Dibujo completo de un nervio ────────────────────────────────────────────
function drawJoist(
  dw: DW, res: JoistDesignResult,
  xOrig: number, yOrig: number,
  idx: number,
  nameMap?:     Record<string, string>,
  axisLabelsX?: Record<string, string>,
  axisLabelsY?: Record<string, string>,
): void {
  const g   = res.joistGroup;
  const L   = g.totalLength;
  const xT  = xOrig + TITLE_W;
  const yBB = yOrig + Y_BOT;
  const yBT = yOrig + Y_TOP;

  // Apoyos (el campo supports se agrega en designJoist)
  const rawSups = ((g as { supports?: { position: number; width: number }[] }).supports) ?? [];
  const sups = rawSups.map(s => ({
    xL: xT + s.position,
    xR: xT + s.position + s.width,
    xC: xT + s.position + s.width / 2,
    w:  s.width,
  }));

  // ── 1. Título ────────────────────────────────────────────────────────────
  drawJoistTitle(dw, xOrig, yOrig, res, idx, nameMap?.[res.joistGroupId], axisLabelsX, axisLabelsY);

  // ── 2. Ejes estructurales: círculo + etiqueta sobre el nervio ────────────
  {
    const yEje = yOrig + Y_EJE;
    const R    = 0.18;
    dw.d.setActiveLayer('EJE');
    const nc = g.nodeCoords;
    for (let i = 0; i < sups.length; i++) {
      const xe = sups[i].xC;

      // Etiqueta: buscar en nodeCoords[i] la coordenada perpendicular al nervio
      let lbl: string | undefined;
      if (i < nc.length) {
        const key = g.direction === 'X'
          ? (Math.round(nc[i].x * 100) / 100).toFixed(2)   // dir X → apoyos en X → axisLabelsX
          : (Math.round(nc[i].y * 100) / 100).toFixed(2);  // dir Y → apoyos en Y → axisLabelsY
        lbl = g.direction === 'X' ? axisLabelsX?.[key] : axisLabelsY?.[key];
      }
      const axisLbl = lbl ?? String(i + 1);

      // Línea desde cara superior del nervio hasta la base del círculo
      dw.ln(xe, yBT + 0.03, xe, yEje - R);
      // Línea corta debajo del nervio
      dw.ln(xe, yBB, xe, yBB - 0.08);
      // Círculo de eje
      dw.cr(xe, yEje, R);
      // Etiqueta centrada en el círculo
      dw.txC(xe, yEje, TH, axisLbl, 'EJE');
    }
  }

  // ── 3. Rectángulo nervio ─────────────────────────────────────────────────
  dw.d.setActiveLayer('VIG');
  dw.ln(xT,   yBB, xT+L, yBB);
  dw.ln(xT,   yBT, xT+L, yBT);
  dw.ln(xT,   yBB, xT,   yBT);
  dw.ln(xT+L, yBB, xT+L, yBT);

  // ── 4. Apoyos (trama diagonal) ───────────────────────────────────────────
  for (const s of sups) {
    dw.colFill(s.xL, yBB, s.w, BEAM_H);
  }

  // ── 5. Barras inferiores (corrida) ───────────────────────────────────────
  drawBarRuns(dw, res.bottomBars as unknown as BarRun[], xT, L, yBB, 'bot');

  // ── 6. Barras superiores con posicionamiento por zona ───────────────────
  // Regla: si una barra coexiste con un ancla en el mismo tramo → fila 0.44m
  //        si está sola en su tramo (sin ancla) → fila 0.14m (BAR_OFF)
  if (res.topBars.length > 0) {
    const topAll  = res.topBars as unknown as BarRun[];
    const anchors = topAll.filter(b => b.isBase);
    const bastones = topAll.filter(b => !b.isBase);

    // Anclas siempre en la fila interior (BAR_OFF = 0.14m desde cara superior)
    if (anchors.length > 0) {
      drawBarRuns(dw, anchors, xT, L, yBT, 'top');
    }

    // Bastones: detectar solapamiento con anclas para elegir fila
    for (const bast of bastones) {
      const overlapsAnchor = anchors.some(a => bast.from < a.to && bast.to > a.from);
      // overlapsAnchor → isBase:false (fila 0.44m) | sólo bastón → isBase:true (fila 0.14m)
      drawBarRuns(dw, [{ ...bast, isBase: !overlapsAnchor }], xT, L, yBT, 'top');
    }
  }

  // ── 7. Zonas de ganchos de cortante ─────────────────────────────────────
  if (res.hookZones.length > 0) {
    const yHook = yOrig + Y_DB1 - 0.05;
    for (const hz of res.hookZones) {
      const x1   = xT + hz.from;
      const x2   = xT + hz.to;
      const xMid = (x1 + x2) / 2;
      dw.d.setActiveLayer('COTA');
      dw.ln(x1, yHook,        x2, yHook);
      dw.ln(x1, yHook,        x1, yHook + 0.07);
      dw.ln(x2, yHook,        x2, yHook + 0.07);
      dw.txC(xMid, yHook - 0.14, TH * 0.85, clean(hz.label), 'COTA');
    }
  }

  // ── 8. Cotas superiores (vanos libres entre apoyos) ──────────────────────
  const yCT = yOrig + Y_DT;
  for (let i = 0; i < sups.length - 1; i++) {
    dw.cota(sups[i].xR, yCT, sups[i+1].xL,
      `${(sups[i+1].xL - sups[i].xR).toFixed(2)}`);
  }

  // ── 9. Cotas inferiores ──────────────────────────────────────────────────
  const yC1 = yOrig + Y_DB1;
  const yC2 = yOrig + Y_DB2;
  const S   = sups;
  if (S.length >= 2) {
    dw.cota(xT,        yC1, S[0].xC,          `${(S[0].w/2).toFixed(2)}`);
    for (let i = 0; i < S.length - 1; i++) {
      if (i > 0) dw.cota(S[i].xL, yC1, S[i].xC, `${(S[i].w/2).toFixed(2)}`);
      dw.cota(S[i].xR, yC1, S[i+1].xL, `${(S[i+1].xL - S[i].xR).toFixed(2)}`);
      dw.cota(S[i+1].xL, yC1, S[i+1].xC, `${(S[i+1].w/2).toFixed(2)}`);
    }
    dw.cota(S[S.length-1].xC, yC1, xT+L, `${(S[S.length-1].w/2).toFixed(2)}`);
  }
  dw.cota(xT, yC2, xT+L, `${L.toFixed(2)} m`);
}
