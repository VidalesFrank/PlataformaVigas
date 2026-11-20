/**
 * Diseño de nervios (losa nervada) — ACI 318 / NSR-10 cargas gravitacionales
 *
 * Filosofía:
 *   • Barra inferior CORRIDA de punta a punta (tensión positiva en campo)
 *   • Barras superiores BASTONES solo donde Mu- lo exige + ld de anclaje
 *   • Cortante: ganchos únicamente en zonas donde |Vu| > φVc
 *   • Sin provisiones sísmicas (DMO/DES) — diseño gravitacional puro
 *   • Máximo 2 barras por cara (sección 10 cm de ancho)
 *   • Apoyos definidos por ancho típico ingresado por el usuario
 */

import type { EtabsModel, SupportInfo } from '../types/index.js';
import type {
  JoistConfig, JoistGroup, JoistDesignResult,
  JoistFlexureZone, JoistBarRun, JoistHookZone,
} from '../types/joist.types.js';
import { computeEnvelope } from './envelope.js';
import { computeDevLength } from './flexure.js';
import { computeSplicePlan } from './commercial-splices.js';
import { REBAR, hookLengths } from './rebar.js';
import type { RebarBar } from './rebar.js';

// ─── Constantes ACI ──────────────────────────────────────────────────────────
const PHI_FLEX  = 0.90;
const PHI_SHEAR = 0.75;
const ADMISIBLE = 0.90;  // ratio mínimo C/D aceptado (10% tolerancia gravitacional)
const BETA1_28  = 0.85;   // β₁ para fc ≤ 28 MPa
const STIRRUP_LEGS = 2;   // gancho cerrado: 2 ramas

// Gancho estándar para nervios: #2 (6.35 mm)
const HOOK_BAR: RebarBar = REBAR[0]; // #2

// ─── Helpers numéricos ────────────────────────────────────────────────────────
function r2(x: number) { return Math.round(x * 100) / 100; }
function beta1(fc: number) { return Math.max(0.65, BETA1_28 - 0.05 * (fc - 28) / 7); }

function computeAs(Mu_kNm: number, b: number, d: number, fc: number, fy: number): number {
  if (Mu_kNm <= 0) return 0;
  const Mu = Mu_kNm * 1e6;
  const disc = d * d - 2 * Mu / (0.85 * PHI_FLEX * fc * b);
  if (disc < 0) return Infinity;
  const As = (0.85 * fc * b / fy) * (d - Math.sqrt(disc));
  return As > 0 ? As : 0;
}

function phiMn_kNm(As: number, b: number, d: number, fc: number, fy: number): number {
  const a = (As * fy) / (0.85 * fc * b);
  return PHI_FLEX * As * fy * (d - a / 2) / 1e6;
}

// φVc para nervios: bonificación ACI 318-19 §26.5.1(a) del 10 % para joist construction
function phiVc_kN(b: number, d: number, fc: number): number {
  const Vc = 1.1 * 0.17 * Math.sqrt(fc) * b * d;   // N (mm units)
  return PHI_SHEAR * Vc / 1000;                       // kN
}

// ─── Construcción de apoyos a partir del ancho típico ────────────────────────
function buildJoistSupports(group: JoistGroup, supportWidth: number): SupportInfo[] {
  const supports: SupportInfo[] = [];
  const L = group.totalLength;
  const hw = supportWidth / 2;

  // Apoyo izquierdo (extremo): sólo la mitad derecha de la viga apoyo
  supports.push({ position: 0, width: hw, label: 'izquierdo' });

  // Apoyos interiores: en cada junta entre frames consecutivos
  for (let i = 1; i < group.offsets.length; i++) {
    const joint = group.offsets[i];
    supports.push({
      position: joint - hw,
      width:    supportWidth,
      label:    `interior ${i}`,
    });
  }

  // Apoyo derecho (extremo): sólo la mitad izquierda de la viga apoyo
  supports.push({ position: L - hw, width: hw, label: 'derecho' });

  return supports;
}

// ─── Redondear posición al múltiplo de 5 cm más cercano ──────────────────────
function snapFloor5cm(x: number): number {
  return Math.floor(Math.round(x * 10000) / 500) * 0.05;
}
function snapCeil5cm(x: number): number {
  return Math.ceil(Math.round(x * 10000) / 500) * 0.05;
}

