/**
 * Optimizador de refuerzo longitudinal
 * Criterio: calibre ÚNICO por viga, cuantía mínima como corrida base,
 * bastones adicionales solo donde el momento lo exige.
 * Resultado: diseño limpio, constructible y conforme NSR-10.
 */

import type {
  BeamGroup, EnvelopePoint, ProjectConfig,
  FlexureZoneResult, LongitudinalLayout, BarRun
} from '../types/index.js';
import type { RebarBar } from './rebar.js';
import { REBAR, hookLengths } from './rebar.js';
import { getZoneExtremes } from './envelope.js';
import { computeBeta1, computeDevLength } from './flexure.js';
import { computeSplicePlan } from './commercial-splices.js';

const phi = 0.90;

// ─── Estructura del diseño optimizado ────────────────────────────────────────
export interface OptimizedDesign {
  bar:          RebarBar;    // calibre único de todas las barras
  baseCount:    number;      // barras corridas en cada cara (mín 2)
  zones: {
    label:        string;
    stationStart: number;
    stationEnd:   number;
    Mu_pos:       number;    // kN-m
    Mu_neg:       number;    // kN-m
    n_bot:        number;    // barras inferiores totales en esta zona
    n_top:        number;    // barras superiores totales
    phi_Mn_bot:   number;    // kN-m capacidad real
    phi_Mn_top:   number;
    ok_bot:       boolean;
    ok_top:       boolean;
    warnings:     string[];
  }[];
  flexureZones: FlexureZoneResult[];    // compatibilidad con el resto del sistema
  layout:       LongitudinalLayout;
  As_min:       number;     // mm²
  As_max:       number;     // mm²
}

