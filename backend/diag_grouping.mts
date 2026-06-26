/**
 * Diagnóstico de consistencia de agrupaciones de vigas.
 * Para cada grupo verifica que sus frames tengan registros de fuerzas
 * y que los momentos sean razonables (no todos cero).
 * Ejecutar: npx tsx diag_grouping.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { parseEtabsFile }    from './src/parsers/etabs.parser.js';
import { groupBeamElements } from './src/design/beam-grouper.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buffer = fs.readFileSync(path.join(__dirname, '..', 'Input_Etabs_nuevo.xlsx'));
const model  = parseEtabsFile(buffer);
const groups = groupBeamElements(model);

const allCases = model.loadCases;
console.log(`\nCasos de carga disponibles: ${allCases.length}`);
console.log(`Grupos de vigas: ${groups.length}\n`);

let problemasEncontrados = 0;

for (const g of groups) {
  const rows: string[] = [];
  let vigaSinFuerzas = false;

  for (let i = 0; i < g.elements.length; i++) {
    const elem    = g.elements[i];
    const offset  = g.offsets[i];
    const records = model.forces.get(elem.uniqueName) ?? [];

    // Fuerzas de todos los casos seleccionados
    const todosLosCasos = new Set(records.map(r => r.outputCase));
    const maxM3 = records.reduce((mx, r) => Math.max(mx, Math.abs(r.M3)), 0);
    const stations = [...new Set(records.map(r => r.station))].sort((a,b) => a-b);

    const ok    = records.length > 0 && maxM3 > 0.001;
    const marca = ok ? '✓' : (records.length === 0 ? '⚠ SIN FUERZAS' : '⚠ M3≈0');

    rows.push(
      `  Frame[${i}] id=${elem.uniqueName} label=${elem.label} ` +
      `offset=${offset.toFixed(2)}m L=${elem.length.toFixed(3)}m ` +
      `registros=${records.length} casos=${todosLosCasos.size} ` +
      `|M3|max=${maxM3.toFixed(1)}kN·m ` +
      `estaciones=[${stations.map(s => s.toFixed(2)).join(',')}] ` +
      marca
    );

    if (!ok) vigaSinFuerzas = true;
  }

  if (vigaSinFuerzas) {
    problemasEncontrados++;
    console.log(`⚠ PROBLEMA: ${g.story} dir:${g.direction} L=${g.totalLength.toFixed(2)}m id=${g.id}`);
    rows.forEach(r => console.log(r));
    console.log('');
  }
}

if (problemasEncontrados === 0) {
  console.log('✓ Todos los grupos tienen fuerzas no nulas en todos sus frames.');
  console.log('\nResumen de los primeros 3 grupos (muestra):');
  for (const g of groups.slice(0, 3)) {
    console.log(`\n  ${g.story} dir:${g.direction} L=${g.totalLength.toFixed(2)}m  frames=${g.elements.length}`);
    for (let i = 0; i < g.elements.length; i++) {
      const elem   = g.elements[i];
      const recs   = model.forces.get(elem.uniqueName) ?? [];
      const maxM3  = recs.reduce((mx, r) => Math.max(mx, Math.abs(r.M3)), 0);
      const nCasos = new Set(recs.map(r => r.outputCase)).size;
      console.log(`    Frame[${i}] id=${elem.uniqueName} label=${elem.label}  registros=${recs.length}  casos=${nCasos}  |M3|max=${maxM3.toFixed(1)} kN·m`);
    }
  }
}
