/**
 * Test de escritorio — Viga V-C, Piso 3, dirección X.
 * Compara M3 raw del ETABS vs envolvente que usa el motor de diseño.
 * Ejecutar: npx tsx diag_vc.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { parseEtabsFile }    from './src/parsers/etabs.parser.js';
import { groupBeamElements } from './src/design/beam-grouper.js';
import { computeEnvelope }   from './src/design/envelope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const xlsxPath  = path.join(__dirname, '..', 'Input_Etabs_nuevo.xlsx');

console.log('\n── Cargando:', xlsxPath);
const buffer = fs.readFileSync(xlsxPath);
const model  = parseEtabsFile(buffer);
const groups = groupBeamElements(model);

// ── 1. Buscar frames con label que contenga "V-C" o "VC" ──────────────────
const vcFrames = model.beamElements.filter(e =>
  e.label.replace(/-/g,'').toUpperCase().includes('VC')
);
console.log(`\n── Frames con label ≈ V-C: ${vcFrames.length}`);
for (const f of vcFrames) {
  const recs = model.forces.get(f.uniqueName) ?? [];
  const maxM3 = recs.reduce((mx, r) => Math.max(mx, Math.abs(r.M3)), 0);
  console.log(`   id=${f.uniqueName}  label="${f.label}"  story="${f.story}"  L=${f.length.toFixed(3)}m  registros=${recs.length}  |M3|max=${maxM3.toFixed(1)} kN·m`);
}

// ── 2. Grupos en Piso 3 (o P03) dirección X ───────────────────────────────
const p3Groups = groups.filter(g =>
  (g.story === 'Piso 3' || g.story === 'P03' || g.story === 'PISO 3' || g.story.includes('3')) &&
  g.direction === 'X'
);
console.log(`\n── Grupos dir:X con "3" en story: ${p3Groups.length}`);
for (const g of p3Groups) {
  const labels = g.elements.map(e => e.label).join(', ');
  console.log(`   id=${g.id}  story="${g.story}"  L=${g.totalLength.toFixed(2)}m  frames=${g.elements.length}  labels=[${labels}]`);
}

// ── 3. Identificar el grupo V-C: B85, B1, B2, B3, B4, B5, B109 ───────────
// El usuario confirmó que la viga V-C corresponde a este grupo en P03 dir:X.
const VC_LABELS = new Set(['B85', 'B1', 'B2', 'B3', 'B4', 'B5', 'B109']);
const target = groups.find(g =>
  g.story === 'P03' &&
  g.direction === 'X' &&
  g.elements.some(e => VC_LABELS.has(e.label))
);

if (!target) {
  console.log('\n⚠ No se encontró el grupo V-C con labels B85,B1..B5,B109 en P03 dir:X.');
  process.exit(1);
}

console.log(`\n── Grupo seleccionado:`);
console.log(`   id=${target.id}  story="${target.story}"  dir:${target.direction}  L=${target.totalLength.toFixed(2)}m  frames=${target.elements.length}`);

// ── 4. M3 raw por frame ───────────────────────────────────────────────────
console.log('\n══════════════════════════════════════════════════');
console.log('  M3 RAW POR FRAME (desde ETABS)');
console.log('══════════════════════════════════════════════════');
const allCases = model.loadCases;

for (let i = 0; i < target.elements.length; i++) {
  const elem   = target.elements[i];
  const offset = target.offsets[i];
  const recs   = (model.forces.get(elem.uniqueName) ?? [])
    .filter(r => allCases.includes(r.outputCase));

  // Agrupar por estación → [min, max] M3
  const byStation = new Map<number, { min: number; max: number; cases: Set<string> }>();
  for (const r of recs) {
    if (!byStation.has(r.station)) byStation.set(r.station, { min: r.M3, max: r.M3, cases: new Set() });
    const e = byStation.get(r.station)!;
    e.min = Math.min(e.min, r.M3);
    e.max = Math.max(e.max, r.M3);
    e.cases.add(r.outputCase);
  }

  const sorted = [...byStation.entries()].sort((a,b) => a[0]-b[0]);
  const peak   = sorted.reduce((mx, [,v]) => Math.max(mx, Math.abs(v.min), Math.abs(v.max)), 0);

  console.log(`\nFrame[${i+1}]  id=${elem.uniqueName}  label="${elem.label}"  offset=${offset.toFixed(3)}m  L=${elem.length.toFixed(3)}m`);
  console.log(`  casos disponibles: ${[...new Set(recs.map(r=>r.outputCase))].join(', ')}`);
  console.log(`  |M3|_peak = ${peak.toFixed(1)} kN·m`);
  console.log(`  ${'station(elem)'.padEnd(14)} ${'glob(m)'.padEnd(10)} ${'M3_min(kN·m)'.padEnd(14)} ${'M3_max(kN·m)'.padEnd(14)} casos`);
  for (const [st, v] of sorted) {
    const glob = offset + st;
    console.log(
      `  ${st.toFixed(4).padEnd(14)} ${glob.toFixed(4).padEnd(10)} ` +
      `${v.min.toFixed(2).padEnd(14)} ${v.max.toFixed(2).padEnd(14)} ${v.cases.size}`
    );
  }
}

// ── 5. Envolvente de diseño (21 pts) ──────────────────────────────────────
console.log('\n══════════════════════════════════════════════════');
console.log('  ENVOLVENTE DE DISEÑO (21 estaciones globales)');
console.log('══════════════════════════════════════════════════');
const envelope = computeEnvelope(target, model, allCases);
console.log(`\n  ${'x_glob(m)'.padEnd(12)} ${'M3_max(kN·m)'.padEnd(16)} ${'M3_min(kN·m)'}`);
for (const pt of envelope) {
  console.log(
    `  ${pt.stationGlobal.toFixed(4).padEnd(12)} ` +
    `${pt.maxM3.toFixed(2).padEnd(16)} ` +
    `${pt.minM3.toFixed(2)}`
  );
}

// ── 6. Resumen comparativo ────────────────────────────────────────────────
const rawPeak = target.elements.reduce((mx, elem) => {
  const recs = (model.forces.get(elem.uniqueName) ?? []).filter(r => allCases.includes(r.outputCase));
  return Math.max(mx, ...recs.map(r => Math.abs(r.M3)));
}, 0);
const envPeak = envelope.reduce((mx, p) => Math.max(mx, Math.abs(p.maxM3), Math.abs(p.minM3)), 0);

console.log('\n══════════════════════════════════════════════════');
console.log('  RESUMEN');
console.log('══════════════════════════════════════════════════');
console.log(`  |M3| pico  RAW (ETABS):        ${rawPeak.toFixed(1)} kN·m`);
console.log(`  |M3| pico  ENVOLVENTE (diseño): ${envPeak.toFixed(1)} kN·m`);
if (rawPeak > 0) {
  const diff = (rawPeak - envPeak) / rawPeak * 100;
  console.log(`  Diferencia: ${diff.toFixed(1)}%  ${Math.abs(diff) > 5 ? '⚠ REVISAR' : '✓ OK'}`);
}
console.log('');