// ─── Función principal ────────────────────────────────────────────────────────
export function optimizeReinforcement(
  group: BeamGroup,
  envelope: EnvelopePoint[],
  config: ProjectConfig,
  elementStations?: Map<number, import('../types/index.js').ElementStationInfo>
): OptimizedDesign {
  const { cover, fy } = config;
  const { depth, width, fc } = group.section;
  const L  = group.totalLength;
  const b  = width  * 1000;   // mm
  const h  = depth  * 1000;   // mm
  const d  = h - cover;       // d = h - recubrimiento al centroide (metodología del ingeniero)

  const As_min = Math.max(
    (0.25 * Math.sqrt(fc) / fy) * b * d,
    (1.4 / fy) * b * d
  );
  const As_max = rhoMax(fc, fy) * b * d;

  // ─── Zonas por FRAME real ─────────────────────────────────────────────────
  // Para cada frame (vano) se extraen 3 zonas:
  //   • Cara izquierda: desde el inicio del frame hasta la primera estación reportada
  //                     (corresponde a la cara del apoyo izquierdo de ese vano)
  //   • Vano libre:     desde la primera hasta la última estación reportada
  //                     (zona entre caras de columna — momento de campo)
  //   • Cara derecha:   desde la última estación hasta el fin del frame
  //                     (corresponde a la cara del apoyo derecho de ese vano)
  // Las caras adyacentes entre frames consecutivos se fusionan como apoyo interior.
  const zoneExtremes = buildElementZones(group, envelope, elementStations);

  // ─── As requerido por zona (mm²) ─────────────────────────────────────────
  const asRequired = zoneExtremes.map(z => ({
    bot: Math.max(As_min, computeAs(Math.abs(z.maxM3), b, d, fc, fy)),
    top: Math.max(As_min, computeAs(Math.abs(z.minM3), b, d, fc, fy)),
  }));

  // ─── Selección del calibre único ─────────────────────────────────────────
  // Busca el calibre MÁS PEQUEÑO tal que con 2 capas completas (nL1×2 barras)
  // la sección SÍ PUEDA atender el momento máximo demandado.
  // Si ningún calibre logra esto → el ingeniero debe aumentar la sección.
  const asMaxRequired = Math.max(...asRequired.flatMap(r => [r.bot, r.top]));
  const MuMax         = Math.max(...zoneExtremes.flatMap(z => [Math.abs(z.maxM3), Math.abs(z.minM3)]));
  const minBar        = minBarByHeight(depth);
  const ds  = 9.53;  // diámetro estribo #3 (mm) — solo para nMaxPerLayer
  const bar = selectSingleBarForCompliance(asMaxRequired, MuMax, b, h, cover, ds, fy, fc, minBar);

  // ─── REGLA DEL TERCIO: corridas = 1/3 del As máximo requerido ────────────
  // Corridas = ceil(n_total_max / 3), mínimo 2 barras
  // Bastones = n_total_zona - corridas (por zona)
  const nMaxGeomGlobal = nMaxPerLayer(bar, b, cover, 9.53) * 2;
  const n_total_all = asRequired.flatMap(r => [
    Math.min(nMaxGeomGlobal, Math.max(2, Math.ceil(r.bot / bar.area))),
    Math.min(nMaxGeomGlobal, Math.max(2, Math.ceil(r.top / bar.area))),
  ]);
  const n_total_max = Math.max(...n_total_all);
  const baseCount   = Math.max(2, Math.ceil(n_total_max / 3));
  const asBase      = baseCount * bar.area;

  const beta1 = computeBeta1(fc);

  // ─── Diseñar cada zona con el calibre seleccionado ────────────────────────
  const zones = zoneExtremes.map((z, i) => {
    const req = asRequired[i];

    // Barras requeridas en cada cara — límite geométrico (2 capas, igual que el despiece)
    const n_bot = Math.max(baseCount, Math.ceil(req.bot / bar.area));
    const n_top = Math.max(baseCount, Math.ceil(req.top / bar.area));
    const nBot = Math.min(n_bot, nMaxGeomGlobal);
    const nTop = Math.min(n_top, nMaxGeomGlobal);

    const phi_Mn_bot = phiMn(nBot * bar.area, b, d, fc, fy, beta1) / 1e6;
    const phi_Mn_top = phiMn(nTop * bar.area, b, d, fc, fy, beta1) / 1e6;

    // Valor admisible NSR-10: φMn/Mu ≥ 1.0 → cumple
    const ADMISIBLE = 1.0;
    const Mu_pos_abs = Math.abs(z.maxM3);
    const Mu_neg_abs = Math.abs(z.minM3);
    const ratio_bot  = Mu_pos_abs > 0 ? phi_Mn_bot / Mu_pos_abs : 1;
    const ratio_top  = Mu_neg_abs > 0 ? phi_Mn_top / Mu_neg_abs : 1;

    // Advertencia si la sección geométrica no alcanza (sección insuficiente)
    const warns: string[] = [];
    if (ratio_bot < ADMISIBLE && Mu_pos_abs > 1)
      warns.push(`${z.label} inf: φMn/Mu = ${ratio_bot.toFixed(2)} < ${ADMISIBLE} (φMn=${phi_Mn_bot.toFixed(1)} kN·m, Mu+=${Mu_pos_abs.toFixed(1)} kN·m)`);
    if (ratio_top < ADMISIBLE && Mu_neg_abs > 1)
      warns.push(`${z.label} sup: φMn/Mu = ${ratio_top.toFixed(2)} < ${ADMISIBLE} (φMn=${phi_Mn_top.toFixed(1)} kN·m, Mu-=${Mu_neg_abs.toFixed(1)} kN·m)`);

    return {
      label:        z.label,
      stationStart: z.from,
      stationEnd:   z.to,
      Mu_pos:       z.maxM3,
      Mu_neg:       z.minM3,
      n_bot:        nBot,
      n_top:        nTop,
      phi_Mn_bot,
      phi_Mn_top,
      ok_bot: ratio_bot >= ADMISIBLE || Mu_pos_abs <= 1,
      ok_top: ratio_top >= ADMISIBLE || Mu_neg_abs <= 1,
      warnings: warns,
    };
  });

  // ─── Restricción NSR-10 continuidad (C.21.5.2.2) ─────────────────────────
  // As_bot_apoyo ≥ As_top_apoyo / 4 en apoyos EXTERIORES
  const exteriorSupports = [zones[0], zones[zones.length - 1]];
  for (const z of exteriorSupports) {
    const nMinBotFromTop = Math.max(baseCount, Math.ceil(z.n_top / 4));
    if (z.n_bot < nMinBotFromTop) {
      z.n_bot = nMinBotFromTop;
      z.phi_Mn_bot = phiMn(z.n_bot * bar.area, b, d, fc, fy, beta1) / 1e6;
    }
  }

  // ─── Construir FlexureZoneResult compatibles ─────────────────────────────
  const flexureZones: FlexureZoneResult[] = zones.map(z => ({
    label:        z.label,
    stationStart: z.stationStart,
    stationEnd:   z.stationEnd,
    Mu_pos:  z.Mu_pos,
    Mu_neg:  z.Mu_neg,
    d_top:   d,
    d_bot:   d,
    As_req_top: Math.abs(z.Mu_neg) > 0 ? computeAs(Math.abs(z.Mu_neg), b, d, fc, fy) : As_min,
    As_req_bot: z.Mu_pos > 0           ? computeAs(z.Mu_pos, b, d, fc, fy)             : As_min,
    As_min,
    As_max,
    top: { count: z.n_top, bar, totalArea: z.n_top * bar.area, layerWidth: 0 },
    bot: { count: z.n_bot, bar, totalArea: z.n_bot * bar.area, layerWidth: 0 },
    phi_Mn_top: z.phi_Mn_top,
    phi_Mn_bot: z.phi_Mn_bot,
    rho_top: (z.n_top * bar.area) / (b * d),
    rho_bot: (z.n_bot * bar.area) / (b * d),
    ok_top:  z.ok_top,
    ok_bot:  z.ok_bot,
    warnings: z.warnings,
  }));

  // ─── Layout de barras (usa la envolvente real para posicionar bastones) ───
  const layout = buildLayout(zones, flexureZones, group, bar, baseCount, fy, fc, envelope, config.cover);

  return { bar, baseCount, zones, flexureZones, layout, As_min, As_max };
}

