/**
 * Repro mínimo del bug de alineación de textos (2026-11-18).
 *
 * Síntoma: textos con hAlign/vAlign ≠ left/base aparecen left-baseline-aligned
 * en la posición del anchor en el PRIMER render de AutoCAD. Al abrir propiedades
 * del texto (o doble-click) AutoCAD recalcula y los centra. Guardar+reabrir
 * conserva la corrección → AutoCAD canoniza los datos del DXF al reescribir.
 *
 * ─── Procedimiento del test ──────────────────────────────────────────────────
 *
 * 1. Generar el DXF+DWG base:
 *      cd backend
 *      npx tsx scripts/test-text-align.ts text-align-before
 *    → produce text-align-before.dxf y text-align-before.dwg
 *
 * 2. Abrir text-align-before.dwg en AutoCAD.
 *    Confirmar visualmente que los textos NO quedan centrados sobre su cruz roja.
 *
 * 3. En AutoCAD: para CADA texto, abrir panel Propiedades (Ctrl+1), seleccionar
 *    el texto, cerrar propiedades. Los textos se recolocan sobre su cruz.
 *    Guardar como text-align-after.dwg (mismo DWG format, ACAD2018).
 *
 * 4. Convertir text-align-after.dwg → text-align-after.dxf con ODA File
 *    Converter (misma versión que usa el pipeline: ACAD2018 → ACAD2000).
 *
 * 5. Diff:
 *      npx tsx scripts/diff-dxf-texts.ts text-align-before.dxf text-align-after.dxf
 *
 *    El output muestra, por cada TEXT entity (matcheado por contenido), qué
 *    códigos DXF cambió AutoCAD al canonizar. Eso nos dice EXACTAMENTE qué
 *    está mal en el emisor.
 *
 * ─── Casos cubiertos ─────────────────────────────────────────────────────────
 *
 *   A) center-middle  → caso principal del bug (V-1 CUB, 2#4 L=6.82, óvalos)
 *   B) center-base    → texto de cotas sobre línea
 *   C) right-top      → esquina opuesta para forzar variación
 *   D) left-base      → control: debe salir bien en ambos (anchor estándar)
 *
 * Cada texto lleva una cruz roja de 0.1 m en su anchor point, para poder
 * confirmar visualmente la posición esperada.
 */

import { DxfDocument } from '../src/export/dxf-core/document.js';
import { convertDxfToDwg } from '../src/export/dwg-converter.js';
import { writeFileSync } from 'node:fs';

type Case = {
  pos: [number, number];
  text: string;
  hAlign: 'left' | 'center' | 'right';
  vAlign: 'base' | 'bottom' | 'middle' | 'top';
};

const CASES: Case[] = [
  { pos: [2, 2], text: 'A center-middle', hAlign: 'center', vAlign: 'middle' },
  { pos: [2, 4], text: 'B center-base',   hAlign: 'center', vAlign: 'base'   },
  { pos: [2, 6], text: 'C right-top',     hAlign: 'right',  vAlign: 'top'    },
  { pos: [2, 8], text: 'D left-base',     hAlign: 'left',   vAlign: 'base'   },
];

function drawAnchorCross(doc: DxfDocument, [x, y]: [number, number]) {
  const s = 0.1;
  doc.line([x - s, y], [x + s, y], { layer: 'ANCHOR' });
  doc.line([x, y - s], [x, y + s], { layer: 'ANCHOR' });
}

async function main() {
  const outBase = process.argv[2] ?? 'text-align-before';

  const doc = new DxfDocument({ unitsScale: 1, insUnits: 6 });
  doc.addLayer({ name: 'ANCHOR', color: 1 });   // rojo
  doc.addLayer({ name: 'TEXT',   color: 7 });   // blanco/negro
  doc.addLayer({ name: 'ATTRIB', color: 3 });   // verde

  for (const c of CASES) {
    drawAnchorCross(doc, c.pos);
    doc.text(c.pos, c.text, 0.3, {
      layer: 'TEXT',
      hAlign: c.hAlign,
      vAlign: c.vAlign,
    });
  }

  // ─── Casos ATTRIB: uno por alineación, usando el mismo pattern que los ejes ──
  // Bloque con un ATTDEF alineado; hacemos un INSERT por cada caso en x=6.
  for (const c of CASES) {
    const blockName = `ATTRIB_TEST_${c.hAlign}_${c.vAlign}`;
    const blk = doc.addBlock(blockName);
    blk.attDef('LABEL', '', 'X', [0, 0], 0.3, {
      layer: 'ATTRIB', hAlign: c.hAlign, vAlign: c.vAlign,
    });
    const pos: [number, number] = [6, c.pos[1]];
    drawAnchorCross(doc, pos);
    doc.insert(blockName, pos, { attributes: { LABEL: `attr-${c.hAlign[0]}${c.vAlign[0]}` } });
  }

  const dxf = doc.toDxf();
  writeFileSync(`${outBase}.dxf`, dxf);
  console.log(`DXF escrito: ${outBase}.dxf (${dxf.length} bytes)`);

  const t0 = Date.now();
  const dwg = await convertDxfToDwg(dxf);
  writeFileSync(`${outBase}.dwg`, dwg);
  console.log(`DWG escrito: ${outBase}.dwg (${dwg.length} bytes, ${Date.now() - t0} ms)`);

  console.log('');
  console.log('Siguiente paso: abrir el DWG en AutoCAD. Ver scripts/test-text-align.ts');
  console.log('para el procedimiento completo del test.');
}

main().catch(e => { console.error(e); process.exit(1); });
