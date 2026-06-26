import type { BeamGroup, EtabsModel, ProjectConfig, BeamDesignResult } from '../types/index.js';
import { computeEnvelope } from './envelope.js';
import { designShear } from './shear.js';
import { optimizeReinforcement } from './optimizer.js';
import { computeMpr } from './flexure.js';

// ─── Diseño optimizado de una viga — calibre único ────────────────────────────
export function designBeam(
  group: BeamGroup,
  model: EtabsModel,
  config: ProjectConfig
): BeamDesignResult {
  // 1. Envolvente
  const envelope = computeEnvelope(group, model, config.selectedCases);

  // 2. Refuerzo longitudinal optimizado (un solo calibre)
  // Pasar elementStations para que el optimizador use zonas por frame real
  const opt = optimizeReinforcement(group, envelope, config, model.elementStations);
  const { flexureZones, layout: longitudinalLayout } = opt;

  // 3. Cortante (con Mpr basado en el refuerzo optimizado)
  const { result: shear, Mpr_left, Mpr_right } = designShear(
    group, envelope, flexureZones, config
  );

  // 4. Estado global
  const allOk = flexureZones.every(z => z.ok_top && z.ok_bot)
             && shear.zones.every(z => z.ok);

  const warnings = [
    ...flexureZones.flatMap(z => z.warnings),
    ...shear.zones.flatMap(z => z.warnings),
  ];

  // Resumen ejecutivo
  const summary = [
    `Calibre único: #${opt.bar.number}`,
    `Corridas: ${opt.baseCount}#${opt.bar.number} (sup e inf)`,
    ...opt.zones.map(z =>
      `${z.label}: ${z.n_top}#${opt.bar.number}↑ / ${z.n_bot}#${opt.bar.number}↓`
    ),
    `Estribos: #${shear.zones[0].bar.number}@${shear.zones[0].spacing}cm conf / #${shear.zones[1].bar.number}@${shear.zones[1].spacing}cm central`,
  ].join(' | ');

  return {
    beamGroupId: group.id,
    beamGroup: group,
    config,
    envelopePoints: envelope,
    flexureZones,
    longitudinalLayout,
    shear,
    Mpr_left,
    Mpr_right,
    ok: allOk,
    summary,
  };
}

export function designBeams(
  groups: BeamGroup[],
  model: EtabsModel,
  config: ProjectConfig
): BeamDesignResult[] {
  return groups
    .filter(g => config.selectedBeamIds.includes(g.id))
    .map(g => designBeam(g, model, config));
}
