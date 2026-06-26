import { useState } from 'react';
import { useProjectStore } from '../../store/useProjectStore.js';
import type { BeamDesignApiResult } from '../../types/index.js';
import { BeamSVGPreview } from '../../components/design/BeamSVGPreview.js';
import { CapacityDemandChart } from '../../components/design/CapacityDemandChart.js';
import { SteelSummaryTable } from '../../components/design/SteelSummaryTable.js';
import { MomentValidationChart } from '../../components/design/MomentValidationChart.js';
import { SectionEditor } from '../../components/design/SectionEditor.js';

type DetailTab = 'momentos' | 'diseno' | 'despiece';

export function Step5Design() {
  const { config, parsedModel, setDesignResults, designResults, setLoading, setError, isLoading, setStep,
          customBeamGroups, beamNames, sectionOverrides, setSectionOverride, clearSectionOverride } = useProjectStore();

  const [expandedId, setExpandedId]     = useState<string | null>(null);
  const [detailTab, setDetailTab]       = useState<DetailTab>('momentos');
  const [filterStory, setFilterStory]   = useState('');
  const [search, setSearch]             = useState('');
  const [soloManuales, setSoloManuales] = useState(customBeamGroups.length > 0);
  const [hasRun, setHasRun]             = useState(designResults.length > 0);
  const [backendMissing, setBackendMissing] = useState(false);

  const customIdSet = new Set(customBeamGroups.map(g => g.id));

  // ── Selección de casos ──────────────────────────────────────────────────────
  async function runDesign(beamIds?: string[]) {
    const autoCases = parsedModel?.loadCases.filter(c => /_d/.test(c) && !/envol/i.test(c)) ?? [];
    const casesToUse = config.selectedCases.length > 0 ? config.selectedCases : autoCases;

    const finalConfig = {
      ...config,
      selectedBeamIds: beamIds ?? config.selectedBeamIds,
      selectedCases:   casesToUse,
    };
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/design', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...finalConfig, customBeamGroups, beamNames, sectionOverrides }),
      });
      if (!res.ok) {
        const err = ((await res.json()) as { error: string }).error;
        if (err?.includes('cargar un archivo')) setBackendMissing(true);
        throw new Error(err);
      }
      setBackendMissing(false);
      const data = await res.json() as BeamDesignApiResult[];
      // Manuales primero
      const sorted = [
        ...data.filter(r =>  customIdSet.has(r.beamGroupId)),
        ...data.filter(r => !customIdSet.has(r.beamGroupId)),
      ];
      setDesignResults(sorted);
      setHasRun(true);
      // Expandir la primera viga automáticamente
      if (sorted.length > 0) setExpandedId(sorted[0].beamGroupId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error en el diseño');
    } finally { setLoading(false); }
  }

  async function runAll() {
    const allIds = parsedModel?.beamGroups
      .filter(g => !g.sectionName.includes('02_N'))
      .map(g => g.id) ?? [];
    await runDesign(allIds);
  }

  // ── Filtros ─────────────────────────────────────────────────────────────────
  const stories = [...new Set(designResults.map(r => r.story))].sort();

  const displayName = (r: BeamDesignApiResult) =>
    r.name ?? beamNames[r.beamGroupId] ?? `${r.story} ${r.direction}`;

  const filtered = designResults.filter(r => {
    if (soloManuales && !customIdSet.has(r.beamGroupId)) return false;
    if (filterStory && r.story !== filterStory) return false;
    if (search) {
      const term = search.toLowerCase();
      const name = displayName(r).toLowerCase();
      if (!name.includes(term) && !r.story.toLowerCase().includes(term)
          && !r.section.toLowerCase().includes(term)) return false;
    }
    return true;
  });

  const okCount   = designResults.filter(r => r.ok).length;
  const warnCount = designResults.length - okCount;

  return (
    <div className="space-y-4">

      {/* Banner backend faltante */}
      {backendMissing && (
        <div className="card p-4 bg-amber-50 border-2 border-amber-400">
          <div className="flex items-start gap-3">
            <span className="text-2xl">⚠</span>
            <div>
              <p className="font-bold text-amber-900">El servidor necesita el archivo ETABS</p>
              <p className="text-sm text-amber-800 mt-1">
                Sus selecciones y grupos están guardados. Solo suba de nuevo el archivo .xlsx.
              </p>
              <button className="mt-2 btn-primary text-sm bg-amber-600 hover:bg-amber-700"
                onClick={() => setStep('import')}>
                ← Ir a Importar archivo ETABS
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Encabezado + acciones */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-brand-dark">Diseño NSR-10</h2>
          <p className="text-sm text-brand-mid mt-1">
            {config.ductility} · fy={config.fy}MPa
            {config.selectedCases.length > 0 && (
              <span className="ml-2 font-mono text-brand-accent">
                [{config.selectedCases.join(', ')}]
              </span>
            )}
          </p>
        </div>

        <div className="flex gap-2 flex-wrap">
          {customBeamGroups.length > 0 && (
            <button className="btn-primary text-sm" onClick={() => runDesign([])} disabled={isLoading}>
              {isLoading
                ? <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Calculando…
                  </span>
                : `▶ Mis vigas (${customBeamGroups.length})`}
            </button>
          )}
          {config.selectedBeamIds.length > 0 && (
            <button className="btn-secondary text-sm" onClick={() => runDesign()} disabled={isLoading}>
              ▶ Auto ({config.selectedBeamIds.length})
            </button>
          )}
          <button className="btn-secondary text-sm" onClick={runAll} disabled={isLoading}>
            ▶▶ Todo el edificio
          </button>
        </div>
      </div>

      {/* Estado vacío */}
      {!hasRun && !isLoading && (
        <div className="card">
          <div className="card-body py-12 text-center space-y-3">
            <div className="text-5xl">🏗</div>
            <p className="font-semibold text-brand-dark">Listo para diseñar</p>
            {customBeamGroups.length > 0
              ? <p className="text-sm text-brand-mid">
                  Tiene <strong>{customBeamGroups.length} viga(s) definida(s) manualmente</strong>.
                  Haga clic en <strong>"▶ Mis vigas"</strong> para diseñarlas.
                </p>
              : <p className="text-sm text-brand-mid">
                  Seleccione vigas en el paso anterior y haga clic en <strong>"▶▶ Todo el edificio"</strong>.
                </p>}
          </div>
        </div>
      )}

      {isLoading && (
        <div className="card">
          <div className="card-body py-12 text-center space-y-3">
            <div className="w-12 h-12 mx-auto border-4 border-brand-accent border-t-transparent rounded-full animate-spin" />
            <p className="font-semibold text-brand-dark">Calculando diseño NSR-10…</p>
          </div>
        </div>
      )}

      {hasRun && designResults.length > 0 && (
        <>
          {/* Resumen */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Vigas diseñadas', value: designResults.length, color: 'accent' },
              { label: 'Manuales',         value: designResults.filter(r => customIdSet.has(r.beamGroupId)).length, color: 'blue' },
              { label: 'Cumple NSR-10',   value: okCount,   color: 'green' },
              { label: 'Advertencias',    value: warnCount, color: warnCount > 0 ? 'red' : 'green' },
            ].map(({ label, value, color }) => (
              <div key={label} className="card p-3 text-center">
                <div className={`text-2xl font-bold ${
                  color==='green'?'text-brand-ok':color==='red'?'text-brand-error':
                  color==='accent'?'text-brand-accent':color==='blue'?'text-blue-600':'text-brand-dark'}`}>
                  {value}
                </div>
                <div className="text-xs text-brand-mid mt-0.5">{label}</div>
              </div>
            ))}
          </div>

          {/* ── Filtros ──────────────────────────────────────────────────────── */}
          <div className="card">
            <div className="card-body">
              <div className="flex flex-wrap gap-3 items-center">

                {/* Búsqueda por nombre */}
                <div className="flex items-center gap-2 flex-1 min-w-48">
                  <span className="text-xs text-brand-mid whitespace-nowrap">🔍 Buscar:</span>
                  <input
                    type="text"
                    className="input text-xs flex-1"
                    placeholder="nombre, piso, sección…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                  {search && (
                    <button className="text-brand-mid hover:text-brand-dark text-xs"
                      onClick={() => setSearch('')}>✕</button>
                  )}
                </div>

                {/* Filtro por piso */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-brand-mid">Piso:</span>
                  <select className="input text-xs w-32"
                    value={filterStory} onChange={e => setFilterStory(e.target.value)}>
                    <option value="">Todos</option>
                    {stories.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>

                {/* Toggle solo manuales */}
                {customBeamGroups.length > 0 && (
                  <button
                    onClick={() => setSoloManuales(!soloManuales)}
                    className={`text-xs px-3 py-1.5 rounded-lg font-medium border transition-all ${
                      soloManuales
                        ? 'bg-brand-accent text-white border-brand-accent'
                        : 'bg-white text-brand-mid border-brand-border hover:border-brand-accent'}`}>
                    {soloManuales ? '✓ Solo mis vigas' : 'Mis vigas'}
                  </button>
                )}

                <span className="text-xs text-brand-mid ml-auto">
                  {filtered.length} de {designResults.length} vigas
                </span>
              </div>
            </div>
          </div>

          {/* ── Lista de vigas (acordeón) ─────────────────────────────────── */}
          <div className="space-y-2">
            {filtered.length === 0 && (
              <div className="card p-6 text-center text-brand-mid text-sm">
                No hay vigas con el filtro actual
              </div>
            )}

            {filtered.map((result) => {
              const isManual   = customIdSet.has(result.beamGroupId);
              const isExpanded = expandedId === result.beamGroupId;
              const name       = displayName(result);
              const fcMatch    = result.section?.match(/\((\d+)\s*MPa\)/i);
              const globalIdx  = designResults.findIndex(r => r.beamGroupId === result.beamGroupId) + 1;

              return (
                <div key={result.beamGroupId}
                  className={`card overflow-hidden border-2 transition-all ${
                    isManual ? 'border-brand-accent/40' : 'border-brand-border'}`}>

                  {/* Cabecera — siempre visible, clic para expandir */}
                  <button
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors ${
                      isExpanded ? 'bg-brand-light' : 'hover:bg-brand-light/60'}`}
                    onClick={() => setExpandedId(isExpanded ? null : result.beamGroupId)}>

                    {/* Nombre/badge */}
                    <span className={`px-2.5 py-1 rounded-lg text-xs font-bold flex-shrink-0 ${
                      isManual
                        ? 'bg-brand-accent text-white'
                        : 'bg-brand-dark/10 text-brand-dark font-mono'}`}>
                      {isManual ? name : `V-${globalIdx}`}
                    </span>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <span className="text-sm font-semibold text-brand-dark">
                        {isManual ? (
                          <span className="text-brand-mid font-normal ml-1">
                            {result.story} · {result.direction} · {result.section?.split('_(')[0]}
                          </span>
                        ) : (
                          <>{result.story} · {result.direction} · {result.section?.split('_(')[0]}</>
                        )}
                      </span>
                      <span className="text-xs text-brand-mid ml-2">L={result.totalLength.toFixed(2)}m</span>
                      {fcMatch && (
                        <span className="ml-2 text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded font-mono">
                          f'c={fcMatch[1]}MPa
                        </span>
                      )}
                    </div>

                    {/* Estado */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {result.ok
                        ? <span className="badge-ok text-xs">✓ OK</span>
                        : <span className="badge-warn text-xs">⚠ Rev.</span>}
                      <span className="text-brand-mid text-xs">
                        {isExpanded ? '▲' : '▼'}
                      </span>
                    </div>
                  </button>

                  {/* Contenido expandido con pestañas */}
                  {isExpanded && (
                    <div className="border-t border-brand-border">

                      {/* Pestañas */}
                      <div className="flex border-b border-brand-border bg-brand-light px-4">
                        {([
                          { id: 'momentos', label: '📊 Momentos ETABS' },
                          { id: 'diseno',   label: '⚙ Diseño NSR-10' },
                          { id: 'despiece', label: '📐 Despiece' },
                        ] as { id: DetailTab; label: string }[]).map(tab => (
                          <button key={tab.id}
                            onClick={() => setDetailTab(tab.id)}
                            className={`px-4 py-2 text-xs font-medium transition-all border-b-2 -mb-px ${
                              detailTab === tab.id
                                ? 'border-brand-accent text-brand-accent bg-white'
                                : 'border-transparent text-brand-mid hover:text-brand-dark'}`}>
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {/* Pestaña 1: Momentos crudos de ETABS */}
                      {detailTab === 'momentos' && (
                        <div className="p-4 bg-white">
                          <p className="text-xs text-brand-mid mb-3">
                            Envolvente cruda de ETABS — caso: <span className="font-mono font-bold text-brand-accent">
                              {config.selectedCases.join(', ') || 'auto'}
                            </span> · {result.envelopePoints?.length ?? 0} estaciones · L={result.totalLength.toFixed(2)}m
                          </p>
                          <MomentValidationChart result={result} />
                        </div>
                      )}

                      {/* Pestaña 2: Diseño NSR-10 */}
                      {detailTab === 'diseno' && (
                        <div className="divide-y divide-brand-border">
                          {/* Editor de sección — aparece cuando la sección no cumple */}
                          {!result.ok && (() => {
                            const ov = sectionOverrides[result.beamGroupId];
                            const fcMatch2 = result.section?.match(/\((\d+)\s*MPa\)/i);
                            const secMatch = result.section?.match(/([\d.]+)x([\d.]+)/i);
                            const curB = ov?.bCm ?? Math.round((secMatch ? parseFloat(secMatch[1]) : 0.30) * 100);
                            const curH = ov?.hCm ?? Math.round((secMatch ? parseFloat(secMatch[2]) : 0.40) * 100);
                            const fc   = fcMatch2 ? parseInt(fcMatch2[1]) : 21;
                            return (
                              <SectionEditor
                                beamId={result.beamGroupId}
                                bCm={curB} hCm={curH} fc={fc}
                                hasOverride={!!ov}
                                onApply={(b, h) => {
                                  setSectionOverride(result.beamGroupId, { bCm: b, hCm: h });
                                  runDesign(
                                    customIdSet.has(result.beamGroupId)
                                      ? []
                                      : [result.beamGroupId]
                                  );
                                }}
                                onReset={() => {
                                  clearSectionOverride(result.beamGroupId);
                                  runDesign(
                                    customIdSet.has(result.beamGroupId)
                                      ? []
                                      : [result.beamGroupId]
                                  );
                                }}
                              />
                            );
                          })()}
                          {/* Zonas por frame */}
                          <div className="p-4 bg-white">
                            <p className="text-xs font-semibold text-brand-mid uppercase tracking-wide mb-3">
                              Solicitaciones por zona ({result.flexureZones.length} zonas)
                            </p>
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs font-mono">
                                <thead>
                                  <tr className="table-header">
                                    <th className="px-3 py-2 text-left">Zona</th>
                                    <th className="px-3 py-2 text-right text-blue-700">Mu+ (kN·m)</th>
                                    <th className="px-3 py-2 text-right text-red-700">Mu- (kN·m)</th>
                                    <th className="px-3 py-2 text-center">Acero ↓</th>
                                    <th className="px-3 py-2 text-center">Acero ↑</th>
                                    <th className="px-3 py-2 text-center">φMn+ (kN·m)</th>
                                    <th className="px-3 py-2 text-center">φMn- (kN·m)</th>
                                    <th className="px-3 py-2 text-center">OK</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {result.flexureZones.map((z, zi) => (
                                    <tr key={zi} className={`border-t border-brand-border ${zi % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                                      <td className="px-3 py-2 font-sans text-brand-dark">{z.label}</td>
                                      <td className="px-3 py-2 text-right text-blue-700 font-bold">{z.Mu_pos.toFixed(1)}</td>
                                      <td className="px-3 py-2 text-right text-red-700 font-bold">{Math.abs(z.Mu_neg).toFixed(1)}</td>
                                      <td className="px-3 py-2 text-center">{z.bot.count}#{z.bot.barNumber}</td>
                                      <td className="px-3 py-2 text-center">{z.top.count}#{z.top.barNumber}</td>
                                      <td className={`px-3 py-2 text-center ${z.ok_bot ? 'text-brand-ok' : 'text-brand-error font-bold'}`}>
                                        {z.phi_Mn_bot.toFixed(1)}
                                      </td>
                                      <td className={`px-3 py-2 text-center ${z.ok_top ? 'text-brand-ok' : 'text-brand-error font-bold'}`}>
                                        {z.phi_Mn_top.toFixed(1)}
                                      </td>
                                      <td className="px-3 py-2 text-center">
                                        {z.ok_bot && z.ok_top ? '✓' : '✗'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                          {/* Envolvente vs capacidad */}
                          {result.envelopePoints && result.envelopePoints.length > 0 && (
                            <div className="p-4 bg-white">
                              <CapacityDemandChart result={result} ductility={result.ductility ?? config.ductility} />
                            </div>
                          )}
                          {/* Estribos */}
                          <div className="px-4 py-3 bg-brand-light flex flex-wrap gap-4 text-xs">
                            {result.shear.zones[0] && (
                              <>
                                <span><span className="font-semibold">Confinado:</span>
                                  <span className="font-mono ml-1">#{result.shear.zones[0].barNumber}@{result.shear.zones[0].spacing_cm}cm · lo={result.shear.confinedLength.toFixed(2)}m</span>
                                </span>
                                {result.shear.zones[1] && (
                                  <span><span className="font-semibold">Central:</span>
                                    <span className="font-mono ml-1">#{result.shear.zones[1].barNumber}@{result.shear.zones[1].spacing_cm}cm</span>
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                          {!result.ok && (
                            <div className="px-4 py-3 bg-amber-50">
                              {result.flexureZones.flatMap(z => z.warnings).map((w, i) => (
                                <p key={i} className="text-xs text-amber-800">⚠ {w}</p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Pestaña 3: Despiece */}
                      {detailTab === 'despiece' && (
                        <div className="divide-y divide-brand-border">
                          <div className="p-4 bg-white">
                            <BeamSVGPreview result={result} index={globalIdx} />
                          </div>
                          <div className="p-4 bg-white">
                            <SteelSummaryTable result={result} showSuggestion={!result.ok} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Navegación */}
          <div className="flex justify-between">
            <button className="btn-secondary" onClick={() => setStep('envelope')}>← Atrás</button>
            <button className="btn-primary" onClick={() => setStep('export')}>
              Exportar planos DXF →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
