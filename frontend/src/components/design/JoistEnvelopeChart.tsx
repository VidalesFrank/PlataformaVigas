import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ReferenceLine, ResponsiveContainer, Legend,
} from 'recharts';
import type { EnvelopePoint } from '../../types/joist.js';

interface Props {
  envelopePoints: EnvelopePoint[];
  totalLength:    number;
  section:        string;
}

interface TooltipPayload { name: string; value: number; color: string; dataKey: string }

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
          <span className="font-mono font-bold">{p.value.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

export function JoistEnvelopeChart({ envelopePoints, totalLength, section }: Props) {
  const pts = envelopePoints ?? [];
  if (pts.length === 0) {
    return (
      <div className="text-center py-8 text-brand-mid text-sm">
        Sin datos de envolvente
      </div>
    );
  }

  const momentData = pts.map(p => ({
    x:      +p.stationGlobal.toFixed(3),
    Mu_neg: +p.minM3.toFixed(2),
    Mu_pos: +p.maxM3.toFixed(2),
  }));

  const shearData = pts.map(p => ({
    x:      +p.stationGlobal.toFixed(3),
    Vu_pos: +p.maxV2.toFixed(2),
    Vu_neg: +p.minV2.toFixed(2),
  }));

  const allM   = pts.flatMap(p => [p.maxM3, p.minM3]);
  const posMaxM = Math.max(0, ...allM);
  const negMinM = Math.min(0, ...allM);
  const padM   = (Math.abs(negMinM) + posMaxM) * 0.12 || 10;
  const yMTop  = Math.floor((negMinM - padM) / 10) * 10;
  const yMBot  = Math.ceil((posMaxM  + padM) / 10) * 10;

  const allV   = pts.flatMap(p => [p.maxV2, p.minV2]);
  const vMax   = Math.max(0, ...allV);
  const vMin   = Math.min(0, ...allV);
  const padV   = (vMax - vMin) * 0.12 || 5;

  return (
    <div className="space-y-4">
      {/* Estadísticas */}
      <div className="flex flex-wrap gap-4 text-xs bg-brand-light rounded-lg px-3 py-2">
        <div>
          <span className="text-brand-mid">Sección:</span>
          <span className="font-mono font-bold ml-1 text-brand-dark">{section} cm</span>
        </div>
        <div>
          <span className="text-brand-mid">L:</span>
          <span className="font-mono font-bold ml-1 text-brand-dark">{totalLength.toFixed(2)} m</span>
        </div>
        <div>
          <span className="text-brand-mid">Mu+ máx:</span>
          <span className="font-mono font-bold ml-1 text-blue-700">+{posMaxM.toFixed(1)} kN·m</span>
        </div>
        <div>
          <span className="text-brand-mid">Mu- máx:</span>
          <span className="font-mono font-bold ml-1 text-red-700">{Math.abs(negMinM).toFixed(1)} kN·m</span>
        </div>
        <div>
          <span className="text-brand-mid">Vu máx:</span>
          <span className="font-mono font-bold ml-1 text-orange-700">{vMax.toFixed(1)} kN</span>
        </div>
      </div>

      {/* Diagrama de momentos */}
      <p className="text-xs font-semibold text-brand-mid uppercase tracking-wide">
        Envolvente de momentos
        <span className="ml-2 font-normal normal-case text-brand-mid">
          (Eje Y invertido — Mu- sube, Mu+ baja)
        </span>
      </p>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={momentData} margin={{ top: 8, right: 16, left: 16, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
          <XAxis dataKey="x"
            tickFormatter={v => `${Number(v).toFixed(1)}m`}
            tick={{ fontSize: 10 }}
            label={{ value: 'x (m)', position: 'insideBottomRight', offset: -4, fontSize: 9, fill: '#6B7280' }} />
          <YAxis reversed domain={[yMTop, yMBot]} tick={{ fontSize: 10 }}
            label={{ value: 'M (kN·m)', angle: -90, position: 'insideLeft', fontSize: 9, fill: '#6B7280', dx: -4 }} />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4 }} />
          <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />
          <Line type="monotone" dataKey="Mu_neg" stroke="#DC2626" strokeWidth={2}
            dot={false} name="Mu- (apoyo)" />
          <Line type="monotone" dataKey="Mu_pos" stroke="#1D4ED8" strokeWidth={2}
            dot={false} name="Mu+ (campo)" />
        </ComposedChart>
      </ResponsiveContainer>

      {/* Diagrama de cortante */}
      <p className="text-xs font-semibold text-brand-mid uppercase tracking-wide mt-2">
        Envolvente de cortante
      </p>
      <ResponsiveContainer width="100%" height={180}>
        <ComposedChart data={shearData} margin={{ top: 8, right: 16, left: 16, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
          <XAxis dataKey="x"
            tickFormatter={v => `${Number(v).toFixed(1)}m`}
            tick={{ fontSize: 10 }} />
          <YAxis domain={[vMin - padV, vMax + padV]} tick={{ fontSize: 10 }}
            label={{ value: 'V (kN)', angle: -90, position: 'insideLeft', fontSize: 9, fill: '#6B7280', dx: -4 }} />
          <Tooltip content={<CustomTooltip />} />
          <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4 }} />
          <ReferenceLine y={0} stroke="#374151" strokeWidth={1.5} />
          <Line type="monotone" dataKey="Vu_pos" stroke="#EA580C" strokeWidth={2}
            dot={false} name="Vu+" />
          <Line type="monotone" dataKey="Vu_neg" stroke="#9333EA" strokeWidth={2}
            dot={false} name="Vu-" />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
