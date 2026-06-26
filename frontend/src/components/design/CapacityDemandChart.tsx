/**
 * Gráfico: Envolvente de diseño vs Capacidad del refuerzo — Convención estructural
 *
 * CONVENCIÓN DE EJES (estándar estructural colombiano):
 *   Eje Y+ (arriba)  → Momentos NEGATIVOS (M-) → apoyo, tensión en la parte SUPERIOR
 *   Eje Y- (abajo)   → Momentos POSITIVOS (M+) → vano,  tensión en la parte INFERIOR
 *
 * ENVOLVENTE NSR-10 SÍSMICA (C.21.4 DMO / C.21.5 DES):
 *   En apoyos:       φMn+ ≥ |Mu_apoyo-| / (3 DMO · 2 DES)
 *   En todo el vano: |φMn| ≥ max(|Mu-L|, Mu+L, |Mu-R|, Mu+R) / (5 DMO · 4 DES)
 *
 * LECTURA DEL GRÁFICO:
 *   Las líneas de capacidad deben estar FUERA del área de demanda (roja)
 *   Y también fuera de la envolvente mínima NSR-10 (línea naranja punteada)
 */

import {
  ComposedChart, Area, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ReferenceLine, Legend,
  ResponsiveContainer,
} from 'recharts';
import type { BeamDesignApiResult, BarRunResult } from '../../types/index.js';

// ─── Tablas de barras ─────────────────────────────────────────────────────────
const BAR_AREAS: Record<number, number> = {
  2:31.67, 3:71.26, 4:126.68, 5:197.93,
  6:284.86, 7:387.08, 8:506.71, 10:819.35,
};
const BAR_DIAM_MM: Record<number, number> = {
  2:6.35, 3:9.53, 4:12.70, 5:15.88,
  6:19.05, 7:22.22, 8:25.40, 10:32.26,
};

// ─── Área de acero en estación x ─────────────────────────────────────────────
function asAtStation(runs: BarRunResult[], x: number): number {
  return runs
    .filter(r => x >= r.from - 0.02 && x <= r.to + 0.02)
    .reduce((s, r) => s + r.count * (BAR_AREAS[r.barNumber] ?? 284.86), 0);
}

// ─── Capacidad φMn (kN·m) — φ=0.90 fijo | d = h - cover ─────────────────────
// Metodología del ingeniero:
//   d = h - cover  (cover es el recubrimiento al CENTROIDE de la barra)
//   φ = 0.90       (constante para vigas en flexión pura)
function computePhiMn(As: number, bCm: number, hCm: number, _barNum: number,
                       fc: number, fy: number, coverMm = 40): number {
  if (As <= 0 || bCm <= 0 || hCm <= 0) return 0;
  const b = bCm * 10;
  const d = hCm * 10 - coverMm;   // d = h - recubrimiento al centroide
  if (d <= 0) return 0;
  const a = (As * fy) / (0.85 * fc * b);
  if (a <= 0 || a >= d) return 0;
  return Math.max(0, 0.90 * As * fy * (d - a / 2) / 1e6);  // kN·m
}

// ─── Parsear sección ──────────────────────────────────────────────────────────
function parseSec(sec: string) {
  const d = sec.match(/([\d.]+)x([\d.]+)/);
  const f = sec.match(/\((\d+)\s*MPa\)/i);
  return {
    bCm: d ? Math.round(parseFloat(d[1])*100) : 40,
    hCm: d ? Math.round(parseFloat(d[2])*100) : 50,
    fc:  f ? parseInt(f[1]) : 21,
  };
}

