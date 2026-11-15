import { DxfDocument } from '../src/export/dxf-core/document.js';
import { convertDxfToDwg } from '../src/export/dwg-converter.js';
import { writeFileSync } from 'fs';

async function main() {
  const doc = new DxfDocument({ unitsScale: 1, insUnits: 6 });
  doc.addLayer({ name: 'TEST', color: 1 });
  doc.addLayer({ name: 'COTAS', color: 2 });
  doc.addDimStyle({
    name: 'MY_DIM',
    textStyle: 'Standard',
    textHeight: 0.15,
    arrowSize: 0.10,
    extensionLineOffset: 0.03,
    extensionLineExtension: 0.08,
    dimLineGap: 0.04,
    decimals: 2,
  });

  doc.line([0, 0], [10, 0], { layer: 'TEST' });
  doc.line([0, 0], [0, 10], { layer: 'TEST' });
  doc.line([10, 0], [10, 10], { layer: 'TEST' });
  doc.line([0, 10], [10, 10], { layer: 'TEST' });

  // Cota horizontal
  doc.alignedDim([0, 0], [10, 0], [5, -2], { layer: 'COTAS', dimStyle: 'MY_DIM' });
  // Cota vertical
  doc.alignedDim([0, 0], [0, 10], [-2, 5], { layer: 'COTAS', dimStyle: 'MY_DIM' });

  const t0 = Date.now();
  const dwg = await convertDxfToDwg(doc.toDxf());
  const dt = Date.now() - t0;

  const out = process.argv[2] ?? 'test-dim.dwg';
  writeFileSync(out, dwg);
  console.log(`DWG escrito en ${out} (${dwg.length} bytes, ${dt}ms)`);
}

main().catch(e => { console.error(e); process.exit(1); });
