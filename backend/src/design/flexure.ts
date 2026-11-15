import type {
  BeamGroup, BeamSection, ProjectConfig,
  FlexureZoneResult, BarArrangement, LongitudinalLayout, BarRun
} from '../types/index.js';
import type { EnvelopePoint } from '../types/index.js';
import { REBAR, selectBars } from './rebar.js';
import { getZoneExtremes } from './envelope.js';

const phi_flex = 0.90; // factor de reducción flexión (NSR-10 C.9.3.2.1)

// ─── Diseño a flexión por NSR-10 para una viga ───────────────────────────────
export function designFlexure(
  group: BeamGroup,
  envelope: EnvelopePoint[],
  config: ProjectConfig
): { zones: FlexureZoneResult[]; layout: LongitudinalLayout } {
  const sec = group.section;
  const L = group.totalLength;
  const { fy, cover } = config;

  // Estribo de diseño (usualmente #3)
  const stirrupDiam = 9.53; // mm, #3 por defecto

  // Profundidad efectiva: d = h - cover (recubrimiento al centroide de la barra)
  // El cover (mm) se mide desde la cara hasta el centroide de la barra longitudinal
  const d_top = sec.depth * 1000 - cover;  // mm
  const d_bot = d_top;

  // ─── Zonificación de la viga ─────────────────────────────────────────────
  // Zona 1: Apoyo Izquierdo  [0,  20%L]
  // Zona 2: Centro           [20%, 80%L]
  // Zona 3: Apoyo Derecho    [80%, 100%L]
  const zones: FlexureZoneResult[] = [
    buildZoneResult('Apoyo Izquierdo', 0,     L * 0.20, envelope, sec, d_top, d_bot, config, stirrupDiam),
    buildZoneResult('Centro',          L * 0.20, L * 0.80, envelope, sec, d_top, d_bot, config, stirrupDiam),
    buildZoneResult('Apoyo Derecho',   L * 0.80, L,        envelope, sec, d_top, d_bot, config, stirrupDiam),
  ];

  // ─── Restricciones de continuidad NSR-10 ─────────────────────────────────
  applyNSR10ContinuityRules(zones, sec, d_top, d_bot, config, stirrupDiam);

  // ─── Layout longitudinal (runs de barras) ─────────────────────────────────
  const layout = buildLongitudinalLayout(zones, group);

  return { zones, layout };
}

// ─── Diseño de una zona (apoyo o centro) ─────────────────────────────────────
function buildZoneResult(
  label: string,
  from: number,
  to: number,
  envelope: EnvelopePoint[],
  sec: BeamSection,
  d_top: number,
  d_bot: number,
  config: ProjectConfig,
  stirrupDiam: number
): FlexureZoneResult {
  const { fy, cover } = config;
  const fc = sec.fc;       // MPa
  const b  = sec.width * 1000;  // mm
  const h  = sec.depth * 1000;  // mm

  const extremes = getZoneExtremes(envelope, from, to);
  const Mu_pos = extremes.maxM3;  // kN-m (positivo → arm. inferior)
  const Mu_neg = extremes.minM3;  // kN-m (negativo → arm. superior)

  // β1 según f'c (NSR-10 C.22.2.2.4.3)
  const beta1 = computeBeta1(fc);

  // As mínimo (NSR-10 C.9.6.1.2)
  const As_min = Math.max(
    (0.25 * Math.sqrt(fc) / fy) * b * d_bot,
    (1.4 / fy) * b * d_bot
  );

  // As máximo = 0.75·ρ_b · b · d  (metodología tradicional ACI, garantiza zona tensión)
  const rho_b   = (0.85 * beta1 * fc / fy) * (600 / (600 + fy));
  const rho_max = 0.75 * rho_b;
  const As_max_top = rho_max * b * d_top;
  const As_max_bot = rho_max * b * d_bot;

  // As requerido para momento positivo (arm. inferior)
  const As_req_bot_raw = computeAsRequired(Math.abs(Mu_pos) * 1e6, b, d_bot, fc, fy, phi_flex);
  const As_req_bot = Math.max(As_req_bot_raw, As_req_bot_raw > 0 ? As_min : 0);

  // As requerido para momento negativo (arm. superior)
  const As_req_top_raw = computeAsRequired(Math.abs(Mu_neg) * 1e6, b, d_top, fc, fy, phi_flex);
  const As_req_top = Math.max(As_req_top_raw, As_req_top_raw > 0 ? As_min : 0);

  // Selección de barras
  const bot = selectBars(Math.max(As_req_bot, As_min), b, cover, stirrupDiam);
  const top = selectBars(Math.max(As_req_top, As_min), b, cover, stirrupDiam);

  // Capacidad φMn
  const phi_Mn_bot = computePhiMn(bot.totalArea, b, d_bot, fc, fy, beta1);
  const phi_Mn_top = computePhiMn(top.totalArea, b, d_top, fc, fy, beta1);

  const rho_bot = bot.totalArea / (b * d_bot);
  const rho_top = top.totalArea / (b * d_top);

  const warnings: string[] = [];
  if (bot.totalArea > As_max_bot) warnings.push('Refuerzo inferior supera ρ_max = 2.5%');
  if (top.totalArea > As_max_top) warnings.push('Refuerzo superior supera ρ_max = 2.5%');
  if (phi_Mn_bot < Math.abs(Mu_pos)) warnings.push('φMn inferior < Mu+');
  if (phi_Mn_top < Math.abs(Mu_neg)) warnings.push('φMn superior < Mu-');

  return {
    label,
    stationStart: from,
    stationEnd: to,
    Mu_pos,
    Mu_neg,
    d_top,
    d_bot,
    As_req_top,
    As_req_bot,
    As_min,
    As_max: Math.min(As_max_top, As_max_bot),
    top,
    bot,
    phi_Mn_top: phi_Mn_top / 1e6, // kN-m
    phi_Mn_bot: phi_Mn_bot / 1e6,
    rho_top,
    rho_bot,
    ok_top: phi_Mn_top / 1e6 >= Math.abs(Mu_neg) && rho_top <= rho_max,
    ok_bot: phi_Mn_bot / 1e6 >= Math.abs(Mu_pos) && rho_bot <= rho_max,
    warnings,
  };
}

