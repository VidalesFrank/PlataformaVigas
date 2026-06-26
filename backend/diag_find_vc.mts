/**
 * Busca "V-C" o "VC" en todas las hojas del Excel y lista grupos P03 dir:X.
 * Ejecutar: npx tsx diag_find_vc.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { fileURLToPath } from 'url';
import { parseEtabsFile }    from './src/parsers/etabs.parser.js';
import { groupBeamElements } from './src/design/beam-grouper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const xlsxPath  = path.join(__dirname, '..', 'Input_Etabs_nuevo.xlsx');

// ── Buscar "VC" o "V-C" en todas las hojas ────────────────────────────────
const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
console.log('\n── Hojas en el Excel:', wb.SheetNames.join(', '));
console.log('\n── Buscando "V-C" o "VC" en todas las hojas...');

for (const sheetName of wb.SheetNames) {
  const ws   = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as unknown[][];
  const hits: string[] = [];
  for (let ri = 0; ri < rows.length; ri++) {
    for (let ci = 0; ci < (rows[ri] as unknown[]).length; ci++) {
      const cell = String((rows[ri] as unknown[])[ci] ?? '').toUpperCase();
      if (cell.replace(/-/g,'').includes('VC') && cell.length < 20) {
        hits.push(`  fila ${ri} col[${ci}] = "${(rows[ri] as unknown[])[ci]}"`);
      }
    }
  }
  if (hits.length > 0) {
    console.log(`\n  Hoja "${sheetName}":`);
    hits.slice(0, 10).forEach(h => console.log(h));
  }
}

// ── Cabeceras de "Beam Object Connectivity" ───────────────────────────────
const beamRows = XLSX.utils.sheet_to_json(wb.Sheets['Beam Object Connectivity'], { header: 1, defval: null }) as unknown[][];
console.log('\n── Cabeceras "Beam Object Connectivity" (fila 1):');
(beamRows[1] as unknown[]).forEach((v, ci) => { if (v) console.log(`   col[${ci}] = "${v}"`); });

console.log('\n── Primeras 5 filas de datos:');
const dataBeam = beamRows.slice(3).filter(r => (r as unknown[]).some(c => c !== null));
for (let i = 0; i < Math.min(5, dataBeam.length); i++) {
  const row = dataBeam[i] as unknown[];
  console.log(`   ${row.filter(v => v !== null).map((v, _) => v).join(' | ')}`);
}

// ── Grupos P03 dir:X detallados ───────────────────────────────────────────
const model  = parseEtabsFile(fs.readFileSync(xlsxPath));
const groups = groupBeamElements(model);
const p3X    = groups.filter(g => g.story === 'P03' && g.direction === 'X');

console.log(`\n── Grupos P03 dir:X (${p3X.length} grupos):`);
console.log(`   ${'#'.padEnd(3)} ${'L(m)'.padEnd(8)} ${'frames'.padEnd(8)} Etiquetas de frames`);
p3X.sort((a,b) => a.totalLength - b.totalLength).forEach((g, i) => {
  const labels = g.elements.map(e => e.label).join(', ');
  const recs   = g.elements.flatMap(e => model.forces.get(e.uniqueName) ?? []);
  const peak   = recs.reduce((mx, r) => Math.max(mx, Math.abs(r.M3)), 0);
  console.log(`   ${String(i+1).padEnd(3)} ${g.totalLength.toFixed(2).padEnd(8)} ${String(g.elements.length).padEnd(8)} [${labels}]  |M3|pico=${peak.toFixed(0)} kN·m`);
});