// ─── Envolvente mínima NSR-10 — calculada POR VANO ───────────────────────────
//
// Un VANO es el tramo entre las caras de dos apoyos consecutivos.
// Para cada vano, el Mref se calcula con los momentos de SUS PROPIOS APOYOS:
//
//   Mref_i = max( |Mu-_L|, Mu+_L, |Mu-_R|, Mu+_R )
//              donde L = apoyo izquierdo del vano i, R = apoyo derecho del vano i
//
// NSR-10 C.21.4.4.1 (DMO):
//   • En apoyos del vano:   φMn+ ≥ |Mu-apoyo| / 3
//   • En todo el vano:      |φMn| ≥ Mref_i / 5
//
// NSR-10 C.21.5.2.2 (DES):
//   • En apoyos del vano:   φMn+ ≥ |Mu-apoyo| / 2
//   • En todo el vano:      |φMn| ≥ Mref_i / 4
//
function computeNSR10Envelope(result: BeamDesignApiResult, ductility: string): number[] {
  const factorSpan    = ductility === 'DES' ? 4 : 5;
  const factorSupport = ductility === 'DES' ? 2 : 3;

  const sups   = result.supports ?? [];
  const envPts = result.envelopePoints;
  if (sups.length < 2 || envPts.length === 0) return envPts.map(() => 0);

  // ── Interpolador: momentos (|Mu-|, Mu+) en una estación x ─────────────────
  const getMomentsAt = (x: number): { neg: number; pos: number } => {
    const sorted = [...envPts].sort((a, b) => a.stationGlobal - b.stationGlobal);
    // Buscar los dos puntos más cercanos e interpolar
    let lo = sorted[0], hi = sorted[sorted.length - 1];
    for (let i = 0; i < sorted.length - 1; i++) {
      if (sorted[i].stationGlobal <= x && sorted[i+1].stationGlobal >= x) {
        lo = sorted[i]; hi = sorted[i+1]; break;
      }
    }
    const t = lo.stationGlobal === hi.stationGlobal ? 0
      : (x - lo.stationGlobal) / (hi.stationGlobal - lo.stationGlobal);
    return {
      neg: Math.abs(lo.minM3 + t * (hi.minM3 - lo.minM3)),  // |Mu-| interpolado
      pos:          lo.maxM3 + t * (hi.maxM3 - lo.maxM3),    // Mu+  interpolado
    };
  };

  // ── Calcular mínimos NSR-10 para cada vano ─────────────────────────────────
  interface VanoMin {
    xL: number; xR: number;     // caras del vano
    mmin: number;               // mínimo en toda la longitud del vano
    mmin_supL: number;          // mínimo adicional en cara izquierda (Mu-_L / factor)
    mmin_supR: number;          // mínimo adicional en cara derecha   (Mu-_R / factor)
  }
  const vanos: VanoMin[] = [];

  for (let i = 0; i < sups.length - 1; i++) {
    const xL = sups[i].position   + sups[i].width;    // cara der. del apoyo i
    const xR = sups[i+1].position;                     // cara izq. del apoyo i+1
    if (xR <= xL + 0.05) continue;

    const mL = getMomentsAt(xL);
    const mR = getMomentsAt(xR);

    // Momento de referencia del vano = máximo de los cuatro momentos en sus apoyos
    const Mref = Math.max(mL.neg, mL.pos, mR.neg, mR.pos);

    vanos.push({
      xL,
      xR,
      mmin:      Mref    / factorSpan,      // aplica en todo el vano
      mmin_supL: mL.neg  / factorSupport,   // adicional en apoyo izquierdo
      mmin_supR: mR.neg  / factorSupport,   // adicional en apoyo derecho
    });
  }

  if (vanos.length === 0) return envPts.map(() => 0);

  // ── Asignar mínimo NSR-10 a cada punto de la envolvente ───────────────────
  return envPts.map(pt => {
    const x = pt.stationGlobal;

    // Encontrar el vano al que pertenece este punto
    for (const v of vanos) {
      if (x >= v.xL - 0.05 && x <= v.xR + 0.05) {
        const spanLen = v.xR - v.xL;
        const zoneW   = Math.min(spanLen * 0.18, 0.5); // zona de apoyo: 18% del vano o 0.5m

        // En zona del apoyo izquierdo → mínimo mayor (suma el req. de apoyo)
        if (x <= v.xL + zoneW) return Math.max(v.mmin, v.mmin_supL);
        // En zona del apoyo derecho → idem
        if (x >= v.xR - zoneW) return Math.max(v.mmin, v.mmin_supR);
        // En la zona central del vano → mínimo de vano
        return v.mmin;
      }
    }

    // Punto en zona de columna (entre vanos) o fuera de rango
    // → usar el mayor mínimo de los vanos adyacentes
    if (x < vanos[0].xL) return Math.max(vanos[0].mmin, vanos[0].mmin_supL);
    if (x > vanos[vanos.length-1].xR) {
      const last = vanos[vanos.length-1];
      return Math.max(last.mmin, last.mmin_supR);
    }
    // Entre dos vanos (zona de columna interior)
    for (let i = 0; i < vanos.length - 1; i++) {
      if (x > vanos[i].xR && x < vanos[i+1].xL) {
        return Math.max(
          Math.max(vanos[i].mmin, vanos[i].mmin_supR),
          Math.max(vanos[i+1].mmin, vanos[i+1].mmin_supL)
        );
      }
    }
    return 0;
  });
}

