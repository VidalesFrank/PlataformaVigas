import { Router, Request, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { parseEtabsFile } from '../parsers/etabs.parser.js';
import { groupBeamElements } from '../design/beam-grouper.js';
import type { ParsedModelResponse, BeamGroupSummary, FrameElementSummary } from '../types/index.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

export let currentModel: ReturnType<typeof parseEtabsFile> | null = null;
export let currentGroups: ReturnType<typeof groupBeamElements> | null = null;
let currentBuffer: Buffer | null = null;

export function setCurrentModel(m: ReturnType<typeof parseEtabsFile>) { currentModel = m; }
export function setCurrentGroups(g: ReturnType<typeof groupBeamElements>) { currentGroups = g; }

const router = Router();

// ─── POST / — Subir y parsear archivo ETABS ───────────────────────────────────
router.post('/', upload.single('file'), (req: Request, res: Response): void => {
  if (!req.file) {
    res.status(400).json({ error: 'No se recibió ningún archivo' });
    return;
  }

  try {
    currentBuffer = req.file.buffer;
    const model  = parseEtabsFile(req.file.buffer);
    const allGroups = groupBeamElements(model);

    // Separar diagonales (rampas, faldones de cubierta) de las vigas planas.
    // Las diagonales siguen disponibles — vuelven en diagonalBeamGroups — pero
    // no entran al despiece por defecto porque confunden el conteo de vigas.
    const groups = allGroups.filter(g => g.direction !== 'diagonal');
    const diagonalGroups = allGroups.filter(g => g.direction === 'diagonal');

    setCurrentModel(model);
    setCurrentGroups(groups);

    const toSummary = (g: typeof allGroups[number]): BeamGroupSummary => ({
      id: g.id,
      name: g.name,
      axisLabel: g.axisLabel,
      story: g.story,
      direction: g.direction,
      totalLength: g.totalLength,
      elementCount: g.elements.length,
      sectionName: g.section.name,
      sectionDepth: g.section.depth,
      sectionWidth: g.section.width,
      fc: g.section.fc,
      startCoord: g.nodeCoords[0],
      endCoord: g.nodeCoords[g.nodeCoords.length - 1],
    });
    const beamGroups: BeamGroupSummary[] = groups.map(toSummary);
    const diagonalBeamGroups: BeamGroupSummary[] = diagonalGroups.map(toSummary);

    const frameElements: FrameElementSummary[] = model.beamElements.map(e => {
      const jI = model.joints.get(e.ptI);
      const jJ = model.joints.get(e.ptJ);
      const sec = model.sections.get(e.sectionName);
      const autoGroup = allGroups.find(g => g.elements.some(el => el.uniqueName === e.uniqueName));
      return {
        uniqueName: e.uniqueName, story: e.story, label: e.label,
        sectionName: e.sectionName, designType: sec?.designType ?? 'Beam',
        startCoord: jI ? { x: jI.x, y: jI.y } : { x: 0, y: 0 },
        endCoord:   jJ ? { x: jJ.x, y: jJ.y } : { x: 0, y: 0 },
        autoGroupId: autoGroup?.id ?? null,
      };
    });

    const response: ParsedModelResponse = {
      model: {
        stories: model.stories,
        totalBeamElements: model.beamElements.length,
        sections: [...model.sections.values()].map(s => ({
          name: s.name, depth: s.depth, width: s.width, fc: s.fc, designType: s.designType,
        })),
      },
      beamGroups,
      diagonalBeamGroups,
      gridLines: model.gridLines,
      loadCases: model.loadCases,
      frameElements,
    };

    res.json(response);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error al procesar el archivo: ${message}` });
  }
});

// ─── GET /debug — Diagnóstico de columnas de fuerzas ─────────────────────────
// Abre http://localhost:3001/api/upload/debug en el navegador después de subir
// el archivo para ver exactamente qué está leyendo el parser.
router.get('/debug', (_req: Request, res: Response): void => {
  if (!currentBuffer) {
    res.status(400).json({ error: 'Primero suba el archivo ETABS' });
    return;
  }

  try {
    const wb = XLSX.read(currentBuffer, { type: 'buffer' });
    const sheetName = 'Element Forces - Beams';
    const ws = wb.Sheets[sheetName];

    if (!ws) {
      res.status(404).json({
        error: `Hoja "${sheetName}" no encontrada`,
        hojasDisponibles: wb.SheetNames,
      });
      return;
    }

    const allRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null }) as unknown[][];

    // Las primeras 3 filas son: título, encabezados, unidades
    const titleRow   = (allRows[0] ?? []).map(String);
    const headerRow  = (allRows[1] ?? []).map(String);
    const unitsRow   = (allRows[2] ?? []).map(String);
    const dataRows   = allRows.slice(3).filter(r => (r as unknown[]).some(c => c !== null));

    // Primeros 5 registros: todas las columnas + lo que LEE EL PARSER ACTUAL
    const sample = dataRows.slice(0, 5).map((row, ri) => {
      const r = row as unknown[];
      // Tabla completa: cada columna con su índice, encabezado y valor
      const todasLasColumnas: Record<string, unknown> = {};
      r.forEach((val, ci) => {
        todasLasColumnas[`col${ci}_${headerRow[ci] ?? '?'}`] = val;
      });
      return {
        fila: ri,
        todasLasColumnas,
        // ── Lo que LEE el parser ACTUAL (etabs.parser.ts) ──────────────
        PARSER_ACTUAL: {
          uniqueName_col2:  r[2],
          outputCase_col3:  r[3],
          caseType_col4:    r[4],
          stepType_col5:    r[5],
          station_col6:     r[6],   // ← fijado a col6
          V2_col8:          r[8],   // ← fijado a col8
          T_col10:          r[10],  // ← fijado a col10
          M3_col12:         r[12],  // ← fijado a col12
        },
      };
    });

    // Cuántos registros cargó el parser para cada elemento
    const forcesLoaded = currentModel
      ? [...currentModel.forces.entries()].slice(0, 20).map(([id, recs]) => ({
          uniqueName: id,
          registros: recs.length,
          primerRegistro: recs[0] ?? null,
          ultimoRegistro: recs[recs.length - 1] ?? null,
        }))
      : [];

    res.json({
      hoja: sheetName,
      totalFilas: allRows.length,
      totalDatos: dataRows.length,
      fila0_titulo:      titleRow,
      fila1_encabezados: headerRow,
      fila2_unidades:    unitsRow,
      muestraDatos: sample,
      elementosConFuerzas: forcesLoaded.length,
      fuerzasCargadas: forcesLoaded,
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: message });
  }
});

export default router;
