import { useState } from 'react';

interface Props {
  beamId:     string;
  bCm:        number;
  hCm:        number;
  fc:         number;
  hasOverride: boolean;
  onApply:    (b: number, h: number) => void;
  onReset:    () => void;
}

export function SectionEditor({ bCm, hCm, fc, hasOverride, onApply, onReset }: Props) {
  const [b, setB] = useState(bCm);
  const [h, setH] = useState(hCm);

  return (
    <div className={`rounded-xl p-4 border-2 mb-3 ${hasOverride ? 'bg-blue-50 border-blue-300' : 'bg-amber-50 border-amber-300'}`}>
      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm font-bold text-brand-dark">
          {hasOverride ? '✏ Sección ajustada' : '⚠ Sección insuficiente — ajustar dimensiones'}
        </span>
        {hasOverride && (
          <span className="text-xs px-2 py-0.5 bg-blue-600 text-white rounded-full">Modificada</span>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="label">b (cm)</label>
          <input
            type="number" min={20} max={150} step={5}
            value={b} onChange={e => setB(Number(e.target.value))}
            className="input w-24 font-mono"
          />
        </div>
        <div>
          <label className="label">h (cm)</label>
          <input
            type="number" min={20} max={200} step={5}
            value={h} onChange={e => setH(Number(e.target.value))}
            className="input w-24 font-mono"
          />
        </div>
        <div className="text-xs text-brand-mid">
          <div>f'c = {fc} MPa</div>
          <div className="font-mono font-bold text-brand-dark mt-0.5">{b}×{h} cm</div>
        </div>
        <button
          className="btn-primary text-sm"
          onClick={() => onApply(b, h)}
        >
          ▶ Rediseñar con esta sección
        </button>
        {hasOverride && (
          <button className="btn-secondary text-sm" onClick={onReset}>
            ↺ Restaurar sección ETABS
          </button>
        )}
      </div>
    </div>
  );
}
