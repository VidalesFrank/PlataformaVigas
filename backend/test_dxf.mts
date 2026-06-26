/**
 * Script de prueba — regenera el DXF con el Excel actual sin servidor HTTP.
 * Ejecutar: npx tsx test_dxf.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

import { parseEtabsFile }    from './src/parsers/etabs.parser.js';
import { groupBeamElements } from './src/design/beam-grouper.js';
import { designBeam }        from './src/design/designer.js';
import { generatePliegoDXF } from './src/export/dxf.generator.js';
import type { ProjectConfig } from './src/types/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const xlsxPath  = path.join(__dirname, '..', 'Input_Etabs_nuevo.xlsx');

console.log('\n── Cargando Excel:', xlsxPath);
const buffer = fs.readFileSync(xlsxPath);
const model  = parseEtabsFile(buffer);

console.log(`   Pisos: ${model.stories.join(', ')}`);
console.log(`   Combinaciones disponibles: ${model.loadCases.join(', ')}`);

const groups = groupBeamElements(model);
console.log(`   Grupos de vigas encontrados: ${groups.length}`);

// Configuración de diseño — ajustar si el proyecto usa parámetros distintos
const config: ProjectConfig = {
  ductility:       'DES',
  fy:              420,
  fys:             420,
  cover:           40,
  selectedCases:   model.loadCases,   // todas las combinaciones
  selectedBeamIds: groups.map(g => g.id),
};

console.log('\n── Diseñando todas las vigas...');
const results = groups.map((g, i) => {
  process.stdout.write(`   [${i + 1}/${groups.length}] ${g.story} dir:${g.direction} L=${g.totalLength.toFixed(2)}m  `);
  const r = designBeam(g, model, config);
  const warns = [...r.flexureZones.flatMap(z => z.warnings), ...r.shear.zones.flatMap(z => z.warnings)];
  console.log(r.ok ? '✓' : `⚠ ${warns[0] ?? ''}`);
  return r;
});

console.log('\n── Generando DXF (pliego)...');
const dxf     = generatePliegoDXF(results);
const outPath = path.join(__dirname, '..', 'despiece_test.dxf');
fs.writeFileSync(outPath, dxf, 'ascii');
console.log(`   Guardado en: ${outPath}\n`);

// Resumen de bastones (verificar fusión)
console.log('── Bastones generados (top y bot):');
let totalBastones = 0;
for (const r of results) {
  const tops = r.longitudinalLayout.topBars.filter(b => !b.isBase);
  const bots = r.longitudinalLayout.bottomBars.filter(b => !b.isBase);
  if (tops.length === 0 && bots.length === 0) continue;
  const name = `${r.beamGroup.story} dir:${r.beamGroup.direction} L=${r.beamGroup.totalLength.toFixed(2)}m`;
  console.log(`   ${name}`);
  for (const b of tops) {
    console.log(`     TOP  ${b.count}#${b.bar.number}  from=${b.from.toFixed(2)} to=${b.to.toFixed(2)}  L=${(b.to - b.from).toFixed(2)}m`);
    totalBastones++;
  }
  for (const b of bots) {
    console.log(`     BOT  ${b.count}#${b.bar.number}  from=${b.from.toFixed(2)} to=${b.to.toFixed(2)}  L=${(b.to - b.from).toFixed(2)}m`);
    totalBastones++;
  }
}
if (totalBastones === 0) console.log('   (ninguno — la corrida cubre toda la demanda)');

// Diagnóstico de óvalos de estribos — verificar que las 3 zonas se dibujen
const OVAL_RX = 0.50;
const OVAL_GAP = 0.05;
console.log('\n── Diagnóstico de óvalos por vano (primera viga como muestra):');
const sample = results[0];
const sups = sample.beamGroup.supports;
const loM  = sample.shear.confinedLength;
console.log(`   Viga: ${sample.beamGroup.story} dir:${sample.beamGroup.direction}  loM=${loM.toFixed(2)}m`);
for (let i = 0; i < sups.length - 1; i++) {
  const spanW  = sups[i + 1].position - (sups[i].position + sups[i].width);
  const loEff  = Math.min(loM, spanW * 0.35);
  const cxA1   = Math.max(OVAL_RX + 0.05, loEff / 2);
  const cxA2   = spanW - Math.max(OVAL_RX + 0.05, loEff / 2);
  const cxB    = spanW / 2;
  const rightFits  = cxA2 - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP;
  const centerFits = rightFits
    && cxB - OVAL_RX > cxA1 + OVAL_RX + OVAL_GAP
    && cxB + OVAL_RX + OVAL_GAP < cxA2 - OVAL_RX;
  console.log(`   Vano ${i+1}: spanW=${spanW.toFixed(2)}m  loEff=${loEff.toFixed(2)}m  IZQ=✓  CENTRO=${centerFits ? '✓' : '✗'}  DER=${rightFits ? '✓' : '✗'}`);
}
