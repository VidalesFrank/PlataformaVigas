import type {
  BeamGroup, BeamSection, ProjectConfig,
  FlexureZoneResult, ShearDesignResult, StirrupZone
} from '../types/index.js';
import type { EnvelopePoint } from '../types/index.js';
import { REBAR } from './rebar.js';
import { computeMpr } from './flexure.js';
import { getZoneExtremes } from './envelope.js';

const phi_shear = 0.75; // NSR-10 C.9.3.2.3

// ─── Diseño a cortante NSR-10 ─────────────────────────────────────────────────
export function designShear(
  group: BeamGroup,
  envelope: EnvelopePoint[],
  flexZones: FlexureZoneResult[],
  config: ProjectConfig
): { result: ShearDesignResult; Mpr_left: number; Mpr_right: number } {
  const sec = group.section;
  const L = group.totalLength;
  const { fy, fys, cover, ductility } = config;
  const stirrupDiam = 9.53; // #3
  const b  = sec.width * 1000;  // mm
  const h  = sec.depth * 1000;  // mm
  const fc = sec.fc;             // MPa

  // d efectivo: d = h - cover (recubrimiento al centroide, metodología del ingeniero)
  const d = h - cover; // mm

  // ─── Longitud de confinamiento lo ────────────────────────────────────────
  //
  // DES (NSR-10 C.21.5.3.1):  lo ≥ max(2h, Ln/6, 450mm)
  //   → Lo más restrictivo: puede gobernar Ln/6 en vigas largas
  //
  // DMO (NSR-10 C.21.4.4.2):  lo ≥ 2h  (solo el doble del peralte)
  //   → Zona confinada con s ≤ d/4 (no se aplican Ln/6 ni 450mm mínimo)
  //
  let lo: number;
  if (ductility === 'DES') {
    lo = Math.max(2 * h, (L * 1000) / 6, 450) / 1000; // metros
  } else {
    // DMO: zona confinada = 2H solamente
    lo = (2 * h) / 1000; // metros (2 × peralte real)
  }
  lo = Math.min(lo, L / 2); // no puede superar la mitad de la viga

  // ─── Momentos probables (DES) ─────────────────────────────────────────────
  const leftZone  = flexZones[0];
  const rightZone = flexZones[2];

  const As_top_left  = leftZone.top.totalArea;
  const As_bot_left  = leftZone.bot.totalArea;
  const As_top_right = rightZone.top.totalArea;
  const As_bot_right = rightZone.bot.totalArea;

  // Mpr = capacidad probable con 1.25*fy (N-mm → kN-m)
  const Mpr_top_left  = computeMpr(As_top_left,  b, d, fc, fy) / 1e6;
  const Mpr_bot_left  = computeMpr(As_bot_left,  b, d, fc, fy) / 1e6;
  const Mpr_top_right = computeMpr(As_top_right, b, d, fc, fy) / 1e6;
  const Mpr_bot_right = computeMpr(As_bot_right, b, d, fc, fy) / 1e6;

  const Mpr_left  = Math.max(Mpr_top_left,  Mpr_bot_left);
  const Mpr_right = Math.max(Mpr_top_right, Mpr_bot_right);

  // ─── Cortante de diseño (DES: NSR-10 C.21.5.4.1) ─────────────────────────
  // Ve = (Mpr_izq + Mpr_der) / Ln  + Vu_grav (simplificado: usar máx de la envolvente)
  const Ln = L; // metros (longitud libre aprox)
  const Ve_capacity = (Mpr_left + Mpr_right) / Ln; // kN

  const extremesLeft  = getZoneExtremes(envelope, 0,          lo);
  const extremesMid   = getZoneExtremes(envelope, lo,         L - lo);
  const extremesRight = getZoneExtremes(envelope, L - lo,     L);

  const Vu_left  = Math.max(Math.abs(extremesLeft.maxV2),  extremesLeft.maxV2);
  const Vu_mid   = Math.max(Math.abs(extremesMid.maxV2),   extremesMid.maxV2);
  const Vu_right = Math.max(Math.abs(extremesRight.maxV2), extremesRight.maxV2);

  // Para DES, cortante de diseño es el mayor entre Ve_capacidad y Vu_envolvente
  const Vu_design_left  = ductility === 'DES' ? Math.max(Ve_capacity, Vu_left)  : Vu_left;
  const Vu_design_right = ductility === 'DES' ? Math.max(Ve_capacity, Vu_right) : Vu_right;
  const Vu_design_mid   = Vu_mid;

  // ─── Vc (contribución del concreto) ──────────────────────────────────────
  // DES C.21.5.4.2: Vc = 0 si la fuerza sísmica > 50% del total Y Pu/Ag*f'c < 0.05
  // Simplificación conservadora para DES: Vc = 0 en zonas confinadas
  // Para DMO: Vc = 0.17*λ*√f'c*b*d (λ=1 concreto normal)
  const Vc_base = (0.17 * Math.sqrt(fc) * b * d) / 1000; // kN

  const Vc_confined = ductility === 'DES' ? 0 : Vc_base;
  const Vc_mid      = Vc_base;

  // ─── Diseño de estribos ───────────────────────────────────────────────────
  const legs = 2; // número de ramas (estándar)

  const leftZoneResult  = designStirrupZone('Confinamiento Izquierdo', 0,       lo,    Vu_design_left,  Ve_capacity, Vc_confined, b, d, fys, legs, sec, ductility, flexZones[0]);
  const midZoneResult   = designStirrupZone('Zona Central',            lo,      L-lo,  Vu_design_mid,   Ve_capacity, Vc_mid,      b, d, fys, legs, sec, ductility, flexZones[1]);
  const rightZoneResult = designStirrupZone('Confinamiento Derecho',   L-lo,    L,     Vu_design_right, Ve_capacity, Vc_confined, b, d, fys, legs, sec, ductility, flexZones[2]);

  return {
    result: {
      confinedLength: lo,
      zones: [leftZoneResult, midZoneResult, rightZoneResult],
    },
    Mpr_left,
    Mpr_right,
  };
}

