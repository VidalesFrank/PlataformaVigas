import { Router, Request, Response } from 'express';
import { currentModel, currentGroups } from './upload.routes.js';
import { designBeam } from '../design/designer.js';
import { buildGroupFromCustom } from '../design/beam-grouper.js';
import { generateBeamDXF, generatePliegoDXF } from '../export/dxf.generator.js';
import { convertDxfToDwg } from '../export/dwg-converter.js';
import { generateMemoriaPDF } from '../export/memoria.generator.js';
import type { ProjectConfig, BeamDesignResult } from '../types/index.js';

const router = Router();

let lastDesignResults: BeamDesignResult[] = [];
let lastNameMap: Record<string, string> = {};

function applySection(
  group: import('../types/index.js').BeamGroup,
  overrides: Record<string, { bCm: number; hCm: number }>
): import('../types/index.js').BeamGroup {
  const ov = overrides[group.id];
  if (!ov) return group;
  return {
    ...group,
    section: { ...group.section, width: ov.bCm / 100, depth: ov.hCm / 100 },
  };
}

// ─── POST /api/design ─────────────────────────────────────────────────────────
router.post('/', (req: Request, res: Response): void => {
  if (!currentModel || !currentGroups) {
    res.status(400).json({ error: 'Primero debe cargar un archivo ETABS' });
    return;
  }

  const body = req.body as ProjectConfig & {
    customBeamGroups?: Array<{ id: string; name: string; story: string; frameIds: number[]; sectionName: string }>;
    beamNames?: Record<string, string>;
    sectionOverrides?: Record<string, { bCm: number; hCm: number }>;
    // Overrides por grupo: cada entrada se aplica a los grupos que la listen.
    // Pensado para diseñar nervios con combos de gravedad distintos a los de vigas.
    casesByGroupId?: Record<string, string[]>;
  };

  const config: ProjectConfig = {
    ductility:        body.ductility,
    fy:               body.fy,
    fys:              body.fys,
    cover:            body.cover,
    selectedCases:    body.selectedCases,
    selectedBeamIds:  body.selectedBeamIds,
  };
  const incomingCustom = body.customBeamGroups ?? [];
  const beamNames      = body.beamNames ?? {};
  const sectionOverrides = body.sectionOverrides ?? {};
  const casesByGroupId  = body.casesByGroupId ?? {};

  if (!config.selectedCases?.length) {
    res.status(400).json({ error: 'Seleccione al menos una combinación de carga' });
    return;
  }
  if (!config.selectedBeamIds?.length && incomingCustom.length === 0) {
    res.status(400).json({ error: 'Seleccione al menos una viga' });
    return;
  }

  try {
    // 1. Construir BeamGroups desde grupos personalizados
    const customGroups = incomingCustom
      .map(cg => buildGroupFromCustom(cg, currentModel!))
      .filter((g): g is NonNullable<typeof g> => g !== null);

    // 2. IDs de frames usados en grupos personalizados → excluir de auto-grupos
    const customFrameIds = new Set(incomingCustom.flatMap(cg => cg.frameIds));
    const filteredAutoGroups = currentGroups!.filter(
      ag => !ag.elements.some(e => customFrameIds.has(e.uniqueName))
    );

    // 3. Auto-grupos seleccionados por el usuario
    const selectedAutoGroups = filteredAutoGroups.filter(
      ag => config.selectedBeamIds.includes(ag.id)
    );

    // 4. Todos los grupos a diseñar = personalizados + auto-seleccionados
    const allGroupsToDesign = [...customGroups, ...selectedAutoGroups];

    if (allGroupsToDesign.length === 0) {
      res.status(400).json({ error: 'No hay vigas para diseñar con los parámetros dados' });
      return;
    }

    // 5. Mapa id → nombre para el response
    const nameMap: Record<string, string> = {
      ...beamNames,
      ...Object.fromEntries(incomingCustom.map(cg => [cg.id, cg.name])),
    };

    // 6. Diseñar — cada grupo puede llevar su propio set de combinaciones
    //    (p. ej. nervios con sólo gravedad; vigas con envolvente completa).
    const results: BeamDesignResult[] = allGroupsToDesign.map(g => {
      const cases = casesByGroupId[g.id] ?? config.selectedCases;
      const cfg: ProjectConfig = { ...config, selectedCases: cases };
      return designBeam(applySection(g, sectionOverrides), currentModel!, cfg);
    });
    lastDesignResults = results;
    lastNameMap = nameMap;

    // 7. Serializar
    const response = results.map(r => ({
      beamGroupId:  r.beamGroupId,
      name:         nameMap[r.beamGroupId] || undefined,
      ductility:    config.ductility,
      story:        r.beamGroup.story,
      section:      r.beamGroup.section.name,
      totalLength:  r.beamGroup.totalLength,
      direction:    r.beamGroup.direction,
      supports:     r.beamGroup.supports.map(s => ({
        position: s.position, width: s.width, label: s.label,
        isCantilever: s.isCantilever ?? false,
      })),
      cantileverLeft:  r.beamGroup.cantileverLeft,
      cantileverRight: r.beamGroup.cantileverRight,
      flexureZones: r.flexureZones.map(z => ({
        label: z.label, Mu_pos: z.Mu_pos, Mu_neg: z.Mu_neg,
        As_req_top: z.As_req_top / 100, As_req_bot: z.As_req_bot / 100, As_min: z.As_min / 100,
        top: { count: z.top.count, barNumber: z.top.bar.number, area_cm2: z.top.totalArea / 100 },
        bot: { count: z.bot.count, barNumber: z.bot.bar.number, area_cm2: z.bot.totalArea / 100 },
        phi_Mn_top: z.phi_Mn_top, phi_Mn_bot: z.phi_Mn_bot,
        rho_top: z.rho_top, rho_bot: z.rho_bot,
        ok_top: z.ok_top, ok_bot: z.ok_bot, warnings: z.warnings,
      })),
      shear: {
        confinedLength: r.shear.confinedLength,
        zones: r.shear.zones.map(z => ({
          label: z.label, from: z.from, to: z.to,
          Vu: z.Vu, Ve: z.Ve, Vc: z.Vc,
          barNumber: z.bar.number, legs: z.legs,
          spacing_cm: z.spacing, spacingMax_cm: z.spacingMax,
          phi_Vn: z.phi_Vn, ok: z.ok, warnings: z.warnings,
        })),
      },
      longitudinalLayout: {
        topBars: r.longitudinalLayout.topBars.map(b => ({
          count: b.count, barNumber: b.bar.number, from: b.from, to: b.to, label: b.label,
          isBase: b.isBase, hookLeft: b.hookLeft, hookRight: b.hookRight,
          layers: b.layers, splices: b.splices, lapLength: b.lapLength, pieces: b.pieces,
        })),
        bottomBars: r.longitudinalLayout.bottomBars.map(b => ({
          count: b.count, barNumber: b.bar.number, from: b.from, to: b.to, label: b.label,
          isBase: b.isBase, hookLeft: b.hookLeft, hookRight: b.hookRight,
          layers: b.layers, splices: b.splices, lapLength: b.lapLength, pieces: b.pieces,
        })),
      },
      Mpr_left: r.Mpr_left, Mpr_right: r.Mpr_right,
      ok: r.ok, summary: r.summary, envelopePoints: r.envelopePoints,
    }));

    res.json(response);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    console.error('Error en diseño:', err);
    res.status(500).json({ error: `Error en el diseño: ${message}` });
  }
});

