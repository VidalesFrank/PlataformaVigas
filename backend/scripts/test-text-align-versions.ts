/**
 * Genera el mismo DXF convertido a DWG en varias versiones ODA para
 * comparar cuál (si alguna) renderiza bien la alineación en AutoCAD.
 *
 * Produce: text-align-v{VERSION}.dwg para cada versión listada.
 * Abrir cada DWG en AutoCAD y confirmar cuál muestra los textos A/B/C
 * centrados sobre su cruz roja SIN tocarlos.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const execFileAsync = promisify(execFile);
const ODA_EXE = process.env.ODA_FILE_CONVERTER_EXE
  ?? 'C:\\Program Files\\ODA\\ODAFileConverter 27.10.0\\ODAFileConverter.exe';

const VERSIONS = ['ACAD2000', 'ACAD2004', 'ACAD2007', 'ACAD2010', 'ACAD2013', 'ACAD2018'] as const;

async function convertWith(dxfContent: string, version: string): Promise<Buffer> {
  const inDir = await mkdtemp(join(tmpdir(), 'oda-in-'));
  const outDir = await mkdtemp(join(tmpdir(), 'oda-out-'));
  try {
    await writeFile(join(inDir, 'input.dxf'), dxfContent, 'ascii');
    await execFileAsync(ODA_EXE, [
      inDir, outDir, version, 'DWG', '0', '1', '*.DXF',
    ], { windowsHide: true, timeout: 30_000 });
    return await readFile(join(outDir, 'input.dwg'));
  } finally {
    await rm(inDir, { recursive: true, force: true }).catch(() => {});
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  const dxf = readFileSync('text-align-before.dxf', 'utf-8');
  for (const v of VERSIONS) {
    const t0 = Date.now();
    const dwg = await convertWith(dxf, v);
    const out = `text-align-${v}.dwg`;
    writeFileSync(out, dwg);
    console.log(`${v.padEnd(10)} → ${out} (${dwg.length} bytes, ${Date.now() - t0} ms)`);
  }
  console.log('');
  console.log('Abrir cada DWG en AutoCAD. La versión que muestre A/B/C');
  console.log('centrados sobre sus cruces rojas SIN tocarlos es la buena.');
}

main().catch(e => { console.error(e); process.exit(1); });