// ─── Diseño de estribos para una zona ─────────────────────────────────────────
function designStirrupZone(
  label: string,
  from: number,
  to: number,
  Vu: number,          // kN cortante de diseño
  Ve: number,          // kN cortante de capacidad
  Vc: number,          // kN contribución concreto
  b: number,           // mm
  d: number,           // mm
  fys: number,         // MPa
  legs: number,
  sec: BeamSection,
  ductility: string,
  flexZone: FlexureZoneResult
): StirrupZone {
  const h = sec.depth * 1000; // mm
  const warnings: string[] = [];

  // Vs requerido
  const Vs_req = Math.max(0, Vu / phi_shear - Vc); // kN

  // Seleccionar el estribo más económico probando #3 y #4
  // Para cada candidato: s = Av * fys * d / (Vs_req * 1000) [mm]
  const STIRRUP_CANDIDATES = REBAR.filter(b => [3, 4].includes(b.number));
  let bar = STIRRUP_CANDIDATES[0]; // fallback #3
  let s_req = 1000; // mm, si no hay Vs_req

  if (Vs_req > 0) {
    for (const candidate of STIRRUP_CANDIDATES) {
      const Av_cand = candidate.area * legs;
      const s_cand  = (Av_cand * fys * d) / (Vs_req * 1000); // mm
      if (s_cand >= 50) { // al menos 50mm de espaciado mínimo práctico
        bar = candidate;
        s_req = s_cand;
        break; // elegir el más pequeño que cumpla
      }
    }
    // Si #3 y #4 dan espaciados impracticables, usar el último candidato
    if (s_req < 50) {
      bar = STIRRUP_CANDIDATES[STIRRUP_CANDIDATES.length - 1];
      s_req = (bar.area * legs * fys * d) / (Vs_req * 1000);
    }
  } else {
    s_req = 1000; // sin requisito de resistencia
  }

  const Av  = bar.area * legs; // mm²

  // Espaciado máximo por ductilidad
  const db_long = flexZone.top.bar.diameter; // diámetro barra longitudinal
  const db_est  = bar.diameter;

  let s_max: number;
  if (label.includes('Confinamiento')) {
    if (ductility === 'DES') {
      // NSR-10 C.21.5.3.2: min(d/4, 6*db_long, 150mm)
      s_max = Math.min(d / 4, 6 * db_long, 150);
    } else {
      // NSR-10 C.21.4.4.2: min(d/4, 8*db_long, 24*db_est, 300mm)
      s_max = Math.min(d / 4, 8 * db_long, 24 * db_est, 300);
    }
  } else {
    // Zona no confinada: min(d/2, 300mm) — NSR-10 C.9.7.6.2.2
    s_max = Math.min(d / 2, 300);
  }

  // Verificar As mínimo de transversal: NSR-10 C.9.6.3.4
  // Av_min = max(0.062*√f'c*bw*s/fyt, 0.35*bw*s/fyt)
  // Reordenando en función de s:
  // s ≤ Av*fyt / max(0.062*√f'c*bw, 0.35*bw)
  const denomMin = Math.max(0.062 * Math.sqrt(sec.fc) * b, 0.35 * b);
  const s_min_As = (Av * fys) / denomMin;
  s_max = Math.min(s_max, s_min_As);

  // Espaciado de diseño (menor de los límites, redondeado al cm inferior)
  const s_design_mm = Math.floor(Math.min(s_req, s_max) / 10) * 10; // múltiplos de 10mm
  const s_cm = s_design_mm / 10;

  // Verificar capacidad real
  const Vs_real = (Av * fys * d) / (s_design_mm * 1000); // kN
  const phi_Vn  = phi_shear * (Vc + Vs_real);

  const ok = phi_Vn >= Vu;
  if (!ok) warnings.push(`φVn = ${phi_Vn.toFixed(1)} kN < Vu = ${Vu.toFixed(1)} kN`);
  if (s_cm > s_max / 10) warnings.push(`Espaciado ${s_cm}cm excede máximo ${(s_max/10).toFixed(1)}cm`);

  return {
    label,
    from,
    to,
    Vu,
    Ve,
    Vc,
    Vs_req,
    bar,
    legs,
    Av,
    spacing: s_cm,
    spacingMax: Math.floor(s_max / 10),
    phi_Vn,
    ok,
    warnings,
  };
}
