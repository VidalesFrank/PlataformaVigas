import * as XLSX from 'xlsx';
import type {
  EtabsModel, Joint, BeamSection, BeamElement, BeamForceRecord, ElementStationInfo,
  GridLines, GridLine,
} from '../types/index.js';

// ─── Leer hoja → array de arrays ─────────────────────────────────────────────
function readSheet(wb: XLSX.WorkBook, name: string): unknown[][] {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Hoja "${name}" no encontrada en el archivo Excel`);
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as unknown[][];
}

// Las primeras 3 filas de cada hoja ETABS son: título, encabezados, unidades
function dataRows(rows: unknown[][]): unknown[][] {
  return rows.slice(3).filter(r => (r as unknown[]).some(c => c !== null));
}

function str(v: unknown): string { return v == null ? '' : String(v).trim(); }
function num(v: unknown): number { return v == null ? 0 : Number(v); }

// ─── Parser principal ─────────────────────────────────────────────────────────
export function parseEtabsFile(buffer: Buffer): EtabsModel {
  const wb = XLSX.read(buffer, { type: 'buffer' });

  // 1. Joints (nodos)
  const joints = parseJoints(wb);

  // 2. Secciones de concreto rectangular
  const sections = parseSections(wb);

  // 3. Elementos de viga
  const beamElements = parseBeamElements(wb, sections);

  // 4. Casos de carga únicos (excluyendo Modal)
  const forces = parseForces(wb, beamElements);
  const loadCases = getLoadCases(forces);

  // 5. Estaciones de cara de apoyo por elemento
  const elementStations = computeElementStations(forces, beamElements);

  // 6. Pisos únicos
  const stories = [...new Set(beamElements.map(e => e.story))].sort();

  // 7. Ejes con nombre (opcional — si la hoja no está, devuelve listas vacías)
  const gridLines = parseGridLines(wb);

  return { stories, joints, sections, beamElements, loadCases, forces, elementStations, gridLines };
}

// ─── Grid Lines con nombres de ETABS ─────────────────────────────────────────
// Lee la hoja "Grid Definitions - Grid Lines". Cada fila tiene columnas:
//   Name (sistema de grilla, p.ej. "G1"), Grid Line Type ("X (Cartesian)" o
//   "Y (Cartesian)"), ID (nombre del eje — "A", "3"), Ordinate (coord m).
// Las líneas tipo "X" tienen x=ordinate constante (son verticales en planta);
// las "Y" tienen y=ordinate constante (horizontales).
function parseGridLines(wb: XLSX.WorkBook): GridLines {
  const sheetName = 'Grid Definitions - Grid Lines';
  if (!wb.Sheets[sheetName]) return { x: [], y: [] };
  const rows = dataRows(readSheet(wb, sheetName));
  const x: GridLine[] = [];
  const y: GridLine[] = [];
  for (const r of rows) {
    const row = r as unknown[];
    const type = str(row[1]);
    const id = str(row[2]);
    const ordinate = row[3] == null ? NaN : Number(row[3]);
    if (!id || !isFinite(ordinate)) continue;
    if (type.startsWith('X')) x.push({ id, ordinate });
    else if (type.startsWith('Y')) y.push({ id, ordinate });
  }
  x.sort((a, b) => a.ordinate - b.ordinate);
  y.sort((a, b) => a.ordinate - b.ordinate);
  return { x, y };
}

function parseJoints(wb: XLSX.WorkBook): Map<number, Joint> {
  const rows = dataRows(readSheet(wb, 'Point Object Connectivity'));
  const map = new Map<number, Joint>();
  for (const r of rows) {
    const row = r as unknown[];
    const uniqueName = num(row[0]);
    if (!uniqueName) continue;
    map.set(uniqueName, {
      uniqueName,
      story: str(row[2]),
      x: num(row[5]),
      y: num(row[6]),
      z: num(row[7]),
    });
  }
  return map;
}

function parseSections(wb: XLSX.WorkBook): Map<string, BeamSection> {
  const concRows = dataRows(readSheet(wb, 'Frame Sec Def - Conc Rect'));
  const matRows  = dataRows(readSheet(wb, 'Mat Prop - Concrete Data'));

  // Mapa material → f'c (kN/m² a MPa: dividir entre 1000)
  const fcMap = new Map<string, number>();
  for (const r of matRows) {
    const row = r as unknown[];
    const mat = str(row[0]);
    if (mat) fcMap.set(mat, Math.round(num(row[1]) / 1000)); // kN/m² → MPa (redondear)
  }

  const map = new Map<string, BeamSection>();
  for (const r of concRows) {
    const row = r as unknown[];
    const name = str(row[0]);
    if (!name) continue;
    const mat = str(row[1]);
    const designTypeRaw = str(row[8]);
    const designType: BeamSection['designType'] =
      designTypeRaw === 'Beam' ? 'Beam' :
      designTypeRaw === 'Column' ? 'Column' : 'Brace';

    map.set(name, {
      name,
      material: mat,
      depth: num(row[3]),  // metros
      width: num(row[4]),  // metros
      fc: fcMap.get(mat) ?? 21,
      designType,
    });
  }
  return map;
}

function parseBeamElements(
  wb: XLSX.WorkBook,
  sections: Map<string, BeamSection>
): BeamElement[] {
  const beamRows   = dataRows(readSheet(wb, 'Beam Object Connectivity'));
  const assignRows = dataRows(readSheet(wb, 'Frame Assigns - Sect Prop'));

  // Mapa uniqueName → sección
  const sectionMap = new Map<number, string>();
  for (const r of assignRows) {
    const row = r as unknown[];
    const uniqueName = num(row[2]);
    const sectionName = str(row[5]);
    if (uniqueName && sectionName) sectionMap.set(uniqueName, sectionName);
  }

  const elements: BeamElement[] = [];
  for (const r of beamRows) {
    const row = r as unknown[];
    const uniqueName = num(row[0]);
    if (!uniqueName) continue;

    const sectionName = sectionMap.get(uniqueName) ?? '';
    const section = sections.get(sectionName);
    if (!section) continue;

    // Solo incluir vigas (Design Type = Beam), excluir columnas
    if (section.designType !== 'Beam') continue;

    elements.push({
      uniqueName,
      story: str(row[1]),
      label: str(row[2]),  // B9, B10…
      ptI: num(row[3]),
      ptJ: num(row[4]),
      length: num(row[5]),
      sectionName,
    });
  }
  return elements;
}

function parseForces(
  wb: XLSX.WorkBook,
  beamElements: BeamElement[]
): Map<number, BeamForceRecord[]> {
  const validNames = new Set(beamElements.map(e => e.uniqueName));
  const rows = dataRows(readSheet(wb, 'Element Forces - Beams'));
  const map = new Map<number, BeamForceRecord[]>();

  for (const r of rows) {
    const row = r as unknown[];
    // Buscar por nombre único del elemento (columna 2, índice 14 = Element o columna 2 = Unique Name)
    const uniqueName = num(row[2]);
    if (!validNames.has(uniqueName)) continue;

    const caseType = str(row[4]);
    // Excluir resultados modales, solo combos y casos estáticos
    if (caseType === 'LinModRitz' || caseType === 'LinRespSpec') continue;

    const record: BeamForceRecord = {
      uniqueName,
      outputCase: str(row[3]),
      caseType,
      stepType:   str(row[5]),
      stepNumber: num(row[5]),  // mismo campo — stepNum no tiene col propia
      station:    num(row[6]),  // metros  col6
      M3: num(row[12]),         // kN-m    col12
      V2: num(row[8]),          // kN      col8
      T:  num(row[10]),         // kN-m    col10
    };

    if (!map.has(uniqueName)) map.set(uniqueName, []);
    map.get(uniqueName)!.push(record);
  }
  return map;
}

// ─── Extraer caras de apoyo por elemento ─────────────────────────────────────
// La primera estación de cada elemento = cara del apoyo izquierdo
// La última estación                   = cara del apoyo derecho
function computeElementStations(
  forces: Map<number, BeamForceRecord[]>,
  elements: BeamElement[]
): Map<number, ElementStationInfo> {
  const map = new Map<number, ElementStationInfo>();
  for (const elem of elements) {
    const records = forces.get(elem.uniqueName) ?? [];
    if (records.length === 0) {
      // Sin fuerzas → usar los extremos del elemento completo
      map.set(elem.uniqueName, { first: 0, last: elem.length });
      continue;
    }
    const stations = records.map(r => r.station);
    const first = Math.min(...stations);
    const last  = Math.max(...stations);
    map.set(elem.uniqueName, { first, last });
  }
  return map;
}

function getLoadCases(forces: Map<number, BeamForceRecord[]>): string[] {
  const cases = new Set<string>();
  for (const records of forces.values()) {
    for (const r of records) {
      // Incluir solo combinaciones de diseño (contienen _d) y envolventes
      if (r.outputCase.includes('_d') || r.outputCase.startsWith('(')) {
        cases.add(r.outputCase);
      } else if (!['Modal', 'LinModRitz'].includes(r.caseType)) {
        cases.add(r.outputCase);
      }
    }
  }
  return [...cases].sort();
}