// ─── Calibre mínimo por peralte (práctica profesional colombiana) ─────────────
function minBarByHeight(depth: number): RebarBar {
  const minNum = depth <= 0.35 ? 4   // h ≤ 35 cm → 2#4
               : depth <= 0.45 ? 5   // h ≤ 45 cm → 2#5
               : depth <= 0.55 ? 6   // h ≤ 55 cm → 2#6
               : 7;                  // h > 55 cm → 2#7
  return REBAR.find(b => b.number >= minNum) ?? REBAR[3];
}

// ─── Máximo de barras en una capa ────────────────────────────────────────────
function nMaxPerLayer(bar: RebarBar, b: number, cover: number, stirrupDiam: number): number {
  const bAvail = b - 2 * (cover + stirrupDiam);
  const sMin   = Math.max(25, bar.diameter);
  return Math.max(2, Math.floor((bAvail + sMin) / (bar.diameter + sMin)));
}

// ─── Distribución en capas ────────────────────────────────────────────────────
// Capa 1: barras amarradas al estribo exterior
// Capa 2: barras adicionales con 25mm de separación entre capas
function assignLayers(nTotal: number, nMaxL1: number): { L1: number; L2: number } {
  const L1 = Math.min(nTotal, nMaxL1);
  const L2 = Math.max(0, nTotal - L1);
  return { L1, L2 };
}

// ─── Profundidad efectiva ponderada con 2 capas ───────────────────────────────
// Metodología del ingeniero: d = h - cover (recubrimiento al centroide)
// Para capa 1: d1 = h - cover
// Para capa 2: d2 = d1 - db - 25mm (separación entre capas)
function weightedDepth(
  layers: { L1: number; L2: number },
  bar: RebarBar, h: number, cover: number, _stirrupDiam: number,
): number {
  const d1 = h - cover;           // metodología: d = h - recubrimiento al centroide
  if (layers.L2 === 0) return d1;
  const d2 = d1 - bar.diameter - 25; // capa 2: más alejada de la cara
  const n  = layers.L1 + layers.L2;
  return (layers.L1 * d1 + layers.L2 * d2) / n;
}

// ─── Selección de calibre garantizando cumplimiento con 2 capas ──────────────
// Selecciona el calibre MÁS PEQUEÑO tal que:
//   (a) El número de barras requerido cabe en 2 capas, Y
//   (b) El φMn con 2 capas completas (nL1×2 barras) ≥ MuMax
// Si ningún calibre cumple (b), se reporta sección insuficiente pero se usa
// el que maximiza la capacidad dentro de las restricciones geométricas.
function selectSingleBarForCompliance(
  asMax:   number,
  MuMax:   number,  // kN·m — momento máximo de la envolvente
  b:       number,
  h:       number,
  cover:   number,
  stirrup: number,
  fy:      number,
  fc:      number,
  minBar:  RebarBar
): RebarBar {
  const beta1 = computeBeta1(fc);
  let bestBar: RebarBar | null = null;
  let bestCapacity = 0;

  for (const bar of REBAR) {
    if (bar.number < minBar.number) continue;
    const nL1     = nMaxPerLayer(bar, b, cover, stirrup);
    const nMaxTot = nL1 * 2;
    const nNeed   = Math.max(2, Math.ceil(asMax / bar.area));

    if (nNeed > nMaxTot) continue; // no cabe en 2 capas

    // Verificar que 2 capas completas alcanzan MuMax
    const layers  = assignLayers(nMaxTot, nL1);
    const d_eff   = weightedDepth(layers, bar, h, cover, stirrup);
    const AsMax2L = nMaxTot * bar.area;
    const cap_kNm = phiMn(AsMax2L, b, d_eff, fc, fy, beta1) / 1e6;

    if (cap_kNm >= MuMax * 0.98) {
      // Este calibre SÍ puede cumplir el momento máximo → usar el más pequeño
      return bar;
    }

    // No alcanza pero es mejor que los anteriores → guardarlo como fallback
    if (cap_kNm > bestCapacity) {
      bestCapacity = cap_kNm;
      bestBar = bar;
    }
  }

  // Fallback: usar el de mayor capacidad aunque no sea suficiente
  return bestBar ?? REBAR[REBAR.length - 1];
}

