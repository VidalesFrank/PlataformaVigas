/**
 * Memoria de Cálculo PDF — UNA PÁGINA POR VIGA
 * Layout compacto: header + datos sección + flexión + cortante + barras + cantidades
 * Normativa: NSR-10 DES/DMO | ACI 318-14
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const PDFDocument = require('pdfkit');
import type { BeamDesignResult } from '../types/index.js';

// ─── Pesos de barras ──────────────────────────────────────────────────────────
const BAR_WEIGHT: Record<number, number> = {
  2:0.250, 3:0.560, 4:0.994, 5:1.552,
  6:2.235, 7:3.042, 8:3.974, 10:6.405,
};

// ─── Paleta de colores ────────────────────────────────────────────────────────
const C = {
  navy:   '#0F172A', blue:   '#1E40AF', ok:    '#065F46',
  warn:   '#92400E', red:    '#7F1D1D', light: '#F8FAFC',
  gray:   '#64748B', white:  '#FFFFFF', border:'#CBD5E1',
};

// ─── Punto de entrada — Promise<Buffer> ───────────────────────────────────────
export function generateMemoriaPDF(results: BeamDesignResult[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      margin: 36,
      size:   'Letter',          // 612 × 792 pt
      autoFirstPage: false,       // Controlamos las páginas manualmente
    });

    doc.on('data',  (c: Buffer) => chunks.push(c));
    doc.on('end',   ()          => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // ── Carátula ─────────────────────────────────────────────────────────────
    doc.addPage();
    drawCover(doc, results);

    // ── Una página compacta por viga ──────────────────────────────────────────
    for (let i = 0; i < results.length; i++) {
      doc.addPage();
      drawBeamPage(doc, results[i], i + 1, results.length);
    }

    doc.end();
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// CARÁTULA
// ════════════════════════════════════════════════════════════════════════════════
function drawCover(doc: typeof PDFDocument, results: BeamDesignResult[]): void {
  const W = 612, M = 36;

  // Banda azul superior
  doc.rect(0, 0, W, 160).fill(C.navy);
  doc.fillColor(C.white).font('Helvetica-Bold').fontSize(24)
    .text('MEMORIA DE CÁLCULO', M, 50, { align: 'center', width: W - 2*M });
  doc.font('Helvetica').fontSize(13)
    .text('Diseño de Vigas de Concreto Reforzado · NSR-10', M, 90, { align: 'center', width: W - 2*M });
  doc.font('Helvetica').fontSize(10).fillColor('#94A3B8')
    .text('StructBIM Platform · Generado automáticamente', M, 118, { align: 'center', width: W - 2*M });

  // Recuadro de parámetros
  let y = 185;
  doc.rect(M, y, W-2*M, 180).stroke(C.border);
  doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(10)
    .text('PARÁMETROS DE DISEÑO', M+12, y+12);
  doc.moveTo(M, y+28).lineTo(W-M, y+28).stroke(C.border);

  const r0 = results[0];
  const params = [
    ['Norma',          'NSR-10 (ACI 318-14)'],
    ['Ductilidad',     r0?.config?.ductility ?? 'DES'],
    ['fy longitudinal',`${r0?.config?.fy ?? 420} MPa  (ASTM A615 Gr.60)`],
    ['fy estribos',    `${r0?.config?.fys ?? 420} MPa`],
    ['Recubrimiento',  `${r0?.config?.cover ?? 40} mm`],
    ['Vigas diseñadas',`${results.length}`],
    ['Vigas OK',       `${results.filter(r=>r.ok).length}`],
    ['Advertencias',   `${results.filter(r=>!r.ok).length}  (revisar sección)`],
    ['Fecha',          new Date().toLocaleDateString('es-CO',{dateStyle:'long'})],
  ];
  params.forEach(([k,v], i) => {
    const row_y = y + 36 + i * 15;
    const bg = i % 2 === 0 ? C.light : C.white;
    doc.rect(M, row_y, W-2*M, 15).fill(bg);
    doc.fillColor(C.gray).font('Helvetica').fontSize(8).text(k, M+6, row_y+4);
    doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(8)
      .text(v, M+180, row_y+4, { width: W-2*M-186, align: 'right' });
  });

  // Calibres seleccionados
  y = 390;
  doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(10)
    .text('RESUMEN DE CALIBRES', M, y);
  const byBar: Record<string, number> = {};
  results.forEach(r => {
    const b = `#${r.longitudinalLayout.topBars[0]?.bar?.number ?? '?'}`;
    byBar[b] = (byBar[b] ?? 0) + 1;
  });
  let xb = M;
  Object.entries(byBar).sort().forEach(([bar, n]) => {
    doc.rect(xb, y+16, 90, 44).fillAndStroke(C.light, C.border);
    doc.fillColor(C.blue).font('Helvetica-Bold').fontSize(18)
      .text(bar, xb, y+24, { width: 90, align: 'center' });
    doc.fillColor(C.gray).font('Helvetica').fontSize(8)
      .text(`${n} vigas`, xb, y+42, { width: 90, align: 'center' });
    xb += 100;
  });
}

// ════════════════════════════════════════════════════════════════════════════════
// PÁGINA DE UNA VIGA — LAYOUT COMPACTO (todo en una hoja Letter)
// ════════════════════════════════════════════════════════════════════════════════
function drawBeamPage(
  doc: typeof PDFDocument, r: BeamDesignResult, idx: number, total: number
): void {
  const W = 612, M = 36;
  const CW = W - 2*M;   // content width = 540pt
  let y = 36;

  // ── HEADER ────────────────────────────────────────────────────────────────
  const ok = r.ok;
  doc.rect(0, 0, W, 36).fill(ok ? C.navy : C.red);
  doc.fillColor(C.white).font('Helvetica-Bold').fontSize(10)
    .text(
      `V-${idx}  ·  ${r.beamGroup.story}  ·  ${r.beamGroup.section.name.split('_(')[0]}  ·  L=${r.beamGroup.totalLength.toFixed(2)} m`,
      M, 10
    );
  doc.fillColor('#94A3B8').font('Helvetica').fontSize(8)
    .text(`${idx}/${total}  |  ${ok ? 'DISEÑO OK ✓' : 'SECCIÓN INSUFICIENTE ⚠'}`, W-M-160, 14);
  y = 44;

  // ── COLUMNAS: datos sección (izq) + estribos (der) ───────────────────────
  const colL = M, colR = M + CW/2 + 8;
  const colW = CW/2 - 4;

  // Datos de sección
  const g = r.beamGroup;
  y = sectionBand(doc, 'SECCIÓN', colL, y, colW);
  const sec = g.section;
  const secRows = [
    ['b × h', `${(sec.width*100).toFixed(0)} × ${(sec.depth*100).toFixed(0)} cm`],
    ["f'c",   `${sec.fc} MPa`],
    ['fy / fys', `${r.config.fy} / ${r.config.fys} MPa`],
    ['Recubrimiento', `${r.config.cover} mm`],
    ['Longitud libre', `${g.clearLength.toFixed(2)} m`],
    ['Ductilidad', r.config.ductility],
  ];
  secRows.forEach(([k,v], i) => {
    const ry = y + i*12;
    doc.rect(colL, ry, colW, 12).fill(i%2===0 ? C.light : C.white);
    doc.fillColor(C.gray).font('Helvetica').fontSize(7).text(k, colL+4, ry+3);
    doc.fillColor(C.navy).font('Helvetica-Bold').fontSize(7)
      .text(v, colL+4, ry+3, { width: colW-8, align: 'right' });
  });
  const yAfterSec = y + secRows.length * 12 + 6;

  // Estribos
  let ySh = sectionBand(doc, 'ESTRIBOS', colR, 44, colW);
  const shRows = r.shear.zones.map(z => {
    const n = Math.floor((z.to - z.from) * 100 / z.spacing) + 1;
    return [`${z.label.split(' ')[0]} ${z.label.split(' ')[1]}`,
            `#${z.bar.number}@${z.spacing}cm  (${n} est.)`,
            z.ok ? '✓' : '✗'];
  });
  shRows.forEach(([zona, esp, st], i) => {
    const ry = ySh + i*12;
    doc.rect(colR, ry, colW, 12).fill(i%2===0 ? C.light : C.white);
    doc.fillColor(C.gray).font('Helvetica').fontSize(7).text(zona, colR+4, ry+3);
    const stColor = st === '✓' ? C.ok : C.warn;
    doc.fillColor(stColor).font('Helvetica-Bold').fontSize(7)
      .text(esp + '  ' + st, colR+4, ry+3, { width: colW-8, align: 'right' });
  });
  // lo
  const loY = ySh + shRows.length*12 + 2;
  doc.fillColor(C.gray).font('Helvetica-Bold').fontSize(7)
    .text(`lo = ${(r.shear.confinedLength*100).toFixed(0)} cm  (NSR-10 max(2h, Ln/6, 45cm))`,
      colR+4, loY);

  y = Math.max(yAfterSec, loY + 16) + 4;

  // ── VERIFICACIÓN A FLEXIÓN ─────────────────────────────────────────────────
  y = sectionBand(doc, 'VERIFICACIÓN A FLEXIÓN  —  φ = 0.90 (controlada tensión) | NSR-10 DES', M, y, CW);
  const flexH = ['Zona', 'Mu+ kN·m', 'Mu- kN·m', 'Arm. Inferior', 'φMn↓', 'Arm. Superior', 'φMn↑', 'OK'];
  const flexW = [70, 50, 50, 85, 45, 85, 45, 30];
  y = drawRow(doc, flexH, flexW, M, y, true);
  r.flexureZones.forEach((z, i) => {
    const ok_z = z.ok_top && z.ok_bot;
    const row = [
      z.label,
      z.Mu_pos.toFixed(1),
      z.Mu_neg.toFixed(1),
      `${z.bot.count}#${z.bot.bar.number} (${(z.bot.totalArea/100).toFixed(1)}cm²)`,
      z.phi_Mn_bot.toFixed(1),
      `${z.top.count}#${z.top.bar.number} (${(z.top.totalArea/100).toFixed(1)}cm²)`,
      z.phi_Mn_top.toFixed(1),
      ok_z ? '✓' : '✗',
    ];
    y = drawRow(doc, row, flexW, M, y, false, i%2===0,
      ok_z ? undefined : C.warn, (ci) => ci===7 ? (ok_z?C.ok:C.warn) : undefined);
  });
  y += 4;

  // ── LAYOUT DE BARRAS ─────────────────────────────────────────────────────
  y = sectionBand(doc, 'REFUERZO LONGITUDINAL PROPUESTO', M, y, CW);
  const barsH = ['Tipo', 'Barras', 'Desde (m)', 'Hasta (m)', 'Longitud / Piezas', 'Ganchos'];
  const barsW = [90, 50, 55, 55, 195, 95];
  y = drawRow(doc, barsH, barsW, M, y, true);
  const allBars = [
    ...r.longitudinalLayout.topBars.map(b => ({ tipo: b.isBase ? 'Corrida sup.' : 'Bastón sup.', b })),
    ...r.longitudinalLayout.bottomBars.map(b => ({ tipo: b.isBase ? 'Corrida inf.' : 'Bastón inf.', b })),
  ];
  allBars.forEach(({ tipo, b: bar }, i) => {
    const hooks = [bar.hookLeft?'← gancho':'', bar.hookRight?'gancho →':''].filter(Boolean).join(' · ') || 'ancla ld';
    const pieces = bar.pieces ?? [];
    const lenStr = pieces.length > 1
      ? pieces.map(p => p.length.toFixed(2)).join('+')+'m'
      : `${(bar.to - bar.from).toFixed(2)} m`;
    const row = [
      tipo,
      `${bar.count}#${bar.bar.number}`,
      bar.from.toFixed(2),
      bar.to.toFixed(2),
      lenStr,
      hooks,
    ];
    y = drawRow(doc, row, barsW, M, y, false, i%2===0);
  });
  y += 4;

  // ── CANTIDADES DE ACERO ────────────────────────────────────────────────────
  y = sectionBand(doc, 'CUANTIFICACIÓN DE ACERO', M, y, CW);
  const qtH = ['Calibre', 'Descripción', 'Piezas', 'Long. total (m)', 'kg/m', 'Total (kg)'];
  const qtW = [45, 220, 45, 80, 60, 90];
  y = drawRow(doc, qtH, qtW, M, y, true);

  // Longitudinal
  const logItems: string[][] = [];
  allBars.forEach(({ tipo, b: bar }, i) => {
    const w = BAR_WEIGHT[bar.bar.number] ?? 2.235;
    const pcs2 = bar.pieces ?? [];
    const len = pcs2.length > 1
      ? bar.count * pcs2.reduce((s, p) => s + p.length, 0)
      : bar.count * (bar.to - bar.from);
    const n = pcs2.length > 1 ? bar.count * pcs2.length : bar.count;
    logItems.push([
      `#${bar.bar.number}`, tipo, String(n),
      len.toFixed(2), w.toFixed(3), (len*w).toFixed(1)
    ]);
  });
  // Estribos
  const b_mm = g.section.width * 1000;
  const h_mm = g.section.depth * 1000;
  const cov  = r.config.cover;
  r.shear.zones.forEach(z => {
    const n    = Math.floor((z.to-z.from)*100/z.spacing)+1;
    const lEst = (2*((b_mm-2*cov)+(h_mm-2*cov))/1000) + 0.22;
    const w    = BAR_WEIGHT[z.bar.number] ?? 0.560;
    logItems.push([
      `#${z.bar.number}`,
      `Estribos ${z.label.includes('Central')?'central':'conf.'} @${z.spacing}cm`,
      String(n), (n*lEst).toFixed(2), w.toFixed(3), (n*lEst*w).toFixed(1)
    ]);
  });

  logItems.forEach((row, i) => {
    y = drawRow(doc, row, qtW, M, y, false, i%2===0);
  });

  const totalKg = logItems.reduce((s, row) => s + parseFloat(row[5]), 0);
  // Total
  doc.rect(M, y, CW, 13).fill(C.navy);
  doc.fillColor(C.white).font('Helvetica-Bold').fontSize(7.5)
    .text('TOTAL ACERO', M+4, y+3);
  doc.text(`${totalKg.toFixed(1)} kg`, M+4, y+3, { width: CW-8, align: 'right' });
  y += 13;

  // ── ESTADO FINAL ──────────────────────────────────────────────────────────
  const stY = 756 - 22;
  const stColor = r.ok ? '#D1FAE5' : '#FEF3C7';
  const stBorder= r.ok ? '#059669' : '#D97706';
  const stText  = r.ok
    ? `✓  DISEÑO CUMPLE NSR-10 ${r.config.ductility}  |  Mpr izq=${r.Mpr_left.toFixed(1)} kN·m  |  Mpr der=${r.Mpr_right.toFixed(1)} kN·m`
    : `⚠  SECCIÓN INSUFICIENTE — Revisar dimensiones  |  Mpr izq=${r.Mpr_left.toFixed(1)} kN·m  |  Mpr der=${r.Mpr_right.toFixed(1)} kN·m`;
  doc.rect(M, stY, CW, 16).fillAndStroke(stColor, stBorder);
  doc.fillColor(r.ok ? C.ok : C.warn).font('Helvetica-Bold').fontSize(7.5)
    .text(stText, M+4, stY+4, { width: CW-8, align: 'center' });
}

// ─── Helpers de dibujo ────────────────────────────────────────────────────────

function sectionBand(doc: typeof PDFDocument, title: string, x: number, y: number, w: number): number {
  doc.rect(x, y, w, 13).fill(C.navy);
  doc.fillColor(C.white).font('Helvetica-Bold').fontSize(7.5).text(title, x+4, y+3);
  return y + 14;
}

function drawRow(
  doc: typeof PDFDocument,
  cells: string[], widths: number[],
  x: number, y: number,
  isHeader: boolean,
  altRow = false,
  rowBg?: string,
  cellColorFn?: (ci: number) => string | undefined,
): number {
  const rH = 12;
  const bg = isHeader ? C.navy : (rowBg ?? (altRow ? C.light : C.white));
  doc.rect(x, y, widths.reduce((a,b)=>a+b, 0), rH).fill(bg);

  let cx = x;
  cells.forEach((cell, ci) => {
    const cellColor = isHeader ? C.white
      : cellColorFn?.(ci) ?? C.navy;
    const font = (isHeader || (cellColorFn?.(ci) && cellColorFn(ci) !== C.navy))
      ? 'Helvetica-Bold' : 'Helvetica';
    doc.fillColor(cellColor).font(font).fontSize(isHeader ? 7 : 7)
      .text(cell, cx+3, y+3, { width: widths[ci]-6, ellipsis: true });
    cx += widths[ci];
  });

  return y + rH;
}