// ─── Calibre mínimo de corrida según peralte del nervio ──────────────────────
// h ≤ 0.40 m → #4 | 0.40 m < h < 0.55 m → #5 | h ≥ 0.55 m → #6
function minJoistBarNumber(hMeters: number): number {
  if (hMeters <= 0.40) return 4;
  if (hMeters < 0.55)  return 5;
  return 6;
}

// ─── Selección del calibre único ─────────────────────────────────────────────
// Busca el calibre más pequeño tal que con ≤ 2 barras resista el momento máximo,
// sin bajar del calibre mínimo impuesto por el peralte.
function selectJoistBar(
  maxMu: number,    // kN·m (valor absoluto, peor caso positivo o negativo)
  b: number, d: number, fc: number, fy: number,
  minBarNum: number = 3,
): RebarBar {
  const As_req  = computeAs(maxMu * ADMISIBLE, b, d, fc, fy);
  const startIdx = Math.max(1, REBAR.findIndex(b => b.number >= minBarNum));

  for (const bar of REBAR.slice(startIdx)) {
    if (2 * bar.area >= As_req && isFinite(As_req)) return bar;
    if (!isFinite(As_req)) return REBAR[REBAR.length - 1];
  }
  return REBAR[REBAR.length - 1];
}

// ─── Zonas de flexión ────────────────────────────────────────────────────────
function buildFlexureZones(
  group:    JoistGroup,
  supports: SupportInfo[],
  envelope: ReturnType<typeof computeEnvelope>,
  bar:      RebarBar,
  b: number, d: number, fc: number, fy: number,
): JoistFlexureZone[] {
  const zones: JoistFlexureZone[] = [];

  // Construir lista de límites: [apoyo_izq_right, apoyo1_left, apoyo1_right, ..., apoyo_der_left]
  const boundaries: { from: number; to: number; label: string; isSupport: boolean }[] = [];

  for (let i = 0; i < supports.length; i++) {
    const s = supports[i];
    boundaries.push({
      from: s.position,
      to:   s.position + s.width,
      label: i === 0 ? 'Apoyo Izquierdo'
           : i === supports.length - 1 ? 'Apoyo Derecho'
           : `Apoyo Interior ${i}`,
      isSupport: true,
    });
    // Vano entre apoyo i y apoyo i+1
    if (i < supports.length - 1) {
      const nextS = supports[i + 1];
      boundaries.push({
        from: s.position + s.width,
        to:   nextS.position,
        label: `Vano ${i + 1}`,
        isSupport: false,
      });
    }
  }

  const As_min = Math.max(0.25 * Math.sqrt(fc) / fy, 1.4 / fy) * b * d;

  for (const zone of boundaries) {
    const pts = envelope.filter(p =>
      p.stationGlobal >= zone.from - 1e-6 &&
      p.stationGlobal <= zone.to   + 1e-6
    );
    const Mu_pos = pts.length > 0 ? Math.max(...pts.map(p => p.maxM3)) : 0;
    const Mu_neg = pts.length > 0 ? Math.max(...pts.map(p => Math.abs(p.minM3))) : 0;

    // Cara inferior
    const As_bot = Math.max(As_min, computeAs(Mu_pos, b, d, fc, fy));
    const n_bot  = Math.min(2, Math.max(1, Math.ceil(As_bot / bar.area)));
    const phiMn_bot = phiMn_kNm(n_bot * bar.area, b, d, fc, fy);
    const ok_bot = Mu_pos <= 1 || phiMn_bot >= ADMISIBLE * Mu_pos;

    // Cara superior (solo si hay momento negativo)
    let n_top = 0, phiMn_top = 0;
    if (Mu_neg > 1) {
      const As_top = Math.max(As_min, computeAs(Mu_neg, b, d, fc, fy));
      n_top    = Math.min(2, Math.max(1, Math.ceil(As_top / bar.area)));
      phiMn_top = phiMn_kNm(n_top * bar.area, b, d, fc, fy);
    }
    const ok_top = Mu_neg <= 1 || phiMn_top >= ADMISIBLE * Mu_neg;

    const warns: string[] = [];
    if (!ok_bot) {
      const ratio = r2(phiMn_bot / Math.max(Mu_pos, 0.001));
      warns.push(`${zone.label} inf: C/D=${ratio} — φMn=${phiMn_bot.toFixed(1)} kN·m < req.=${(ADMISIBLE*Mu_pos).toFixed(1)} kN·m`);
    }
    if (!ok_top) {
      const ratio = r2(phiMn_top / Math.max(Mu_neg, 0.001));
      warns.push(`${zone.label} sup: C/D=${ratio} — φMn=${phiMn_top.toFixed(1)} kN·m < req.=${(ADMISIBLE*Mu_neg).toFixed(1)} kN·m`);
    }

    zones.push({
      label: zone.label,
      from:  r2(zone.from),
      to:    r2(zone.to),
      Mu_pos: r2(Mu_pos),
      Mu_neg: r2(Mu_neg),
      n_bot, phi_Mn_bot: r2(phiMn_bot), ok_bot,
      n_top, phi_Mn_top: r2(phiMn_top), ok_top,
      warnings: warns,
    });
  }

  return zones;
}