// ─── Selección del calibre único — admite 2 capas ─────────────────────────────
function selectSingleBar(
  asMax: number,
  b: number,
  cover: number,
  stirrupDiam: number,
  fy: number,
  fc: number,
  minBar: RebarBar
): RebarBar {
  for (const bar of REBAR) {
    if (bar.number < minBar.number) continue;
    const nL1    = nMaxPerLayer(bar, b, cover, stirrupDiam);
    const nMaxTot = nL1 * 2;              // máximo en 2 capas
    const nNeed  = Math.max(2, Math.ceil(asMax / bar.area));
    if (nNeed <= nMaxTot) return bar;
  }
  return REBAR[REBAR.length - 1];
}

// ─── Longitud de desarrollo simplificada ──────────────────────────────────────
function ldBar(bar: RebarBar, fc: number, fy: number, isTop: boolean): number {
  return computeDevLength(bar, fc, fy, isTop);
}

// ─── Plan de traslapos para un tramo en coordenadas globales de la viga ───────
// Retorna null si la barra cabe en ≤ 9 m sin traslapo.
function spliceForRun(
  from: number,
  to:   number,
  ld:   number,
  face: 'top' | 'bot',
  allSupports: { position: number; width: number }[],
  bar:  RebarBar,
  hookL = true,
  hookR = true,
): { splices: number[]; lapLength: number; pieces: { from: number; to: number; length: number; isSplice: boolean }[] } | null {
  const runLen = to - from;
  // Material consumido por cada gancho (14.5·db, redondeado a 5 cm) — NSR-10 C.7.1.
  const hookMat = hookLengths(bar.diameter).material;
  const extra = (hookL ? hookMat : 0) + (hookR ? hookMat : 0);
  if (runLen + extra <= 9.0) return null;
  // Convertir apoyos a coordenadas locales
  const localSupports = allSupports
    .filter(s => s.position + s.width > from && s.position < to)
    .map(s => ({ position: Math.max(0, s.position - from), width: s.width }));
  const spl = computeSplicePlan(runLen, ld, face, localSupports, hookL, hookR, hookMat);
  return {
    splices:   spl.splicePts.map(p => p + from),
    lapLength: spl.lapLength,
    pieces:    spl.pieces.map(p => ({ ...p, from: p.from + from, to: p.to + from })),
  };
}