// ─── Restricciones de continuidad NSR-10 ─────────────────────────────────────
//
// C.21.5.2.2 (DES) / C.21.4.4.1 (DMO):
//   • As_bottom_apoyo ≥ As_top_apoyo / 4
//   • As_top_apoyo ≥ As_bottom_apoyo / 4
//   • Al menos 2 barras continuas en top y bottom durante toda la longitud
//
function applyNSR10ContinuityRules(
  zones: FlexureZoneResult[],
  sec: BeamSection,
  d_top: number,
  d_bot: number,
  config: ProjectConfig,
  stirrupDiam: number
): void {
  const { fy, cover } = config;
  const b = sec.width * 1000;
  const fc = sec.fc;

  const left  = zones[0];
  const mid   = zones[1];
  const right = zones[2];

  // As mínimo continuo: 2 barras #3 como mínimo absoluto
  const As_min_cont = 2 * 71.26; // 2 barras #3

  // Restricción: As_bot_apoyo ≥ max(As_top_apoyo/4, 2 barras #3)
  for (const z of [left, right]) {
    const As_top_apoyo = z.top.totalArea;
    const As_bot_min_apoyo = Math.max(As_top_apoyo / 4, As_min_cont);
    if (z.bot.totalArea < As_bot_min_apoyo) {
      z.bot = selectBars(As_bot_min_apoyo, b, cover, stirrupDiam);
      z.phi_Mn_bot = computePhiMn(z.bot.totalArea, b, d_bot, fc, fy, computeBeta1(fc)) / 1e6;
      z.warnings.push(`As inferior en apoyo ajustado a ≥ As_top/4 (NSR-10 C.21.5.2.2)`);
    }

    const As_neg_apoyo = z.bot.totalArea;
    const As_top_min_apoyo = Math.max(As_neg_apoyo / 4, As_min_cont);
    if (z.top.totalArea < As_top_min_apoyo) {
      z.top = selectBars(As_top_min_apoyo, b, cover, stirrupDiam);
      z.phi_Mn_top = computePhiMn(z.top.totalArea, b, d_top, fc, fy, computeBeta1(fc)) / 1e6;
      z.warnings.push(`As superior en apoyo ajustado a ≥ As_bot/4 (NSR-10 C.21.5.2.2)`);
    }
  }

  // Continuidad mínima en el centro (mín 2 barras)
  if (mid.bot.count < 2) {
    mid.bot = selectBars(As_min_cont, b, cover, stirrupDiam);
    mid.phi_Mn_bot = computePhiMn(mid.bot.totalArea, b, d_bot, fc, fy, computeBeta1(fc)) / 1e6;
  }
  if (mid.top.count < 2) {
    mid.top = selectBars(As_min_cont, b, cover, stirrupDiam);
    mid.phi_Mn_top = computePhiMn(mid.top.totalArea, b, d_top, fc, fy, computeBeta1(fc)) / 1e6;
  }
}