// ─── Barras inferiores (corrida continua) ─────────────────────────────────────
function buildBottomBars(
  group: JoistGroup, supports: SupportInfo[],
  flexZones: JoistFlexureZone[],
  bar: RebarBar, fc: number, fy: number,
): JoistBarRun[] {
  const L = group.totalLength;
  const n = Math.max(...flexZones.map(z => z.n_bot));
  const ld = computeDevLength(bar, fc, fy, false);  // barra inferior

  const supsForSplice = supports.map(s => ({ position: s.position, width: s.width }));
  // Corrida inferior continua con ganchos en ambos extremos
  const hookMat = hookLengths(bar.diameter).material;
  const spl = computeSplicePlan(L, ld, 'bot', supsForSplice, true, true, hookMat);

  const run: JoistBarRun = {
    bar, count: n,
    from: 0, to: L,
    isBase: true,
    hookLeft: true, hookRight: true,
    label: `${n}#${bar.number}  L=${r2(L).toFixed(2)} m`,
    splices:   spl.splicePts,
    lapLength: spl.lapLength,
    pieces:    spl.pieces,
  };

  return [run];
}

// ─── Barras superiores: anclajes de extremo (siempre) + bastones si Mu- lo exige ──
function buildTopBars(
  group: JoistGroup, supports: SupportInfo[],
  envelope: ReturnType<typeof computeEnvelope>,
  bar: RebarBar, b: number, d: number, fc: number, fy: number,
): JoistBarRun[] {
  const L = group.totalLength;
  const ld = computeDevLength(bar, fc, fy, true);
  const As_min = Math.max(0.25 * Math.sqrt(fc) / fy, 1.4 / fy) * b * d;
  const coverM = 0.040;

  // ── Barras de anclaje #3 en extremos (siempre presentes, isBase:true → 0.14m desde arriba)
  const ANCHOR = REBAR[1]; // #3 — ancla a los apoyos aunque no haya Mu-
  const aLen = r2(Math.min(1.50, (L - 0.05) / 2));
  const anchorLeft: JoistBarRun = {
    bar: ANCHOR, count: 1,
    from: 0, to: aLen,
    isBase: true,
    hookLeft: true, hookRight: false,
    label: `1#${ANCHOR.number}  L=${aLen.toFixed(2)} m`,
  };
  const anchorRight: JoistBarRun = {
    bar: ANCHOR, count: 1,
    from: r2(L - aLen), to: L,
    isBase: true,
    hookLeft: false, hookRight: true,
    label: `1#${ANCHOR.number}  L=${aLen.toFixed(2)} m`,
  };

  // ── Bastones por Mu- (isBase:false → fila 0.44m desde arriba, debajo de los anclajes)
  const THRESHOLD = 2.0;
  const demandPts = envelope
    .filter(p => Math.abs(p.minM3) > THRESHOLD)
    .sort((a, b_) => a.stationGlobal - b_.stationGlobal);

  const bastones: JoistBarRun[] = [];

  if (demandPts.length > 0) {
    type DZone = { start: number; end: number; maxDemand: number };
    const dzones: DZone[] = [];
    let cur: DZone = { start: demandPts[0].stationGlobal, end: demandPts[0].stationGlobal, maxDemand: Math.abs(demandPts[0].minM3) };

    for (let i = 1; i < demandPts.length; i++) {
      const p = demandPts[i];
      if (p.stationGlobal - cur.end < 1.5) {
        cur.end = p.stationGlobal;
        cur.maxDemand = Math.max(cur.maxDemand, Math.abs(p.minM3));
      } else {
        dzones.push({ ...cur });
        cur = { start: p.stationGlobal, end: p.stationGlobal, maxDemand: Math.abs(p.minM3) };
      }
    }
    dzones.push(cur);

    for (const dz of dzones) {
      const As_req = Math.max(As_min, computeAs(dz.maxDemand, b, d, fc, fy));
      const n_top  = Math.min(2, Math.max(1, Math.ceil(As_req / bar.area)));

      const rawFrom = Math.max(0, dz.start - ld);
      const rawTo   = Math.min(L, dz.end + ld);

      const hookLeft  = rawFrom < coverM + supports[0].width;
      const hookRight = rawTo   > L - coverM - supports[supports.length - 1].width;
      // Redondear posiciones a múltiplos de 5 cm (sólo extremos libres)
      const adjFrom = hookLeft  ? 0 : Math.max(0, snapFloor5cm(rawFrom));
      const adjTo   = hookRight ? L : Math.min(L, snapCeil5cm(rawTo));

      const runLen = adjTo - adjFrom;
      const supsForSplice = supports.map(s => ({ position: s.position, width: s.width }));
      // Material extra por ganchos — 14.5·db redondeado a 5 cm (NSR-10 C.7.1)
      const hookMat = hookLengths(bar.diameter).material;
      const extra = (hookLeft ? hookMat : 0) + (hookRight ? hookMat : 0);
      const spl = (runLen + extra) > 9.0
        ? computeSplicePlan(runLen, ld, 'top', supsForSplice, hookLeft, hookRight, hookMat)
        : { splicePts: [], lapLength: ld, pieces: [{ from: adjFrom, to: adjTo, length: r2(runLen), isSplice: false }] };

      bastones.push({
        bar, count: n_top,
        from: r2(adjFrom), to: r2(adjTo),
        isBase: false,
        hookLeft, hookRight,
        label: `${n_top}#${bar.number}  L=${r2(runLen).toFixed(2)} m`,
        splices:   spl.splicePts,
        lapLength: spl.lapLength,
        pieces:    spl.pieces,
      });
    }
  }

  // Anclajes primero (isBase:true, fila alta) + bastones debajo (isBase:false)
  return [anchorLeft, anchorRight, ...bastones];
}

