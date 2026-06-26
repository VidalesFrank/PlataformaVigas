import { useState } from 'react';
import { useJoistStore }        from '../../store/useJoistStore.js';
import { useProjectStore }      from '../../store/useProjectStore.js';
import { JoistEnvelopeChart }   from '../../components/design/JoistEnvelopeChart.js';
import type { JoistDesignApiResult } from '../../types/joist.js';

type Tab = 'envolvente' | 'flexura' | 'ganchos' | 'barras';

export function StepJoistDesign() {
  const {
    fy, fys, cover, typicalSupportWidth,
    selectedCases, selectedJoistIds,
    joistResults, setJoistResults,
    joistNames,
    isLoading, setLoading, error, setError,
    setJoistStep,
  } = useJoistStore();
  const { parsedModel } = useProjectStore();

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [tab, setTab]               = useState<Tab>('envolvente');
  const [hasRun, setHasRun]         = useState(joistResults.length > 0);
  const [filterStory, setFilterStory] = useState('');

  function displayName(r: JoistDesignApiResult) {
    return joistNames[r.joistGroupId] || `${r.story} · ${r.direction} · ${r.section}cm`;
  }

  async function runDesign() {
    setLoading(true); setError(null);
    try {
      const autoCases = parsedModel?.loadCases.filter(
        c => /_d/i.test(c) && !/envol/i.test(c)
      ) ?? [];
      const casesToUse = selectedCases.length > 0 ? selectedCases : autoCases;

      const res = await fetch('/api/joist/design', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fy, fys, cover, typicalSupportWidth,
          selectedCases: casesToUse,
          selectedJoistIds,
        }),
      });
      if (!res.ok) {
        const err = ((await res.json()) as { error: string }).error;
        throw new Error(err);
      }
      const data = await res.json() as JoistDesignApiResult[];
      setJoistResults(data);
      setHasRun(true);
      if (data.length > 0) { setExpandedId(data[0].joistGroupId); setTab('envolvente'); }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en el diseño');
    } finally { setLoading(false); }
  }

  const stories = [...new Set(joistResults.map(r => r.story))].sort();
  const filtered = filterStory
    ? joistResults.filter(r => r.story === filterStory)
    : joistResults;

  const okCount   = joistResults.filter(r => r.ok).length;
  const warnCount = joistResults.length - okCount;

  return (
    <div className="space-y-4">
      {/* Encabezado */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-brand-dark">Diseño de Nervios</h2>
          <p className="text-sm text-brand-mid mt-1">
            Gravitacional ACI 318 · fy={fy} MPa · rec={cover} mm · apoyo={typicalSupportWidth*100} cm
          </p>
        </div>
        <button
          className="btn-primary"
          onClick={runDesign}
          disabled={isLoading || selectedJoistIds.length === 0}
        >
          {isLoading
            ? <span className="flex items-center gap-2">
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Calculando…
              </span>
            : `▶ Diseñar (${selectedJoistIds.length} nervios)`}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-700">
          ⚠ {error}
        </div>
      )}

      {/* Estado vacío */}
      {!hasRun && !isLoading && (
        <div className="card">
          <div className="card-body py-12 text-center space-y-3">
            <div className="text-5xl">📐</div>
            <p className="font-semibold text-brand-dark">Listo para diseñar nervios</p>
            <p className="text-sm text-brand-mid">
              {selectedJoistIds.length} nervio(s) seleccionado(s).
              Presione <strong>"▶ Diseñar"</strong> para ejecutar el cálculo.
            </p>
          </div>
        </div>
      )}

      {isLoading && (
        <div className="card">
          <div className="card-body py-12 text-center space-y-3">
            <div className="w-12 h-12 mx-auto border-4 border-brand-accent border-t-transparent rounded-full animate-spin" />
            <p className="font-semibold text-brand-dark">Calculando nervios…</p>
          </div>
        </div>
      )}

      {hasRun && joistResults.length > 0 && (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'Diseñados', value: joistResults.length, color: 'accent' },
              { label: 'Cumplen',   value: okCount,             color: 'green' },
              { label: 'Advertencias', value: warnCount,       color: warnCount > 0 ? 'red' : 'green' },
            ].map(({ label, value, color }) => (
              <div key={label} className="card p-3 text-center">
                <div className={`text-2xl font-bold ${
                  color === 'green'  ? 'text-brand-ok' :
                  color === 'red'    ? 'text-brand-error' :
                  color === 'accent' ? 'text-brand-accent' : 'text-brand-dark'}`}>
                  {value}
                </div>
                <div className="text-xs text-brand-mid mt-0.5">{label}</div>
              </div>
            ))}
          </div>

          {/* Filtro por piso */}
          {stories.length > 1 && (
            <div className="card">
              <div className="card-body py-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-brand-mid">Piso:</span>
                  <button
                    onClick={() => setFilterStory('')}
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      !filterStory
                        ? 'bg-brand-accent text-white border-brand-accent'
                        : 'bg-white text-brand-mid border-brand-border hover:border-brand-accent'}`}>
                    Todos ({joistResults.length})
                  </button>
                  {stories.map(s => (
                    <button key={s}
                      onClick={() => setFilterStory(s)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                        filterStory === s
                          ? 'bg-brand-accent text-white border-brand-accent'
                          : 'bg-white text-brand-mid border-brand-border hover:border-brand-accent'}`}>
                      {s} ({joistResults.filter(r => r.story === s).length})
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Lista acordeón */}
          <div className="space-y-2">
            {filtered.map((result, idx) => {
              const isExpanded = expandedId === result.joistGroupId;
              const name       = displayName(result);
              const globalIdx  = joistResults.findIndex(r => r.joistGroupId === result.joistGroupId) + 1;

              return (
                <div key={result.joistGroupId}
                  className={`card overflow-hidden border-2 transition-all ${
                    result.ok ? 'border-brand-border' : 'border-amber-300'}`}>

                  {/* Cabecera */}
                  <button
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                      isExpanded ? 'bg-brand-light' : 'hover:bg-brand-light/60'}`}
                    onClick={() => setExpandedId(isExpanded ? null : result.joistGroupId)}>

                    <span className="px-2 py-1 rounded-lg text-xs font-bold font-mono bg-brand-dark/10 text-brand-dark flex-shrink-0">
                      N-{globalIdx}
                    </span>

                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-semibold text-brand-dark truncate block">
                        {name}
                      </span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-brand-mid">L={result.totalLength.toFixed(2)}m</span>
                        <span className="text-xs bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-mono">
                          #{result.bar}
                        </span>
                        <span className="text-xs text-brand-mid">
                          {result.topBars.length > 0 && `${result.topBars.length} bastón(es)`}
                        </span>
                        <span className="text-xs text-brand-mid">
                          {result.hookZones.length > 0 && `${result.hookZones.length} zona(s) gancho`}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {result.ok
                        ? <span className="badge-ok text-xs">✓ OK</span>
                        : <span className="badge-warn text-xs">⚠ Rev.</span>}
                      <span className="text-brand-mid text-xs">{isExpanded ? '▲' : '▼'}</span>
                    </div>
                  </button>

                  {/* Contenido expandido */}
                  {isExpanded && (
                    <div className="border-t border-brand-border">

                      {/* Pestañas */}
                      <div className="flex border-b border-brand-border bg-brand-light px-4 gap-1">
                        {([
                          { id: 'envolvente' as Tab, label: '📊 Envolvente' },
                          { id: 'flexura'    as Tab, label: '⚙ Flexión' },
                          { id: 'ganchos'    as Tab, label: '🔩 Ganchos' },
                          { id: 'barras'     as Tab, label: '📐 Barras' },
                        ]).map(t => (
                          <button key={t.id}
                            onClick={() => setTab(t.id)}
                            className={`px-3 py-2 text-xs font-medium transition-all border-b-2 -mb-px ${
                              tab === t.id
                                ? 'border-brand-accent text-brand-accent bg-white'
                                : 'border-transparent text-brand-mid hover:text-brand-dark'}`}>
                            {t.label}
                          </button>
                        ))}
                      </div>

                      {/* Pestaña envolvente */}
                      {tab === 'envolvente' && (
                        <div className="p-4 bg-white">
                          <JoistEnvelopeChart
                            envelopePoints={result.envelopePoints}
                            totalLength={result.totalLength}
                            section={result.section}
                          />
                        </div>
                      )}

                      {/* Pestaña flexura */}
                      {tab === 'flexura' && (
                        <div className="p-4 bg-white">
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs font-mono">
                              <thead>
                                <tr className="table-header">
                                  <th className="px-3 py-2 text-left">Zona</th>
                                  <th className="px-3 py-2 text-right text-blue-700">Mu+ (kN·m)</th>
                                  <th className="px-3 py-2 text-right text-red-700">Mu- (kN·m)</th>
                                  <th className="px-3 py-2 text-center">n inf</th>
                                  <th className="px-3 py-2 text-center">n sup</th>
                                  <th className="px-3 py-2 text-center">φMn+ (kN·m)</th>
                                  <th className="px-3 py-2 text-center">C/D inf</th>
                                  <th className="px-3 py-2 text-center">φMn- (kN·m)</th>
                                  <th className="px-3 py-2 text-center">C/D sup</th>
                                </tr>
                              </thead>
                              <tbody>
                                {result.flexureZones.map((z, zi) => {
                                  const cdBot = z.Mu_pos > 1 ? z.phi_Mn_bot / z.Mu_pos : null;
                                  const cdTop = Math.abs(z.Mu_neg) > 1 && z.n_top > 0 ? z.phi_Mn_top / Math.abs(z.Mu_neg) : null;
                                  const cdColor = (v: number | null) =>
                                    v === null ? 'text-brand-mid' :
                                    v >= 1.0   ? 'text-brand-ok font-bold' :
                                    v >= 0.9   ? 'text-amber-600 font-bold' :
                                                 'text-brand-error font-bold';
                                  return (
                                  <tr key={zi} className={`border-t border-brand-border ${zi % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                                    <td className="px-3 py-2 font-sans text-brand-dark">{z.label}</td>
                                    <td className="px-3 py-2 text-right text-blue-700 font-bold">{z.Mu_pos.toFixed(1)}</td>
                                    <td className="px-3 py-2 text-right text-red-700 font-bold">{Math.abs(z.Mu_neg).toFixed(1)}</td>
                                    <td className="px-3 py-2 text-center">{z.n_bot}#{result.bar}</td>
                                    <td className="px-3 py-2 text-center">{z.n_top > 0 ? `${z.n_top}#${result.bar}` : '—'}</td>
                                    <td className={`px-3 py-2 text-center ${z.ok_bot ? 'text-brand-ok' : 'text-brand-error font-bold'}`}>
                                      {z.phi_Mn_bot.toFixed(1)}
                                    </td>
                                    <td className={`px-3 py-2 text-center ${cdColor(cdBot)}`}>
                                      {cdBot !== null ? cdBot.toFixed(2) : '—'}
                                    </td>
                                    <td className={`px-3 py-2 text-center ${z.ok_top ? 'text-brand-ok' : 'text-brand-error font-bold'}`}>
                                      {z.n_top > 0 ? z.phi_Mn_top.toFixed(1) : '—'}
                                    </td>
                                    <td className={`px-3 py-2 text-center ${cdColor(cdTop)}`}>
                                      {cdTop !== null ? cdTop.toFixed(2) : '—'}
                                    </td>
                                  </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          {result.warnings.length > 0 && (
                            <div className="mt-3 space-y-1">
                              {result.warnings.map((w, wi) => (
                                <p key={wi} className="text-xs text-amber-700">⚠ {w}</p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Pestaña ganchos */}
                      {tab === 'ganchos' && (
                        <div className="p-4 bg-white">
                          {result.hookZones.length === 0 ? (
                            <p className="text-sm text-brand-ok text-center py-6">
                              ✓ No se requieren ganchos de cortante — Vu ≤ φVc en toda la longitud
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs font-mono">
                                <thead>
                                  <tr className="table-header">
                                    <th className="px-3 py-2 text-left">Zona</th>
                                    <th className="px-3 py-2 text-right">desde (m)</th>
                                    <th className="px-3 py-2 text-right">hasta (m)</th>
                                    <th className="px-3 py-2 text-right">Vu (kN)</th>
                                    <th className="px-3 py-2 text-right">φVc (kN)</th>
                                    <th className="px-3 py-2 text-center">Gancho</th>
                                    <th className="px-3 py-2 text-center">sep (cm)</th>
                                    <th className="px-3 py-2 text-right">φVn (kN)</th>
                                    <th className="px-3 py-2 text-center">C/D</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {result.hookZones.map((h, hi) => {
                                    const cd = h.Vu > 0.1 ? h.phi_Vn / h.Vu : null;
                                    const cdCls = cd === null ? 'text-brand-mid' :
                                      cd >= 1.0 ? 'text-brand-ok font-bold' :
                                      cd >= 0.9 ? 'text-amber-600 font-bold' :
                                                  'text-brand-error font-bold';
                                    return (
                                    <tr key={hi} className={`border-t border-brand-border ${hi % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                                      <td className="px-3 py-2 font-sans">{h.label}</td>
                                      <td className="px-3 py-2 text-right">{h.from.toFixed(2)}</td>
                                      <td className="px-3 py-2 text-right">{h.to.toFixed(2)}</td>
                                      <td className="px-3 py-2 text-right text-red-700 font-bold">{h.Vu.toFixed(1)}</td>
                                      <td className="px-3 py-2 text-right text-brand-mid">{h.phi_Vc.toFixed(1)}</td>
                                      <td className="px-3 py-2 text-center">#{h.barNumber}</td>
                                      <td className="px-3 py-2 text-center">{h.spacing.toFixed(0)}</td>
                                      <td className={`px-3 py-2 text-right ${h.ok ? 'text-brand-ok' : 'text-brand-error font-bold'}`}>
                                        {h.phi_Vn.toFixed(1)}
                                      </td>
                                      <td className={`px-3 py-2 text-center ${cdCls}`}>
                                        {cd !== null ? cd.toFixed(2) : '—'}
                                      </td>
                                    </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Pestaña barras */}
                      {tab === 'barras' && (
                        <div className="p-4 bg-white space-y-4">
                          <div>
                            <p className="text-xs font-semibold text-brand-mid uppercase tracking-wide mb-2">
                              Corrida inferior
                            </p>
                            <div className="space-y-1">
                              {result.bottomBars.map((b, bi) => (
                                <div key={bi} className="flex items-center gap-3 text-xs font-mono bg-brand-light rounded px-3 py-2">
                                  <span className="font-bold text-blue-700">{b.count}#{b.barNumber}</span>
                                  <span className="text-brand-mid">{b.from.toFixed(2)} → {b.to.toFixed(2)} m</span>
                                  <span className="text-brand-mid">({(b.to - b.from).toFixed(2)} m)</span>
                                  {b.splices && b.splices.length > 0 && (
                                    <span className="text-amber-600 font-sans">
                                      empalmes @ {b.splices.map(s => `${s.toFixed(2)}m`).join(', ')}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          {result.topBars.length > 0 && (
                            <div>
                              <p className="text-xs font-semibold text-brand-mid uppercase tracking-wide mb-2">
                                Bastones superiores ({result.topBars.length})
                              </p>
                              <div className="space-y-1">
                                {result.topBars.map((b, bi) => (
                                  <div key={bi} className="flex items-center gap-3 text-xs font-mono bg-red-50 rounded px-3 py-2">
                                    <span className="font-bold text-red-700">{b.count}#{b.barNumber}</span>
                                    <span className="text-brand-mid">{b.from.toFixed(2)} → {b.to.toFixed(2)} m</span>
                                    <span className="text-brand-mid">({(b.to - b.from).toFixed(2)} m)</span>
                                    {b.hookLeft  && <span className="text-brand-accent font-sans">← gancho</span>}
                                    {b.hookRight && <span className="text-brand-accent font-sans">gancho →</span>}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Navegación */}
          <div className="flex justify-between pt-2">
            <button className="btn-secondary" onClick={() => setJoistStep('select')}>← Selección</button>
            <button className="btn-primary" onClick={() => setJoistStep('export')}>Exportar →</button>
          </div>
        </>
      )}

      {/* Navegación cuando aún no se ha diseñado */}
      {!hasRun && !isLoading && (
        <div className="flex justify-between pt-2">
          <button className="btn-secondary" onClick={() => setJoistStep('select')}>← Selección</button>
        </div>
      )}
    </div>
  );
}