// ─── Tooltip ──────────────────────────────────────────────────────────────────
interface Payload { name: string; value: number; color: string; dataKey: string }
function CustomTooltip({ active, payload, label }:
  { active?: boolean; payload?: Payload[]; label?: number }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-brand-border rounded-lg shadow-lg px-3 py-2 text-xs min-w-[210px]">
      <p className="font-bold text-brand-dark mb-2">x = {Number(label).toFixed(2)} m</p>
      {payload.filter(p => Math.abs(p.value) > 0.5).map((p) => (
        <div key={p.dataKey} className="flex justify-between gap-4" style={{ color: p.color }}>
          <span>{p.name}</span>
          <span className="font-mono font-semibold">{Math.abs(p.value).toFixed(1)} kN·m</span>
        </div>
      ))}
    </div>
  );
}

// ─── Labels del eje Y ────────────────────────────────────────────────────────
function yTickFormatter(v: number) {
  return v === 0 ? '0' : `${Math.abs(v)}`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENTE PRINCIPAL
// ═══════════════════════════════════════════════════════════════════════════════
interface Props { result: BeamDesignApiResult; ductility?: string }

export function CapacityDemandChart({ result, ductility = 'DES' }: Props) {
  const { bCm, hCm, fc } = parseSec(result.section ?? '');
  const fy = 420;

  const topBarNum = result.longitudinalLayout.topBars.find(r => r.count > 0)?.barNumber ?? 6;
  const botBarNum = result.longitudinalLayout.bottomBars.find(r => r.count > 0)?.barNumber ?? 6;

  if (bCm <= 0 || hCm <= 0 || !result.envelopePoints?.length) return null;

  // ── Mínimos NSR-10 por vano (valor plano de referencia) ──────────────────
  const nsr10MinValues = computeNSR10Envelope(result, ductility);

  // ── Datos del gráfico con EJES INVERTIDOS ─────────────────────────────────
  //
  //   CONVENCIÓN: Y+ (arriba) = M- (apoyos) | Y- (abajo) = M+ (vano)
  //
  //   ENVOLVENTE NSR-10 = max(demanda_en_x, Mmin_del_vano)
  //   → Sigue la demanda donde es mayor, se queda en el mínimo donde la demanda
  //     es menor. El acero debe tener capacidad ≥ esta envolvente combinada.
  //
  const data = result.envelopePoints.map((pt, i) => {
    const x       = pt.stationGlobal;
    const As_sup  = asAtStation(result.longitudinalLayout.topBars,    x);
    const As_inf  = asAtStation(result.longitudinalLayout.bottomBars, x);
    const cap_sup = computePhiMn(As_sup, bCm, hCm, topBarNum, fc, fy);
    const cap_inf = computePhiMn(As_inf, bCm, hCm, botBarNum, fc, fy);

    const nsr10_min = nsr10MinValues[i] ?? 0;

    // Envolvente NSR-10 combinada: max(demanda_en_x, mínimo_del_vano)
    // Para M- (zona superior): toma el mayor entre |Mu-| y Mmin
    const env_neg = Math.max(Math.abs(pt.minM3), nsr10_min);
    // Para M+ (zona inferior): toma el mayor entre Mu+ y Mmin
    const env_pos = Math.max(pt.maxM3, nsr10_min);

    return {
      x:         +x.toFixed(3),
      // ── Demanda pura del análisis (área roja) ──
      dem_neg:   +Math.abs(pt.minM3).toFixed(2),  // |Mu-| → Y+ (arriba)
      dem_pos:   +(-pt.maxM3).toFixed(2),          // -Mu+  → Y- (abajo)
      // ── Envolvente NSR-10 combinada (línea naranja) ──
      // Sigue la demanda donde es mayor, Mmin donde la demanda es menor
      env_neg:   +env_neg.toFixed(2),              // Y+ (arriba)
      env_pos:   +(-env_pos).toFixed(2),           // Y- (abajo)
      // ── Capacidad del refuerzo propuesto (líneas azul y verde) ──
      cap_sup:   +cap_sup.toFixed(2),              // top bars → Y+ (arriba)
      cap_inf:   +(-cap_inf).toFixed(2),           // bot bars → Y- (abajo)
    };
  });

  // ── Rango Y dinámico — toma el máximo entre demanda, envolvente y capacidad
  const allPos = data.map(d => Math.max(d.dem_neg, d.env_neg, d.cap_sup));
  const allNeg = data.map(d => Math.min(d.dem_pos, d.env_pos, d.cap_inf));
  const yMax   = Math.ceil(Math.max(0, ...allPos) * 1.20 / 50) * 50 || 300;
  const yMin   = Math.floor(Math.min(0, ...allNeg) * 1.20 / 50) * 50 || -300;

  // ── Verificar cumplimiento — valor admisible φMn/Mu ≥ 0.90 ──────────────
  const ADMISIBLE = 0.90;
  // M- (Y+): cap_sup / env_neg >= 0.90
  const defNeg = data.some(d => d.env_neg > 1 && d.cap_sup < d.env_neg * ADMISIBLE);
  // M+ (Y-): |cap_inf| / env_pos >= 0.90  (valores ya negativos)
  const defPos = data.some(d => d.env_pos < -1 && d.cap_inf > d.env_pos * ADMISIBLE);

  const factorSupport = ductility === 'DES' ? 2 : 3;
  const factorSpan    = ductility === 'DES' ? 4 : 5;

  return (
    <div className="space-y-3">

      {/* Encabezado */}
      <div className="flex items-start justify-between flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="text-sm font-semibold text-brand-dark">
              Envolvente vs Capacidad
            </h4>
            {/* Badge de ductilidad — color diferente por nivel */}
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
              ductility === 'DES'
                ? 'bg-red-100 text-red-700 border border-red-300'
                : 'bg-green-100 text-green-700 border border-green-300'
            }`}>
              NSR-10 {ductility}
              {ductility === 'DES' ? ' — Alta Disipación' : ' — Disipación Moderada'}
            </span>
          </div>
          <p className="text-xs text-brand-mid mt-0.5">
            {bCm}×{hCm}cm · f'c={fc}MPa · fy=420MPa
            <span className="ml-2 font-medium text-orange-600">
              — Env. NSR-10: apoyos ÷{factorSupport} · vano ÷{factorSpan}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {!defNeg
            ? <span className="badge-ok text-xs">✓ M- cubierto</span>
            : <span className="badge-error text-xs">✗ M- insuficiente</span>}
          {!defPos
            ? <span className="badge-ok text-xs">✓ M+ cubierto</span>
            : <span className="badge-error text-xs">✗ M+ insuficiente</span>}
          {!defNeg && !defPos
            ? <span className="badge-ok text-xs">✓ NSR-10 OK</span>
            : <span className="badge-warn text-xs">⚠ Revisar sección</span>}
        </div>
      </div>

      {/* Leyenda */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs bg-brand-light rounded-lg px-3 py-2">
        <div className="font-semibold text-brand-dark col-span-2 mb-0.5">
          Ejes: Y↑ = M- (apoyos) · Y↓ = M+ (vano)
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-3 bg-red-200 border border-red-400 rounded" />
          <span className="text-brand-mid">Demanda Mu análisis</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-0.5 bg-orange-500" style={{ borderTop:'2px dashed #F97316' }} />
          <span className="text-brand-mid">Envolvente NSR-10 = max(Mu, Mmin_vano)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-0.5 bg-blue-700" />
          <span className="text-brand-mid">φMn↑ acero superior — debe superar la naranja</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-6 h-0.5 bg-green-700" />
          <span className="text-brand-mid">φMn↓ acero inferior — debe superar la naranja</span>
        </div>
      </div>

      {/* Gráfico */}
      <ResponsiveContainer width="100%" height={340}>
        <ComposedChart data={data} margin={{ top: 8, right: 20, left: 15, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
          <XAxis
            dataKey="x"
            tickFormatter={v => `${Number(v).toFixed(1)}m`}
            tick={{ fontSize: 10 }}
            label={{ value: 'Posición a lo largo de la viga (m)',
                     position: 'insideBottomRight', offset: -8,
                     fontSize: 10, fill: '#6B7280' }}
          />
          <YAxis
            domain={[yMin, yMax]}
            tick={{ fontSize: 10 }}
            tickFormatter={yTickFormatter}
            label={{ value: '|Mu| y |φMn| (kN·m)',
                     angle: -90, position: 'insideLeft',
                     fontSize: 10, fill: '#6B7280', dx: -8 }}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
          <ReferenceLine y={0} stroke="#1F2937" strokeWidth={2} />

          {/* Anotaciones de ejes */}
          <ReferenceLine
            y={yMax * 0.92} x={data[data.length > 2 ? 2 : 0]?.x}
            label={{ value: 'M- (apoyos) ↑', position: 'right',
                     fontSize: 9, fill: '#6B7280' }}
            stroke="transparent"
          />

          {/* ── Demanda pura del análisis (área roja, referencia) ─────────── */}
          <Area type="monotone" dataKey="dem_neg"
            fill="#FEE2E2" fillOpacity={0.50}
            stroke="#F87171" strokeWidth={1}
            name="Mu- análisis" legendType="square"
          />
          <Area type="monotone" dataKey="dem_pos"
            fill="#FEE2E2" fillOpacity={0.50}
            stroke="#F87171" strokeWidth={1}
            name="Mu+ análisis" legendType="square"
          />

          {/* ── Envolvente NSR-10 combinada: max(demanda, Mmin_vano) ─────── */}
          {/* Esta es la LÍNEA QUE MANDA: la capacidad debe superarla SIEMPRE  */}
          {/* Sigue la demanda donde es mayor, va al mínimo donde la demanda   */}
          {/* es menor → NO es horizontal sino que varía con la demanda        */}
          <Line type="monotone" dataKey="env_neg"
            stroke="#EA580C" strokeWidth={2.5} strokeDasharray="7 3"
            dot={false} name={`Env. NSR-10 M- (÷${factorSpan} vano, ÷${factorSupport} apoyo)`}
          />
          <Line type="monotone" dataKey="env_pos"
            stroke="#EA580C" strokeWidth={2.5} strokeDasharray="7 3"
            dot={false} legendType="none"
          />

          {/* ── Capacidad acero superior — debe superar env_neg ─────────── */}
          <Line type="monotone" dataKey="cap_sup"
            stroke="#1D4ED8" strokeWidth={3}
            dot={false} name="φMn↑ acero superior"
          />

          {/* ── Capacidad acero inferior — debe superar env_pos (en magn.) ─ */}
          <Line type="monotone" dataKey="cap_inf"
            stroke="#15803D" strokeWidth={3}
            dot={false} name="φMn↓ acero inferior"
          />
        </ComposedChart>
      </ResponsiveContainer>

      {/* Resultado de la verificación */}
      <div className={`rounded-lg px-4 py-3 border text-xs ${
        !defNeg && !defPos
          ? 'bg-green-50 border-green-300 text-green-800'
          : 'bg-red-50 border-red-300 text-red-800'}`}>
        <p className="font-bold mb-1">
          {!defNeg && !defPos
            ? '✓ Diseño cumple — φMn/Mu ≥ 0.90 en toda la viga (valor admisible NSR-10)'
            : '✗ φMn/Mu < 0.90 en alguna zona — ajustar sección o refuerzo'}
        </p>
        <p>
          M− (apoyo sup): {!defNeg ? '✓ φMn↑/Mu ≥ 0.90'
                                   : '✗ φMn↑/Mu < 0.90 — capacidad insuficiente'}
        </p>
        <p>
          M+ (campo inf): {!defPos ? '✓ φMn↓/Mu ≥ 0.90'
                                   : '✗ φMn↓/Mu < 0.90 — capacidad insuficiente'}
        </p>
      </div>

      {/* Explicación NSR-10 */}
      <div className="text-xs text-orange-700 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
        <span className="font-bold">
          NSR-10 {ductility} C.21.{ductility==='DES'?'5.2.2':'4.4.1'} — Envolvente por vano:
        </span>{' '}
        Para cada vano: Mref = max(|Mu-L|, Mu+L, |Mu-R|, Mu+R).
        Mínimo en toda la longitud del vano = Mref÷{factorSpan}.
        Mínimo en cara de apoyo = |Mu-apoyo|÷{factorSupport}.
        La <span className="font-bold">línea naranja punteada</span> es el máximo entre la
        demanda real y el mínimo NSR-10: sigue la demanda donde es mayor,
        queda en el piso mínimo donde la demanda es menor.
        Las líneas azul y verde deben estar <span className="font-bold">siempre afuera</span> de la naranja.
      </div>
    </div>
  );
}