// ─── Diseño de ganchos de cortante ───────────────────────────────────────────
function buildHookZones(
  group:    JoistGroup,
  supports: SupportInfo[],
  envelope: ReturnType<typeof computeEnvelope>,
  bar:      RebarBar,
  b: number, d: number, fc: number, fys: number,
): JoistHookZone[] {
  const phi_Vc = phiVc_kN(b, d, fc);
  const Av = HOOK_BAR.area * STIRRUP_LEGS;  // mm²

  // Encontrar tramos donde |Vu| > φVc
  const THRESHOLD_V = phi_Vc;
  const overPts = envelope
    .filter(p => Math.max(Math.abs(p.maxV2), Math.abs(p.minV2)) > THRESHOLD_V)
    .sort((a, b_) => a.stationGlobal - b_.stationGlobal);

  if (overPts.length === 0) return [];

  // Agrupar en zonas continuas (brecha > 0.5 m = nueva zona)
  type VZone = { start: number; end: number; maxVu: number };
  const vzones: VZone[] = [];
  let cur: VZone = {
    start: overPts[0].stationGlobal, end: overPts[0].stationGlobal,
    maxVu: Math.max(Math.abs(overPts[0].maxV2), Math.abs(overPts[0].minV2)),
  };

  for (let i = 1; i < overPts.length; i++) {
    const p = overPts[i];
    const vu = Math.max(Math.abs(p.maxV2), Math.abs(p.minV2));
    if (p.stationGlobal - cur.end < 0.8) {
      cur.end = p.stationGlobal;
      cur.maxVu = Math.max(cur.maxVu, vu);
    } else {
      vzones.push({ ...cur });
      cur = { start: p.stationGlobal, end: p.stationGlobal, maxVu: vu };
    }
  }
  vzones.push(cur);

  return vzones.map((vz, idx) => {
    // Vs_req [kN] → s [mm]: s = Av[mm²]·fys[N/mm²]·d[mm] / (Vs_req[N])
    const Vs_req_N = (vz.maxVu - phi_Vc) * 1000 / PHI_SHEAR;  // N
    const sMax_mm  = Math.min(d / 2, 600);                       // mm — ACI límite
    const s_mm     = Vs_req_N > 0
      ? (Av * fys * d) / Vs_req_N          // mm
      : sMax_mm;
    const s_des_mm = Math.max(50, Math.min(s_mm, sMax_mm));     // mm (mínimo práctico 50 mm)

    // φVn = φVc + φ · Vs_prov;   Vs_prov = Av·fys·d/s [N→kN]
    const Vs_prov_kN = (Av * fys * d / s_des_mm) / 1000;
    const phi_Vn = phi_Vc + PHI_SHEAR * Vs_prov_kN;

    return {
      from:       r2(vz.start),
      to:         r2(vz.end),
      Vu:         r2(vz.maxVu),
      phi_Vc:     r2(phi_Vc),
      bar:        HOOK_BAR,
      legs:       STIRRUP_LEGS,
      spacing:    r2(s_des_mm / 10),    // cm
      spacingMax: r2(sMax_mm  / 10),    // cm
      phi_Vn:     r2(phi_Vn),
      ok:         phi_Vn >= ADMISIBLE * vz.maxVu,
      label:      `Zona ${idx + 1}: #${HOOK_BAR.number}@${(s_des_mm / 10).toFixed(0)} cm`,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// FUNCIÓN PRINCIPAL
// ═══════════════════════════════════════════════════════════════════════════════
export function designJoist(
  group:  JoistGroup,
  model:  EtabsModel,
  config: JoistConfig,
): JoistDesignResult {
  const { fy, fys, cover, typicalSupportWidth } = config;
  const b  = group.section.width * 1000;   // mm
  const h  = group.section.depth * 1000;   // mm
  const d  = h - cover;                    // mm — peralte efectivo
  const fc = group.section.fc;

  // 1. Envolvente de diseño
  const envelope = computeEnvelope(group, model, config.selectedCases);

  // 2. Apoyos basados en ancho típico
  const supports = buildJoistSupports(group, typicalSupportWidth);

  // 3. Momento máximo absoluto para selección de calibre
  const maxMu = Math.max(
    ...envelope.map(p => Math.max(p.maxM3, Math.abs(p.minM3))),
    1,
  );

  // 4. Calibre único — mínimo impuesto por peralte (h en metros)
  const minBarNum = minJoistBarNumber(group.section.depth);
  const bar = selectJoistBar(maxMu, b, d, fc, fy, minBarNum);

  // 5. Zonas de flexión
  const flexureZones = buildFlexureZones(group, supports, envelope, bar, b, d, fc, fy);

  // 6. Barras inferiores (corrida)
  const bottomBars = buildBottomBars(group, supports, flexureZones, bar, fc, fy);

  // 7. Bastones superiores
  const topBars = buildTopBars(group, supports, envelope, bar, b, d, fc, fy);

  // 8. Ganchos de cortante
  const hookZones = buildHookZones(group, supports, envelope, bar, b, d, fc, fys);

  const allWarnings = flexureZones.flatMap(z => z.warnings);
  const ok = flexureZones.every(z => z.ok_bot && z.ok_top) && hookZones.every(h => h.ok);

  return {
    joistGroupId:   group.id,
    joistGroup:     { ...group, supports },
    config,
    envelopePoints: envelope,
    flexureZones,
    bar,
    bottomBars,
    topBars,
    hookZones,
    ok,
    warnings: allWarnings,
  };
}

export function designJoists(
  groups: JoistGroup[],
  model:  EtabsModel,
  config: JoistConfig,
): JoistDesignResult[] {
  const selected = groups.filter(g => config.selectedJoistIds.includes(g.id));
  return selected.map(g => designJoist(g, model, config));
}
