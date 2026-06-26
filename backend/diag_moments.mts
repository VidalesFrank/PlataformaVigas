/**
 * Diagnóstico de momentos: compara M3 raw del ETABS vs envolvente interpolada.
 * Ejecutar: npx tsx diag_moments.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { parseEtabsFile }    from './src/parsers/etabs.parser.js';
import { groupBeamElements } from './src/design/beam-grouper.js';
import { computeEnvelope }   from './src/design/envelope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buffer = fs.readFileSync(path.join(__dirname, '..', 'Input_Etabs.xlsx'));
const model  = parseEtabsFile(buffer);
const groups = groupBeamElements(model);

// Analizar la primera viga de Piso 1 dir X
const sample = groups.find(g => g.story === 'Piso 1' && g.direction === 'X');
if (!sample) { console.log('No se encontró la viga'); process.exit(1); }

console.log(`\n── Viga: ${sample.story} dir:${sample.direction}  L=${sample.totalLength.toFixed(3)}m`);
console.log(`   Elementos (frames): ${sample.elements.length}`);

// Mostrar estaciones ETABS raw por elemento (solo combos de diseño)
const designCases = model.loadCases.filter(c => c.includes('_d') || c.startsWith('('));
console.log(`\n── Estaciones ETABS raw por frame (solo combos _d):`)
for (let i = 0; i < sample.elements.length; i++) {
  const elem   = sample.elements[i];
  const offset = sample.offsets[i];
  const records = (model.forces.get(elem.uniqueName) ?? [])
    .filter(r => designCases.includes(r.outputCase));

  // Agrupar por estación → max |M3|
  const byStation = new Map<number, number>();
  for (const r of records) {
    const cur = byStation.get(r.station) ?? 0;
    if (Math.abs(r.M3) > Math.abs(cur)) byStation.set(r.station, r.M3);
  }

  const sorted = [...byStation.entries()].sort((a,b) => a[0]-b[0]);
  const maxM3  = Math.max(...sorted.map(([,v]) => Math.abs(v)));
  console.log(`\n   Frame ${i+1} (offset=${offset.toFixed(2)}m, L=${elem.length.toFixed(3)}m)  |M3|max=${maxM3.toFixed(1)} kN·m`);
  for (const [st, m3] of sorted) {
    const glob = offset + st;
    console.log(`     st=${st.toFixed(3)}m (glob=${glob.toFixed(3)}m)  M3=${m3.toFixed(1)} kN·m`);
  }
}

// Envolvente interpolada (21 pts)
const envelope = computeEnvelope(sample, model, designCases);
console.log(`\n── Envolvente interpolada (${envelope.length} pts, casos _d):`);
for (const pt of envelope) {
  console.log(`   x=${pt.stationGlobal.toFixed(3)}m  maxM3=${pt.maxM3.toFixed(1)}  minM3=${pt.minM3.toFixed(1)}`);
}

// Comparar máximos
const rawMax  = Math.max(...[...model.forces.values()].flatMap(recs =>
  recs.filter(r => designCases.includes(r.outputCase)).map(r => Math.abs(r.M3))
).filter(v => isFinite(v)));
const envMax  = Math.max(...envelope.map(p => Math.max(Math.abs(p.maxM3), Math.abs(p.minM3))));
console.log(`\n── Resumen:`);
console.log(`   |M3| máximo en ETABS raw (todos los frames): ${rawMax.toFixed(1)} kN·m`);
console.log(`   |M3| máximo en envolvente (21 pts):          ${envMax.toFixed(1)} kN·m`);
if (rawMax > 0) {
  const pct = ((rawMax - envMax) / rawMax * 100).toFixed(1);
  console.log(`   Diferencia: ${pct}% — ${Number(pct) > 5 ? '⚠ POSIBLE SUBESTIMACIÓN' : '✓ OK'}`);
}
