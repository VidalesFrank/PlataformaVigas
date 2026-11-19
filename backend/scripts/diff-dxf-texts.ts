/**
 * Diff de TEXT entities entre dos DXF files.
 *
 * Uso: npx tsx scripts/diff-dxf-texts.ts <before.dxf> <after.dxf>
 *
 * Se usa junto con test-text-align.ts: `before` es el DXF generado por nuestro
 * emisor; `after` es el DXF reemitido por AutoCAD tras abrir+editar+guardar.
 * Los TEXT se matchean por su group code 1 (contenido textual), ya que los
 * handles cambian al re-emitir. Para cada par, se imprime el conjunto de códigos
 * DXF que difieren, con los valores side by side.
 *
 * Interpretación:
 *   - Si AutoCAD cambió code 10/20/30 → el "first alignment point" debería ser
 *     distinto al anchor cuando 72/73 ≠ 0.
 *   - Si quitó 71/41/51/210-230 → son defaults que no deberíamos emitir.
 *   - Si cambió el ORDEN de 72/11/73 → el parser necesita cierta secuencia.
 *   - Si agregó/quitó el segundo "100 AcDbText" → importa para delimitar 73.
 */

import { readFileSync } from 'node:fs';

interface DxfPair { code: number; value: string; }

interface TextEntity {
  codes: DxfPair[];                 // tal cual aparecen, en orden
  text: string;                     // group code 1
  type: 'TEXT' | 'ATTRIB' | 'MTEXT';
}

// Parsea un DXF en pares (code, value). DXF es siempre líneas de code + value,
// ambos como string. Convertimos solo el code a número.
function parsePairs(content: string): DxfPair[] {
  const lines = content.split(/\r?\n/);
  const out: DxfPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    out.push({ code, value: lines[i + 1] });
  }
  return out;
}

// Extrae TEXT/ATTRIB/MTEXT entities. Cada entity empieza en un code 0 y termina
// en el siguiente code 0.
function extractTexts(pairs: DxfPair[]): TextEntity[] {
  const out: TextEntity[] = [];
  let current: TextEntity | null = null;

  for (const p of pairs) {
    if (p.code === 0) {
      if (current) out.push(current);
      if (p.value === 'TEXT' || p.value === 'ATTRIB' || p.value === 'MTEXT') {
        current = { codes: [p], text: '', type: p.value };
      } else {
        current = null;
      }
    } else if (current) {
      current.codes.push(p);
      if (p.code === 1) current.text = p.value;
    }
  }
  if (current) out.push(current);
  return out;
}

// Para diffear, formateamos los codes como "code→value" por línea.
function formatCodes(codes: DxfPair[]): string[] {
  return codes.map(p => `${String(p.code).padStart(4, ' ')} → ${p.value}`);
}

function diffTexts(before: TextEntity, after: TextEntity): void {
  console.log(`\n═══ TEXT "${before.text}" (type ${before.type} → ${after.type}) ═══`);
  const b = formatCodes(before.codes);
  const a = formatCodes(after.codes);
  const maxLen = Math.max(b.length, a.length);
  const colW = Math.max(...b.map(s => s.length), 20) + 2;

  console.log(`${'BEFORE (nuestro)'.padEnd(colW)}  AFTER (AutoCAD canon)`);
  console.log(`${'─'.repeat(colW)}  ${'─'.repeat(30)}`);
  for (let i = 0; i < maxLen; i++) {
    const bi = b[i] ?? '';
    const ai = a[i] ?? '';
    const mark = bi === ai ? '  ' : '≠ ';
    console.log(`${bi.padEnd(colW)}${mark}${ai}`);
  }
}

function main() {
  const [, , beforePath, afterPath] = process.argv;
  if (!beforePath || !afterPath) {
    console.error('Uso: npx tsx scripts/diff-dxf-texts.ts <before.dxf> <after.dxf>');
    process.exit(1);
  }

  const beforePairs = parsePairs(readFileSync(beforePath, 'utf-8'));
  const afterPairs  = parsePairs(readFileSync(afterPath,  'utf-8'));

  const beforeTexts = extractTexts(beforePairs);
  const afterTexts  = extractTexts(afterPairs);

  console.log(`before: ${beforeTexts.length} textos — ${beforePath}`);
  console.log(`after:  ${afterTexts.length} textos — ${afterPath}`);

  const afterByContent = new Map(afterTexts.map(t => [t.text, t]));
  for (const bt of beforeTexts) {
    const at = afterByContent.get(bt.text);
    if (!at) {
      console.log(`\n⚠ No se encontró match en AFTER para "${bt.text}"`);
      continue;
    }
    diffTexts(bt, at);
  }
}

main();