// ─── Layout — BARRAS POR ZONA (total de refuerzo, sin concepto de corrida) ────
//
// Cada BarRun representa barras con una longitud específica:
//   • Zona de alta demanda: n_total = baseCount + nExtra  (demanda supera la mínima)
//   • Zona de mínimo:       n_total = baseCount            (solo refuerzo mínimo NSR-10)
// No se usa el concepto de "corrida" — el despiece muestra barras con su longitud real.
function buildLayout(
  _zones: OptimizedDesign['zones'],
  _fz: FlexureZoneResult[],
  group: BeamGroup,
  bar: RebarBar,
  baseCount: number,
  fy: number,
  fc: number,
  envelope?: EnvelopePoint[],
  cover = 40,
): LongitudinalLayout {
  const L      = group.totalLength;
  const b      = group.section.width  * 1000;
  const h      = group.section.depth  * 1000;
  const d      = h - cover;
  const beta1  = computeBeta1(fc);
  const coverM = cover / 1000;
  const nL1    = nMaxPerLayer(bar, b, cover, 9.53);

  const ldB = ldBar(bar, fc, fy, false);
  const ldT = ldBar(bar, fc, fy, true);

  const supsForSplice = group.supports.map(s => ({ position: s.position, width: s.width }));
  const topBars: BarRun[] = [];
  const botBars: BarRun[] = [];

  // Sin envolvente — mostrar corrida completa con traslapos (fallback)
  if (!envelope || envelope.length === 0) {
    const hookMat = hookLengths(bar.diameter).material;
    const splTop  = computeSplicePlan(L, ldT, 'top', supsForSplice, true, true, hookMat);
    const splBot  = computeSplicePlan(L, ldB, 'bot', supsForSplice, true, true, hookMat);
    const lyrBase = assignLayers(baseCount, nL1);
    topBars.push({ bar, count: baseCount, from: 0, to: L, isBase: true,
      hookLeft: true, hookRight: true, layers: lyrBase,
      label: layerLabel(baseCount, bar, lyrBase, L),
      splices: splTop.splicePts, lapLength: ldT, pieces: splTop.pieces });
    botBars.push({ bar, count: baseCount, from: 0, to: L, isBase: true,
      hookLeft: true, hookRight: true, layers: lyrBase,
      label: layerLabel(baseCount, bar, lyrBase, L),
      splices: splBot.splicePts, lapLength: ldB, pieces: splBot.pieces });
    return { topBars, bottomBars: botBars };
  }

  const phiMn_corr = phiMn(baseCount * bar.area, b, d, fc, fy, beta1) / 1e6;

  // ─── Construye las barras para una cara (top o bot) ─────────────────────────
  // Modelo: CORRIDA + BASTONES
  //   • Corrida (isBase=true):  baseCount barras de extremo a extremo de la viga,
  //     con empalmes comerciales (≤ 9 m) en las zonas NSR-10 correctas.
  //   • Bastones (isBase=false): nBast barras adicionales SOLO en zonas de alta
  //     demanda, con ld de anclaje en cada extremo.
  function buildFaceBars(face: 'top' | 'bot', bars: BarRun[]): void {
    const ld = face === 'top' ? ldT : ldB;

    // 1. CORRIDA: una sola barra de punta a punta con empalmes comerciales
    const splCorr  = spliceForRun(0, L, ld, face, supsForSplice, bar);
    const lyrCorr  = assignLayers(baseCount, nL1);
    bars.push({
      bar, count: baseCount, from: 0, to: L, isBase: true,
      hookLeft: true, hookRight: true, layers: lyrCorr,
      label: layerLabel(baseCount, bar, lyrCorr, L),
      ...(splCorr
        ? { splices: splCorr.splices, lapLength: splCorr.lapLength, pieces: splCorr.pieces }
        : {}),
    });

    // 2. BASTONES: barras adicionales (count = nBast) en zonas de alta demanda.
    //    Tolerancia 0.90: se dispara cuando Mu > 0.90 × φMn_corrida para asegurar
    //    margen antes de agotar la capacidad de las corridas.
    const rawBastones: BarRun[] = [];
    for (const dz of findDemandZones(envelope!, face, phiMn_corr * 0.90)) {
      const { n: nBastCalc } = computeNBastones(
        dz.maxDemand, baseCount, bar, b, h, cover, 9.53, fc, fy);
      // Garantizar al menos 1 bastón en toda zona disparada por la tolerancia
      const nBast = Math.max(1, nBastCalc);
      if (nBast <= 0) continue;

      const { hookL, hookR, adjFrom: rawFrom, adjTo: rawTo } = hookAtColumns(
        dz.start - ld, dz.end + ld, L, coverM, group.supports);
      // Redondear posiciones a múltiplos de 5 cm (sólo extremos libres, no los
      // que tocan el borde de la viga o quedan anclados con gancho en columna).
      const adjFrom = rawFrom <= 1e-6 ? rawFrom : Math.max(0, snapFloor5cm(rawFrom));
      const adjTo   = rawTo   >= L - 1e-6 ? rawTo : Math.min(L, snapCeil5cm(rawTo));
      const layers = assignLayers(nBast, nL1);
      const splBast = spliceForRun(adjFrom, adjTo, ld, face, supsForSplice, bar, hookL, hookR);
      rawBastones.push({
        bar, count: nBast, from: adjFrom, to: adjTo, isBase: false,
        hookLeft: hookL, hookRight: hookR, layers,
        label: layerLabel(nBast, bar, layers, adjTo - adjFrom),
        ...(splBast
          ? { splices: splBast.splices, lapLength: splBast.lapLength, pieces: splBast.pieces }
          : {}),
      });
    }

    // Fusionar bastones que se solapan o están muy próximos: ocurre cuando el
    // envelope de ETABS tiene una brecha en la zona de columna interior (sin
    // estaciones en el interior del apoyo) y findDemandZones genera dos zonas
    // separadas que en realidad corresponden a la misma zona de alta demanda a
    // ambos lados del apoyo. La barra continua que lo cubre es estructuralmente
    // correcta y elimina el doble bastón visual.
    rawBastones.sort((a, b_) => a.from - b_.from);
    const mergedBastones: BarRun[] = [];
    for (const bast of rawBastones) {
      const last = mergedBastones[mergedBastones.length - 1];
      // Fusionar si el inicio de este bastón cae dentro o muy cerca del anterior
      if (last && bast.from <= last.to + 0.30) {
        const mergedTo = Math.max(last.to, bast.to);
        // Redondear extremo derecho fusionado a múltiplo de 5 cm
        last.to        = mergedTo >= L - 1e-6 ? mergedTo : Math.min(L, snapCeil5cm(mergedTo));
        last.count     = Math.max(last.count, bast.count);
        last.hookRight = bast.hookRight;
        last.layers    = assignLayers(last.count, nL1);
        last.label     = layerLabel(last.count, bar, last.layers, last.to - last.from);
        // Recalcular traslapo si la barra fusionada supera 9 m (considerando ganchos)
        const splMerged = spliceForRun(last.from, last.to, ld, face, supsForSplice, bar, last.hookLeft ?? false, last.hookRight ?? false);
        if (splMerged) {
          last.splices   = splMerged.splices;
          last.lapLength = splMerged.lapLength;
          last.pieces    = splMerged.pieces;
        } else {
          delete last.splices;
          delete last.lapLength;
          delete last.pieces;
        }
      } else {
        mergedBastones.push({ ...bast });
      }
    }

    for (const mb of mergedBastones) bars.push(mb);
    bars.sort((a, b_) => a.from - b_.from);
  }

  buildFaceBars('top', topBars);
  buildFaceBars('bot', botBars);

  return { topBars, bottomBars: botBars };
}