// ─── Layout longitudinal de barras ───────────────────────────────────────────
function buildLongitudinalLayout(
  zones: FlexureZoneResult[],
  group: BeamGroup
): LongitudinalLayout {
  const L = group.totalLength;
  const left  = zones[0];
  const mid   = zones[1];
  const right = zones[2];

  // Longitud de desarrollo simplificada: max(600mm, L/8) ← verificar en planos
  const ldExt = Math.min(Math.max(0.6, L / 8), 1.5); // metros

  const topBars: BarRun[] = [];
  const bottomBars: BarRun[] = [];

  // Barras continuas inferiores (2 barras mín en toda la longitud)
  const contBar = mid.bot.bar;
  bottomBars.push({
    bar: contBar, count: 2,
    from: 0, to: L,
    label: `2${barLabel(contBar.number)} corridas`,
  });

  // Barras adicionales inferiores en apoyo izquierdo
  const addBotLeft = left.bot.count - 2;
  if (addBotLeft > 0) {
    bottomBars.push({
      bar: left.bot.bar, count: addBotLeft,
      from: 0, to: left.stationEnd + ldExt,
      label: `${addBotLeft}${barLabel(left.bot.bar.number)} apoyo izq`,
    });
  }

  // Barras adicionales inferiores en centro
  const addBotMid = mid.bot.count - 2;
  if (addBotMid > 0) {
    bottomBars.push({
      bar: mid.bot.bar, count: addBotMid,
      from: Math.max(0, mid.stationStart - ldExt),
      to:   Math.min(L, mid.stationEnd + ldExt),
      label: `${addBotMid}${barLabel(mid.bot.bar.number)} centro`,
    });
  }

  // Barras adicionales inferiores en apoyo derecho
  const addBotRight = right.bot.count - 2;
  if (addBotRight > 0) {
    bottomBars.push({
      bar: right.bot.bar, count: addBotRight,
      from: Math.max(0, right.stationStart - ldExt),
      to: L,
      label: `${addBotRight}${barLabel(right.bot.bar.number)} apoyo der`,
    });
  }

  // Barras superiores en apoyo izquierdo
  topBars.push({
    bar: left.top.bar, count: left.top.count,
    from: 0, to: left.stationEnd + ldExt,
    label: `${left.top.count}${barLabel(left.top.bar.number)} apoyo izq`,
  });

  // Barras superiores continuas (2 mín)
  topBars.push({
    bar: mid.top.bar, count: 2,
    from: 0, to: L,
    label: `2${barLabel(mid.top.bar.number)} corridas`,
  });

  // Barras superiores adicionales en apoyo derecho
  topBars.push({
    bar: right.top.bar, count: right.top.count,
    from: Math.max(0, right.stationStart - ldExt),
    to: L,
    label: `${right.top.count}${barLabel(right.top.bar.number)} apoyo der`,
  });

  return { topBars, bottomBars };
}

// ─── Fórmulas ACI / NSR-10 ───────────────────────────────────────────────────

function computeAsRequired(
  Mu_Nmm: number,  // N-mm
  b: number,       // mm
  d: number,       // mm
  fc: number,      // MPa
  fy: number,      // MPa
  phi: number
): number {
  if (Mu_Nmm <= 0) return 0;
  // As = (0.85*f'c*b/fy) * (d - sqrt(d² - 2*Mu/(0.85*phi*f'c*b)))
  const k = 0.85 * fc * b;
  const disc = d * d - (2 * Mu_Nmm) / (0.85 * phi * fc * b);
  if (disc < 0) return Infinity; // Sección insuficiente
  const As = (k / fy) * (d - Math.sqrt(disc));
  return As > 0 ? As : 0;
}

function computePhiMn(
  As: number,  // mm²
  b: number,   // mm
  d: number,   // mm
  fc: number,  // MPa
  fy: number,  // MPa
  beta1: number
): number {
  // N-mm
  const a = (As * fy) / (0.85 * fc * b);
  // φ = 0.90 fijo para vigas en flexión pura (metodología del ingeniero)
  return 0.90 * As * fy * (d - a / 2);
}

export function computeBeta1(fc: number): number {
  if (fc <= 28) return 0.85;
  return Math.max(0.65, 0.85 - 0.05 * (fc - 28) / 7);
}

// ─── Momento probable Mpr (para diseño a cortante DES) ───────────────────────
// Mpr = As * 1.25*fy * (d - a/2)  con a = As*1.25*fy/(0.85*f'c*b)
export function computeMpr(
  As: number,  // mm²
  b: number,   // mm
  d: number,   // mm
  fc: number,  // MPa
  fy: number   // MPa
): number {
  // N-mm
  const fy_amp = 1.25 * fy;
  const a = (As * fy_amp) / (0.85 * fc * b);
  return As * fy_amp * (d - a / 2);
}

function barLabel(num: number): string {
  return `#${num}`;
}

// ─── Longitud de desarrollo (NSR-10 C.12.2.2) en metros ───────────────────────
//
// Fórmula simplificada C.12.2.2:
//   ld = (fy × ψt × ψe) / (coef × λ × √f'c) × db
// donde
//   coef = 2.1  para barras ≤ #6 (db ≤ 19 mm)
//   coef = 1.7  para barras ≥ #7 (db ≥ 22 mm)
// El factor ψs NO se aplica aquí — ya está implícito en los coeficientes 2.1/1.7.
export function computeDevLength(
  bar: { diameter: number },
  fc: number,   // MPa
  fy: number,   // MPa
  isTop = false // barras en posición superior (ψt=1.3)
): number {
  const db     = bar.diameter;       // mm
  const psi_t  = isTop ? 1.3 : 1.0;  // factor posición (top bars = 1.3)
  const psi_e  = 1.0;                // sin recubrimiento epóxico
  const lambda = 1.0;                // concreto de peso normal
  const coef   = db <= 19 ? 2.1 : 1.7;   // #6 y menores vs #7 y mayores
  const ld_mm  = (fy * psi_t * psi_e) / (coef * lambda * Math.sqrt(fc)) * db;
  return Math.max(0.30, ld_mm / 1000);   // mínimo 300 mm → metros
}
