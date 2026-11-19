/**
 * Roundtrip test: DXF → DWG → DXF a través de ODA File Converter.
 *
 * Objetivo: ver EXACTAMENTE qué le hace ODA a nuestras TEXT entities al
 * convertirlas a DWG. El DXF que sale del roundtrip es el equivalente textual
 * del contenido del DWG — si AutoCAD renderiza mal el DWG, es porque algo en
 * ese DXF está diferente al original.
 *
 * Uso: npx tsx scripts/test-text-align-roundtrip.ts
 *
 * Asume que text-align-before.dxf ya existe (correr test-text-align.ts primero).
 * Produce text-align-roundtrip.dxf y lo diffea contra el original.
 */

import { convertDxfToDwg, convertDwgToDxf } from '../src/export/dwg-converter.js';
import { readFileSync, writeFileSync } from 'node:fs';

async function main() {
  const beforePath = 'text-align-before.dxf';
  const roundtripPath = 'text-align-roundtrip.dxf';

  const beforeDxf = readFileSync(beforePath, 'utf-8');
  console.log(`Leído ${beforePath} (${beforeDxf.length} bytes)`);

  const t0 = Date.now();
  const dwg = await convertDxfToDwg(beforeDxf);
  console.log(`DXF → DWG: ${dwg.length} bytes (${Date.now() - t0} ms)`);

  const t1 = Date.now();
  const roundtripDxf = await convertDwgToDxf(dwg);
  console.log(`DWG → DXF: ${roundtripDxf.length} bytes (${Date.now() - t1} ms)`);

  writeFileSync(roundtripPath, roundtripDxf);
  console.log(`Escrito: ${roundtripPath}`);
  console.log('');
  console.log('Ahora correr:');
  console.log(`  npx tsx scripts/diff-dxf-texts.ts ${beforePath} ${roundtripPath}`);
}

main().catch(e => { console.error(e); process.exit(1); });