// ─── Redondear posición al múltiplo de 5 cm más cercano ──────────────────────
// Floor: para el extremo izquierdo de un bastón (agrandar la barra hacia atrás)
// Ceil : para el extremo derecho (agrandar la barra hacia adelante)
function snapFloor5cm(x: number): number {
  return Math.floor(Math.round(x * 10000) / 500) * 0.05;
}
function snapCeil5cm(x: number): number {
  return Math.ceil(Math.round(x * 10000) / 500) * 0.05;
}

// ─── Determinar ganchos según la posición del bastón respecto a los apoyos ────
//
// Regla:
//  - Apoyo EXTERIOR (borde de la viga): gancho 90° + recubrimiento
//  - Apoyo INTERIOR que el bastón termina EN o DENTRO de la columna: gancho 90°
//  - Bastón que termina EN el vano con ld suficiente: sin gancho
//
function hookAtColumns(
  from: number, to: number, L: number, coverM: number,
  supports: import('../types/index.js').SupportInfo[],
): { hookL: boolean; hookR: boolean; adjFrom: number; adjTo: number } {
  const TOL = 0.08; // tolerancia para detectar que el extremo llega a un apoyo
  let hookL = false, hookR = false;
  let adjFrom = Math.max(0, from);
  let adjTo   = Math.min(L, to);

  for (const s of supports) {
    const sL = s.position;
    const sR = s.position + s.width;
    const isExt = sL <= coverM * 2 || sR >= L - coverM * 2; // apoyo exterior

    // Extremo izquierdo del bastón toca este apoyo
    if (adjFrom >= sL - TOL && adjFrom <= sR + TOL) {
      hookL   = true;
      // Exterior: la barra llega al BORDE EXTERIOR de la columna (x=0)
      // Interior: la barra llega a la cara de la columna interior
      adjFrom = isExt ? 0 : sL;
    }
    // Extremo derecho del bastón toca este apoyo
    if (adjTo >= sL - TOL && adjTo <= sR + TOL) {
      hookR   = true;
      adjTo   = isExt ? L : sR;  // exterior → borde externo completo
    }
  }

  return { hookL, hookR, adjFrom, adjTo };
}

// ─── Etiqueta de barra con info de capas ─────────────────────────────────────
function layerLabel(
  n: number, bar: RebarBar,
  layers: { L1: number; L2: number },
  len: number,
): string {
  const lenStr = `L=${len.toFixed(2)} m`;
  if (layers.L2 > 0) {
    return `${n}#${bar.number}  ${lenStr}  (L1:${layers.L1} + L2:${layers.L2})`;
  }
  return `${n}#${bar.number}  ${lenStr}`;
}