// ─── GET /api/design/export/pdf ───────────────────────────────────────────────
router.get('/export/pdf', (_req: Request, res: Response): void => {
  if (lastDesignResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de diseño. Ejecute el diseño primero.' });
    return;
  }
  generateMemoriaPDF(lastDesignResults)
    .then(pdf => {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="memoria_calculo_vigas.pdf"');
      res.send(pdf);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : 'Error desconocido';
      res.status(500).json({ error: `Error generando PDF: ${message}` });
    });
});

// ─── POST /api/design/export/dxf/pliego (layout filas de 40 m, piso a piso) ──
router.post('/export/dxf/pliego', async (req: Request, res: Response): Promise<void> => {
  if (lastDesignResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de diseño. Ejecute el diseño primero.' });
    return;
  }
  try {
    const { axisLabelsX = {}, axisLabelsY = {}, beamNames: receivedNames = {} } = (req.body ?? {}) as {
      axisLabelsX?: Record<string, string>;
      axisLabelsY?: Record<string, string>;
      beamNames?: Record<string, string>;
    };
    const mergedNames = { ...lastNameMap, ...receivedNames };
    const dxf = generatePliegoDXF(lastDesignResults, { x: axisLabelsX, y: axisLabelsY }, mergedNames);
    const dwg = await convertDxfToDwg(dxf);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="despiece_pliego.dwg"');
    res.send(dwg);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error generando DWG pliego: ${message}` });
  }
});

// ─── POST /api/design/export/dxf (con etiquetas de ejes) ─────────────────────
router.post('/export/dxf', async (req: Request, res: Response): Promise<void> => {
  if (lastDesignResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de diseño. Ejecute el diseño primero.' });
    return;
  }
  try {
    const { axisLabelsX = {}, axisLabelsY = {}, beamNames: receivedNames = {} } = (req.body ?? {}) as {
      axisLabelsX?: Record<string, string>;
      axisLabelsY?: Record<string, string>;
      beamNames?: Record<string, string>;
    };
    const mergedNames = { ...lastNameMap, ...receivedNames };
    const dxf = generateBeamDXF(lastDesignResults, { x: axisLabelsX, y: axisLabelsY }, mergedNames);
    const dwg = await convertDxfToDwg(dxf);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="despiece_vigas.dwg"');
    res.send(dwg);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error generando DWG: ${message}` });
  }
});

// ─── GET /api/design/export/dxf (sin etiquetas — compatibilidad) ──────────────
router.get('/export/dxf', async (_req: Request, res: Response): Promise<void> => {
  if (lastDesignResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de diseño.' });
    return;
  }
  try {
    const dxf = generateBeamDXF(lastDesignResults, undefined, lastNameMap);
    const dwg = await convertDxfToDwg(dxf);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="despiece_vigas.dwg"');
    res.send(dwg);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error generando DWG: ${message}` });
  }
});

// ─── GET /api/design/envelope/:beamId ────────────────────────────────────────
router.get('/envelope/:beamId', (req: Request, res: Response): void => {
  if (!currentModel || !currentGroups) {
    res.status(400).json({ error: 'Primero debe cargar un archivo ETABS' });
    return;
  }
  const found = lastDesignResults.find(r => r.beamGroupId === req.params.beamId);
  if (!found) {
    res.status(404).json({ error: 'Viga no encontrada en los resultados' });
    return;
  }
  res.json(found.envelopePoints);
});

export default router;
