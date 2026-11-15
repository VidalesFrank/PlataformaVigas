import { useState } from 'react';
import { useJoistStore }   from '../../store/useJoistStore.js';
import { useProjectStore } from '../../store/useProjectStore.js';

export function StepJoistExport() {
  const { joistResults, joistNames, setJoistStep } = useJoistStore();
  const { axisLabelsX, axisLabelsY }               = useProjectStore();
  const [downloading, setDownloading] = useState(false);

  const okCount   = joistResults.filter(r => r.ok).length;
  const warnCount = joistResults.length - okCount;

  async function downloadDXF() {
    setDownloading(true);
    try {
      const res = await fetch('/api/joist/export/dxf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nameMap: joistNames, axisLabelsX, axisLabelsY }),
      });
      if (!res.ok) throw new Error('Error generando DXF');
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url; a.download = 'nervios_pliego.dwg'; a.click();
      URL.revokeObjectURL(url);
    } catch { alert('Error descargando DXF de nervios'); }
    finally { setDownloading(false); }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-brand-dark">Exportar Nervios</h2>
        <p className="text-sm text-brand-mid mt-1">
          Resumen del diseño y opciones de exportación.
        </p>
      </div>

      {/* Resumen */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Resumen del diseño</h3>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-3xl font-bold text-brand-accent">{joistResults.length}</div>
              <div className="text-xs text-brand-mid mt-1">Nervios diseñados</div>
            </div>
            <div>
              <div className="text-3xl font-bold text-brand-ok">{okCount}</div>
              <div className="text-xs text-brand-mid mt-1">Cumplen</div>
            </div>
            <div>
              <div className={`text-3xl font-bold ${warnCount > 0 ? 'text-brand-error' : 'text-brand-ok'}`}>
                {warnCount}
              </div>
              <div className="text-xs text-brand-mid mt-1">Con advertencias</div>
            </div>
          </div>

          {/* Tabla resumen */}
          {joistResults.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="table-header">
                    <th className="px-3 py-2 text-left">Nervio</th>
                    <th className="px-3 py-2 text-left">Piso</th>
                    <th className="px-3 py-2 text-left">Sección</th>
                    <th className="px-3 py-2 text-right">L (m)</th>
                    <th className="px-3 py-2 text-center">Barra</th>
                    <th className="px-3 py-2 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {joistResults.map((r, i) => (
                    <tr key={r.joistGroupId} className={`border-t border-brand-border ${i % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                      <td className="px-3 py-2">{joistNames[r.joistGroupId] || `N-${i + 1}`}</td>
                      <td className="px-3 py-2 font-sans">{r.story}</td>
                      <td className="px-3 py-2">{r.section}cm</td>
                      <td className="px-3 py-2 text-right">{r.totalLength.toFixed(2)}</td>
                      <td className="px-3 py-2 text-center">#{r.bar}</td>
                      <td className="px-3 py-2 text-center">
                        {r.ok
                          ? <span className="text-brand-ok font-sans">✓</span>
                          : <span className="text-brand-error font-sans">⚠</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Exportar DXF */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Despiece DXF</h3>
        </div>
        <div className="card-body">
          <p className="text-sm text-brand-mid mb-4">
            Genera el despiece de nervios en formato DXF compatible con AutoCAD.
          </p>
          <button
            onClick={downloadDXF}
            disabled={downloading || joistResults.length === 0}
            className="btn-primary"
          >
            {downloading
              ? <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Generando…
                </span>
              : 'Descargar DXF nervios'}
          </button>
        </div>
      </div>

      <div className="flex justify-between pt-2">
        <button className="btn-secondary" onClick={() => setJoistStep('design')}>← Diseño</button>
      </div>
    </div>
  );
}