// ─── Zonas donde la demanda supera la capacidad de las corridas ───────────────
interface DemandZone { start: number; end: number; maxDemand: number; }

function findDemandZones(
  envelope: EnvelopePoint[], face: 'top'|'bot', capacity: number,
): DemandZone[] {
  const get   = (p: EnvelopePoint) => face === 'top' ? Math.abs(p.minM3) : p.maxM3;
  const sorted = [...envelope].sort((a, b) => a.stationGlobal - b.stationGlobal);
  const over   = sorted.filter(p => get(p) > capacity);
  if (!over.length) return [];

  const zones: DemandZone[] = [];
  let start = over[0].stationGlobal, end = over[0].stationGlobal, maxD = get(over[0]);

  for (let i = 1; i < over.length; i++) {
    const pt = over[i];
    if (pt.stationGlobal - end > 1.2) {        // brecha → nueva zona
      zones.push({ start, end, maxDemand: maxD });
      start = pt.stationGlobal; maxD = get(pt);
    } else { maxD = Math.max(maxD, get(pt)); }
    end = pt.stationGlobal;
  }
  zones.push({ start, end, maxDemand: maxD });
  return zones;
}

// ─── Bastones requeridos en una zona — soporta 2 capas + límite real ─────────
// Capa 1: barras amarradas al estribo (hasta nMaxL1)
// Capa 2: barras adicionales con 25mm de separación (hasta nMaxL1 también)
// Máximo total = nMaxL1 × 2 (si se supera, la sección es insuficiente)
function computeNBastones(
  maxDemand: number, baseCount: number,
  bar: RebarBar, b: number, h: number, cover: number, stirrupDiam: number,
  fc: number, fy: number,
): { n: number; layers: { L1: number; L2: number }; overCapacity?: boolean } {
  const nL1     = nMaxPerLayer(bar, b, cover, stirrupDiam);
  const nMaxTot = nL1 * 2;  // máximo físico con 2 capas

  // d = h - cover (recubrimiento al centroide, metodología del ingeniero)
  const d      = h - cover;
  const As_max = rhoMax(fc, fy) * b * d;  // 0.75·ρ_b · b · d
  const As_min = Math.max(0.25 * Math.sqrt(fc) / fy, 1.4 / fy) * b * d;

  // Calcular n_total necesario (usando d directo, sin ponderar 2 capas —
  // la diferencia entre capas es pequeña y d ya es conservador)
  let n_total = baseCount;
  for (let iter = 0; iter < 4; iter++) {
    const n_cap = Math.min(n_total, nMaxTot);
    const n_eff = n_cap;  // usamos d simple (no ponderado), más claro y estable
    const As_raw = computeAs(maxDemand, b, d, fc, fy);
    const As_req = isFinite(As_raw) ? Math.min(As_raw, As_max) : As_max;
    const n_new  = Math.max(baseCount, Math.ceil(Math.max(As_req, As_min) / bar.area));
    void n_eff; // n_eff no se usa en este bloque simplificado
    if (n_new === n_total || n_new >= nMaxTot) { n_total = Math.min(n_new, nMaxTot); break; }
    n_total = n_new;
  }

  // Aplicar límite de 2 capas
  const n_final    = Math.min(n_total, nMaxTot);
  const overCap    = n_total > nMaxTot;  // sección insuficiente aún con 2 capas

  const nBast      = Math.max(0, n_final - baseCount);
  const layersTot  = assignLayers(n_final, nL1);
  // L1/L2 de los bastones solamente (corridas ya ocupan parte de L1)
  const bL1 = Math.max(0, layersTot.L1 - baseCount);
  const bL2 = layersTot.L2;

  return { n: nBast, layers: { L1: bL1, L2: bL2 }, overCapacity: overCap };
}

// ─── Fórmulas ACI ────────────────────────────────────────────────────────────
function computeAs(Mu_kNm: number, b: number, d: number, fc: number, fy: number): number {
  if (Mu_kNm <= 0) return 0;
  const Mu = Mu_kNm * 1e6; // N·mm
  const disc = d*d - 2*Mu / (0.85 * phi * fc * b);
  if (disc < 0) return Infinity;
  const As = (0.85 * fc * b / fy) * (d - Math.sqrt(disc));
  return As > 0 ? As : 0;
}

// φ = 0.90 siempre para vigas en flexión pura (metodología del ingeniero)
function phiMn(As: number, b: number, d: number, fc: number, fy: number, _beta1: number): number {
  const a = (As * fy) / (0.85 * fc * b);
  return phi * As * fy * (d - a/2);  // phi = 0.90 constante
}

