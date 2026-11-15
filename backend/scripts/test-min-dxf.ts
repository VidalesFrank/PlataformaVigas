import { DxfDocument } from '../src/export/dxf-core/document.js';
import { writeFileSync } from 'fs';

const doc = new DxfDocument({ unitsScale: 1, insUnits: 6 });
doc.addLayer({ name: 'TEST', color: 1 });
doc.line([0, 0], [10, 0], { layer: 'TEST' });
doc.line([0, 0], [0, 10], { layer: 'TEST' });
doc.line([10, 0], [10, 10], { layer: 'TEST' });
doc.line([0, 10], [10, 10], { layer: 'TEST' });

const out = process.argv[2] ?? 'test-min.dxf';
writeFileSync(out, doc.toDxf());
console.log(`Escrito: ${out}`);
