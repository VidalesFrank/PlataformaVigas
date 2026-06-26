/**
 * Diagrama de momentos crudo — solo para validar los datos que llegan de ETABS.
 * Muestra maxM3 (envolvente positiva) y minM3 (envolvente negativa) estación a estación.
 * Sin zonas de diseño, sin NSR-10, sin acero — solo la demanda real.
 */
import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Legend,
} from 'recharts';
import type { BeamDesignApiResult, EnvelopePoint } from '../../types/index.js';

interface Props {
  result: BeamDesignApiResult;
}

interface TooltipPayload {
  name: string;
  value: number;
  color: string;
  dataKey: string;
}

function CustomTooltip({ active, payload, label }: {
  active?: boolean; payload?: TooltipPayload[]; label?: number;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-brand-border rounded-lg shadow-lg px-3 py-2 text-xs min-w-[180px]">
      <p className="font-bold text-brand-dark mb-1">x = {Number(label).toFixed(3)} m</p>
      {payload.map(p => (
        <div key={p.dataKey} className="flex justify-between gap-3" style={{ color: p.color }}>
          <span>{p.name}</span>
          <span className="font-mono font-bold">{p.value.toFixed(2)} kN·m</span>
        </div>
      ))}
    </div>
  );
}

function yTickFmt(v: number) {
  return `${v}`;
}

export function MomentValidationChart({ result }: Props) {
  const pts: EnvelopePoint[] = result.envelopePoints ?? [];
  if (pts.length === 0) {
    return (
      <div className="text-center py-8 text-brand-mid text-sm">
        Sin datos de envolvente — ejecute el diseño primero
      </div>
    );
  }

  // Convención estructural: eje Y invertido (reversed) en Recharts
  //   Mu- negativos (-262) → suben (arriba del cero) con su signo real
  //   Mu+ positivos (+160) → bajan (abajo del cero) con su signo real
  const data = pts.map(p => ({
    x:      +p.stationGlobal.toFixed(3),
    Mu_neg: +p.minM3.toFixed(2),   // valor real negativo, e.g. -262
    Mu_pos: +p.maxM3.toFixed(2),   // valor real positivo, e.g. +160
  }));

  // Con reversed en YAxis: domain=[negMin, posMax]
  // negMin (más negativo) queda ARRIBA · posMax (más positivo) queda ABAJO
  const allPts  = pts.flatMap(p => [p.maxM3, p.minM3]);
  const posMax  = Math.max(0, ...allPts);
  const negMin  = Math.min(0, ...allPts);
  const padPos  = posMax * 0.15 || 50;
  const padNeg  = Math.abs(negMin) * 0.15 || 50;
  const yTop    = Math.floor((negMin - padNeg) / 50) * 50;   // más negativo → arriba
  const yBottom = Math.ceil((posMax + padPos) / 50) * 50;   // más positivo → abajo

  const absMaxPos = posMax;
  const absMaxNeg = Math.abs(negMin);
  const nStations = data.length;

  return (
    <div className="space-y-3">
      {/* Encabezado con estadísticas */}
      <div className="flex flex-wrap gap-4 text-xs bg-brand-light rounded-lg px-3 py-2">
        <div>
          <span className="text-brand-mid">Estaciones:</span>
          <span className="font-mono font-bold ml-1 text-brand-dark">{nStations}</span>
        </div>
        <div>
          <span className="text-brand-mid">Longitud total:</span>
          <span className="font-mono font-bold ml-1 text-brand-dark">{result.totalLength.toFixed(2)} m</span>
        </div>
        <div>
          <span className="text-brand-mid">Mu+ máx:</span>
          <span className="font-mono font-bold ml-1 text-blue-700">+{absMaxPos.toFixed(1)} kN·m</span>
        </div>
        <div>
          <span className="text-brand-mid">Mu- máx:</span>
          <span className="font-mono font-bold ml-1 text-red-700">{absMaxNeg.toFixed(1)} kN·m</span>
        </div>
        <div>
          <span className="text-brand-mid">Sección:</span>
          <span className="font-mono font-bold ml-1 text-brand-dark">{result.section?.split('_(')[0]}</span>
        </div>
      </div>

      {/* Tabla de valores por estación — con valores reales de ETABS */}
      <div className="overflow-x-auto rounded-lg border border-brand-border">
        <table className="w-full text-xs font-mono">
          <thead>
            <tr className="table-header">
              <th className="px-3 py-2 text-left">x (m)</th>
              <th className="px-3 py-2 text-right text-blue-700">Mu+ campo (kN·m) ↓</th>
              <th className="px-3 py-2 text-right text-red-700">Mu− apoyo (kN·m) ↑</th>
            </tr>
          </thead>
          <tbody>
            {pts.map((p, i) => {
              const muPos = p.maxM3;
              const muNeg = p.minM3;
              return (
                <tr key={i} className={`border-t border-brand-border ${i % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                  <td className="px-3 py-1.5 text-brand-dark">{p.stationGlobal.toFixed(3)}</td>
                  <td className={`px-3 py-1.5 text-right font-bold ${muPos > 0.5 ? 'text-blue-700' : 'text-brand-mid'}`}>
                    {muPos > 0 ? `+${muPos.toFixed(2)}` : muPos.toFixed(2)}
                  </td>
                  <td className={`px-3 py-1.5 text-right font-bold ${muNeg < -0.5 ? 'text-red-700' : 'text-brand-mid'}`}>
                    {muNeg.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Diagrama de curva */}
      <ResponsiveContainer width="100%" height={320}>
        <ComposedChart data={data} margin={{ top: 10, right: 20, left: 20, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
          <XAxis
            dataKey="x"
            tickFormatter={v => `${Number(v).toFixed(1)}m`}
            tick={{ fontSize: 10 }}
            label={{ value: 'Posición a lo largo de la viga (m)',
                     position: 'insideBottomRight', offset: -5, fontSize: 10, fill: '#6B7280' }}
          />
          <YAxis
            reversed                          // negativos suben, positivos bajan
            domain={[yTop, yBottom]}           // [más negativo arriba, más positivo abajo]
            tick={{ fontSize: 10 }}
            tickFormatter={v => `${v}`}        // muestra el valor real con su signo
            label={{ value: 'M (kN·m)', angle: -90,
                     position: 'insideLeft', fontSize: 10, fill: '#6B7280', dx: -5 }}
          />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
          <ReferenceLine y={0} stroke="#374151" strokeWidth={2}
            label={{ value: 'Mu- ↑  /  Mu+ ↓', position: 'insideTopRight',
                     fontSize: 9, fill: '#6B7280' }} />

          {/* Mu- apoyo: valores negativos, aparecen arriba por eje reversed */}
          <Line
            type="monotone" dataKey="Mu_neg"
            stroke="#DC2626" strokeWidth={2.5}
            dot={false} name="Mu− (apoyo, negativo → ↑)"
          />

          {/* Mu+ campo: valores positivos, aparecen abajo por eje reversed */}
          <Line
            type="monotone" dataKey="Mu_pos"
            stroke="#1D4ED8" strokeWidth={2.5}
            dot={false} name="Mu+ (campo, positivo → ↓)"
          />
        </ComposedChart>
      </ResponsiveContainer>

      <p className="text-xs text-brand-mid">
        Eje Y invertido — convención estructural: <span className="text-red-600 font-semibold">Mu− negativo sube</span> (apoyo, tensión superior) ·
        <span className="text-blue-600 font-semibold"> Mu+ positivo baja</span> (campo, tensión inferior).
        Valores con signo real de ETABS.
      </p>
    </div>
  );
}
