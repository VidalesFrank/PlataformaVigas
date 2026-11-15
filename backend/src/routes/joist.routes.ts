import { Router, Request, Response } from 'express';
import { currentModel, currentGroups } from './upload.routes.js';
import { designJoists } from '../design/joist.designer.js';
import { generateJoistPliegoDXF } from '../export/dxf.generator.js';
import { convertDxfToDwg } from '../export/dwg-converter.js';
import type { JoistConfig, JoistDesignResult } from '../types/joist.types.js';

const router = Router();

// Resultados en memoria (misma estrategia que el módulo de vigas)
let lastJoistResults: JoistDesignResult[] = [];

// ─── POST /api/joist/design ──────────────────────────────────────────────────
router.post('/design', (req: Request, res: Response): void => {
  if (!currentModel || !currentGroups) {
    res.status(400).json({ error: 'Primero debe cargar un archivo ETABS.' });
    return;
  }
  try {
    const body = req.body as Partial<JoistConfig> & { selectedJoistIds?: string[] };

    const config: JoistConfig = {
      fy:                  body.fy                  ?? 420,
      fys:                 body.fys                 ?? 420,
      cover:               body.cover               ?? 20,    // mm — nervio: 20 mm típico
      typicalSupportWidth: body.typicalSupportWidth ?? 0.30,  // m
      selectedCases:       body.selectedCases       ?? [],
      selectedJoistIds:    body.selectedJoistIds    ?? currentGroups.map(g => g.id),
    };

    lastJoistResults = designJoists(currentGroups, currentModel, config);

    // Respuesta resumida (misma forma que el módulo de vigas)
    const response = lastJoistResults.map(r => ({
      joistGroupId:  r.joistGroupId,
      story:         r.joistGroup.story,
      direction:     r.joistGroup.direction,
      section:       `${(r.joistGroup.section.width * 100).toFixed(0)}x${(r.joistGroup.section.depth * 100).toFixed(0)}`,
      totalLength:   r.joistGroup.totalLength,
      bar:           r.bar.number,
      flexureZones:  r.flexureZones.map(z => ({
        label:       z.label,
        Mu_pos:      z.Mu_pos,
        Mu_neg:      z.Mu_neg,
        n_bot:       z.n_bot,
        n_top:       z.n_top,
        phi_Mn_bot:  z.phi_Mn_bot,
        phi_Mn_top:  z.phi_Mn_top,
        ok_bot:      z.ok_bot,
        ok_top:      z.ok_top,
        warnings:    z.warnings,
      })),
      bottomBars: r.bottomBars.map(b => ({
        count: b.count, barNumber: b.bar.number,
        from: b.from, to: b.to, label: b.label,
        splices: b.splices ?? [],
      })),
      topBars: r.topBars.map(b => ({
        count: b.count, barNumber: b.bar.number,
        from: b.from, to: b.to, label: b.label,
        hookLeft: b.hookLeft, hookRight: b.hookRight,
      })),
      hookZones: r.hookZones.map(h => ({
        from: h.from, to: h.to,
        Vu: h.Vu, phi_Vc: h.phi_Vc,
        barNumber: h.bar.number, spacing: h.spacing,
        phi_Vn: h.phi_Vn, ok: h.ok, label: h.label,
      })),
      ok:             r.ok,
      warnings:       r.warnings,
      envelopePoints: r.envelopePoints,
    }));

    res.json(response);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error diseñando nervios: ${message}` });
  }
});

// ─── GET /api/joist/design — resultados en caché ─────────────────────────────
router.get('/design', (_req: Request, res: Response): void => {
  if (lastJoistResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de nervios. Ejecute el diseño primero.' });
    return;
  }
  res.json(lastJoistResults.map(r => r.joistGroupId));
});

// ─── GET /api/joist/envelope/:joistId ────────────────────────────────────────
router.get('/envelope/:joistId', (req: Request, res: Response): void => {
  const found = lastJoistResults.find(r => r.joistGroupId === req.params.joistId);
  if (!found) {
    res.status(404).json({ error: 'Nervio no encontrado en los resultados.' });
    return;
  }
  res.json(found.envelopePoints);
});

// ─── POST /api/joist/export/dxf ──────────────────────────────────────────────
router.post('/export/dxf', async (req: Request, res: Response): Promise<void> => {
  if (lastJoistResults.length === 0) {
    res.status(400).json({ error: 'No hay resultados de nervios. Ejecute el diseño primero.' });
    return;
  }
  const { nameMap, axisLabelsX, axisLabelsY } = req.body as {
    nameMap?:     Record<string, string>;
    axisLabelsX?: Record<string, string>;
    axisLabelsY?: Record<string, string>;
  };
  try {
    const dxf = generateJoistPliegoDXF(lastJoistResults, nameMap, axisLabelsX, axisLabelsY);
    const dwg = await convertDxfToDwg(dxf);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="nervios_pliego.dwg"');
    res.send(dwg);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error desconocido';
    res.status(500).json({ error: `Error generando DWG nervios: ${message}` });
  }
});

export default router;
