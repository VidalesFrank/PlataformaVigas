/**
 * Diagnóstico: imprime cabeceras y primeras filas de "Element Forces - Beams"
 * para verificar que los índices de columna del parser son correctos.
 * Ejecutar: npx tsx diag_columns.mts
 */
import * as fs   from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const xlsxPath  = path.join(__dirname, '..', 'Input_Etabs.xlsx');

const wb   = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
const ws   = wb.Sheets['Element Forces - Beams'];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as unknown[][];

console.log('\n── Filas 0-3 (título / cabeceras / unidades):');
for (let i = 0; i < Math.min(4, rows.length); i++) {
  console.log(`   Fila ${i}:`, (rows[i] as unknown[]).map((v, ci) => `[${ci}]=${v}`).join('  '));
}

console.log('\n── Primeras 3 filas de datos (índice 3+):');
const dataRows = rows.slice(3).filter(r => (r as unknown[]).some(c => c !== null));
for (let i = 0; i < Math.min(3, dataRows.length); i++) {
  const row = dataRows[i] as unknown[];
  console.log(`\n   Fila dato ${i}:`);
  row.forEach((v, ci) => {
    if (v !== null) console.log(`     col[${ci}] = ${JSON.stringify(v)}`);
  });
}

// Validar índices que usa el parser
const firstData = dataRows[0] as unknown[];
console.log('\n── Valores leídos con los índices actuales del parser:');
console.log(`   row[2] uniqueName  = ${JSON.stringify(firstData[2])}`);
console.log(`   row[3] outputCase  = ${JSON.stringify(firstData[3])}`);
console.log(`   row[4] caseType    = ${JSON.stringify(firstData[4])}`);
console.log(`   row[5] stepType    = ${JSON.stringify(firstData[5])}`);
console.log(`   row[6] station     = ${JSON.stringify(firstData[6])}`);
console.log(`   row[8] V2          = ${JSON.stringify(firstData[8])}`);
console.log(`   row[10] T          = ${JSON.stringify(firstData[10])}`);
console.log(`   row[12] M3         = ${JSON.stringify(firstData[12])}`);
console.log('');
