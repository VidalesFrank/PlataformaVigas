/**
 * Conversión DXF → DWG usando ODA File Converter.
 *
 * El motor DXF propio genera archivos R2000 válidos (AutoCAD los abre sin
 * errores), pero el serializador del clipboard de AutoCAD requiere una
 * estructura mucho más completa (18+ CLASSES, dictionaries ACAD_MATERIAL,
 * ACAD_VISUALSTYLE, SCALE, TABLESTYLE, etc). Reconstruir todo eso byte a byte
 * es inviable. En vez de eso usamos ODA File Converter — herramienta libre
 * de Open Design Alliance — que al convertir a DWG re-serializa el documento
 * con la estructura completa que AutoCAD espera.
 *
 * Resultado: Ctrl+C funciona perfectamente en el DWG resultante.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);

// Ruta del ejecutable. Configurable via env var para despliegues.
const ODA_EXE = process.env.ODA_FILE_CONVERTER_EXE
  ?? 'C:\\Program Files\\ODA\\ODAFileConverter 27.10.0\\ODAFileConverter.exe';

// Versión de salida. ACAD2018 es la última que ODA Converter soporta con máxima
// compatibilidad en AutoCAD moderno. El clipboard de AutoCAD 2020+ serializa
// DWG R2018 nativamente.
const OUT_VERSION = 'ACAD2018';

export async function convertDxfToDwg(dxfContent: string): Promise<Buffer> {
  const inDir = await mkdtemp(join(tmpdir(), 'oda-in-'));
  const outDir = await mkdtemp(join(tmpdir(), 'oda-out-'));
  const inFile = 'input.dxf';
  const outFile = 'input.dwg';  // ODA mantiene el nombre, solo cambia la extensión

  try {
    await writeFile(join(inDir, inFile), dxfContent, 'ascii');

    // ODAFileConverter.exe <inDir> <outDir> <outVer> <outFmt> <recursive> <audit> [filter]
    // recursive=0, audit=1 (ODA repara handles y triangulaciones al convertir)
    await execFileAsync(ODA_EXE, [
      inDir,
      outDir,
      OUT_VERSION,
      'DWG',
      '0',
      '1',
      '*.DXF',
    ], { windowsHide: true, timeout: 30_000 });

    const outPath = join(outDir, outFile);
    const dwg = await readFile(outPath).catch(async (err) => {
      const files = await readdir(outDir).catch(() => []);
      throw new Error(
        `ODA no produjo ${outFile}. Contenido de ${outDir}: [${files.join(', ')}]. Error: ${err.message}`,
      );
    });
    return dwg;
  } finally {
    await rm(inDir, { recursive: true, force: true }).catch(() => {});
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Conversión inversa — útil para debugging: ver cómo ODA serializó el DWG.
// Target DXF version ACAD2000 para matchear el formato que emite nuestro motor.
export async function convertDwgToDxf(dwgContent: Buffer): Promise<string> {
  const inDir = await mkdtemp(join(tmpdir(), 'oda-in-'));
  const outDir = await mkdtemp(join(tmpdir(), 'oda-out-'));
  const inFile = 'input.dwg';
  const outFile = 'input.dxf';

  try {
    await writeFile(join(inDir, inFile), dwgContent);

    await execFileAsync(ODA_EXE, [
      inDir,
      outDir,
      'ACAD2000',
      'DXF',
      '0',
      '1',
      '*.DWG',
    ], { windowsHide: true, timeout: 30_000 });

    const outPath = join(outDir, outFile);
    const dxf = await readFile(outPath, 'utf-8').catch(async (err) => {
      const files = await readdir(outDir).catch(() => []);
      throw new Error(
        `ODA no produjo ${outFile}. Contenido de ${outDir}: [${files.join(', ')}]. Error: ${err.message}`,
      );
    });
    return dxf;
  } finally {
    await rm(inDir, { recursive: true, force: true }).catch(() => {});
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
}