// ρ_balanceada y ρ_max (0.75×ρ_b — metodología tradicional ACI)
function rhoBalanced(fc: number, fy: number): number {
  const b1 = computeBeta1(fc);
  return (0.85 * b1 * fc / fy) * (600 / (600 + fy));
}
function rhoMax(fc: number, fy: number): number {
  return 0.75 * rhoBalanced(fc, fy);
}

// ─── Zonas de diseño por elemento (frame) ────────────────────────────────────
//
// Para cada frame del grupo se crean 3 zonas:
//   izq: desde inicio del frame hasta cara izquierda del vano (dentro de la columna)
//   vano: la luz libre del frame (entre caras de columna) — campo
//   der: desde cara derecha del vano hasta fin del frame (dentro de la columna derecha)
//
// Las zonas de columna adyacentes entre frames consecutivos se fusionan como
// "Apoyo Interior N" tomando el peor momento de las dos caras.
//
function buildElementZones(
  group: BeamGroup,
  envelope: EnvelopePoint[],
  elementStations?: Map<number, import('../types/index.js').ElementStationInfo>
): Array<{ label: string; from: number; to: number; maxM3: number; minM3: number; maxV2: number; stationMaxM3: number; stationMinM3: number }> {
  const { elements, offsets, totalLength: L } = group;

  // Sin datos de estaciones o con un solo elemento: usar 3 zonas fijas por porcentaje
  if (!elementStations || elements.length <= 1) {
    return [
      { label: 'Apoyo Izquierdo', from: 0,      to: L*0.20, ...getZoneExtremes(envelope, 0,      L*0.20) },
      { label: 'Vano 1',          from: L*0.20,  to: L*0.80, ...getZoneExtremes(envelope, L*0.20, L*0.80) },
      { label: 'Apoyo Derecho',   from: L*0.80,  to: L,      ...getZoneExtremes(envelope, L*0.80, L)      },
    ];
  }

  type ZE = { label: string; from: number; to: number; maxM3: number; minM3: number; maxV2: number; stationMaxM3: number; stationMinM3: number };
  const zones: ZE[] = [];

  for (let i = 0; i < elements.length; i++) {
    const elem    = elements[i];
    const offset  = offsets[i];
    const st      = elementStations.get(elem.uniqueName);

    // Posiciones globales de las caras de columna de este frame
    const faceL = offset + (st?.first ?? elem.length * 0.15);  // cara izq del vano (fin de col izq)
    const faceR = offset + (st?.last  ?? elem.length * 0.85);  // cara der del vano (ini de col der)
    const end   = offset + elem.length;

    if (i === 0) {
      // Apoyo exterior izquierdo (zona embebida en la columna izquierda)
      zones.push({ label: 'Apoyo Izquierdo', from: offset, to: faceL,
                   ...getZoneExtremes(envelope, offset, faceL) });
    } else {
      // Apoyo interior: fusión de la cara derecha del frame anterior + cara izquierda de este
      const prevSt   = elementStations.get(elements[i-1].uniqueName);
      const prevFaceR = offsets[i-1] + (prevSt?.last ?? elements[i-1].length * 0.85);
      // Tomar el peor momento de ambas caras adyacentes
      const zL = getZoneExtremes(envelope, prevFaceR, offset);   // zona col derecha del frame anterior
      const zR = getZoneExtremes(envelope, offset, faceL);        // zona col izquierda de este frame
      zones.push({
        label: `Apoyo Interior ${i}`,
        from:  prevFaceR,
        to:    faceL,
        maxM3: Math.max(zL.maxM3, zR.maxM3),
        minM3: Math.min(zL.minM3, zR.minM3),
        maxV2: Math.max(zL.maxV2, zR.maxV2),
        stationMaxM3: Math.abs(zL.maxM3) >= Math.abs(zR.maxM3) ? zL.stationMaxM3 : zR.stationMaxM3,
        stationMinM3: Math.abs(zL.minM3) >= Math.abs(zR.minM3) ? zL.stationMinM3 : zR.stationMinM3,
      });
    }

    // Vano libre (luz entre caras de columna)
    zones.push({ label: `Vano ${i + 1}`, from: faceL, to: faceR,
                 ...getZoneExtremes(envelope, faceL, faceR) });

    if (i === elements.length - 1) {
      // Apoyo exterior derecho
      zones.push({ label: 'Apoyo Derecho', from: faceR, to: end,
                   ...getZoneExtremes(envelope, faceR, end) });
    }
  }

  return zones;
}
