import { useState } from 'react';
import { useProjectStore } from '../../store/useProjectStore.js';
import type { BeamGroupSummary } from '../../types/index.js';
import { BuildingPlanView } from '../../components/model/BuildingPlanView.js';
import { FrameGroupEditor } from '../../components/model/FrameGroupEditor.js';

type ViewTab = 'plan' | 'lista' | 'grupos';

export function Step3Beams() {
  const {
    parsedModel, config,
    toggleBeam, selectAllBeams, clearBeams, selectBeamsBySection,
    beamNames, axisLabelsX, axisLabelsY,
    setBeamName, setAxisLabelX, setAxisLabelY, removeAxisLabelX, removeAxisLabelY,
    customBeamGroups, addCustomGroup, removeCustomGroup, updateCustomGroup,
    setStep,
  } = useProjectStore();

  const [viewTab, setViewTab]         = useState<ViewTab>('plan');
  const [filterStory, setFilterStory] = useState<string>('');
  const [filterSection, setFilterSection] = useState<string>('');
  const [filterDir, setFilterDir] = useState<string>('');
  const [replicateMsg, setReplicateMsg] = useState<string>('');

  const groups = parsedModel?.beamGroups ?? [];
  const stories = [...new Set(groups.map(g => g.story))].sort();
  const sections = [...new Set(groups.map(g => g.sectionName))].sort();

  const filtered = groups.filter(g => {
    if (filterStory   && g.story       !== filterStory)   return false;
    if (filterSection && g.sectionName !== filterSection) return false;
    if (filterDir     && g.direction   !== filterDir)     return false;
    return true;
  });

  const selectedSet = new Set(config.selectedBeamIds);
  const filteredSelected = filtered.filter(g => selectedSet.has(g.id)).length;

  // Filtrar por piso para la vista en planta
  const storiesAvail = [...new Set(groups.map(g => g.story))].sort();
  const [planStory, setPlanStory] = useState(storiesAvail[0] ?? '');

  // ── Replicar grupos personalizados a otro piso por coordenadas ────────────────
  function replicateGroupsToStory(targetStory: string) {
    const allFrames = parsedModel?.frameElements ?? [];
    const srcGroups = customBeamGroups.filter(g => g.story === planStory);
    const targetFrames = allFrames.filter(f => f.story === targetStory);
    const TOL = 0.10;
    let added = 0;
    for (const src of srcGroups) {
      const alreadyExists = customBeamGroups.some(
        g => g.story === targetStory && g.name === src.name
      );
      if (alreadyExists) continue;
      const srcFrameData = src.frameIds
        .map(id => allFrames.find(f => f.uniqueName === id))
        .filter(Boolean);
      const matchedIds: number[] = [];
      for (const sf of srcFrameData) {
        if (!sf) continue;
        const match = targetFrames.find(tf =>
          Math.abs(tf.startCoord.x - sf.startCoord.x) < TOL &&
          Math.abs(tf.startCoord.y - sf.startCoord.y) < TOL &&
          Math.abs(tf.endCoord.x - sf.endCoord.x) < TOL &&
          Math.abs(tf.endCoord.y - sf.endCoord.y) < TOL
        );
        if (match) matchedIds.push(match.uniqueName);
      }
      if (matchedIds.length === srcFrameData.length && matchedIds.length > 0) {
        addCustomGroup({
          id: `custom_${targetStory}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`,
          name: src.name,
          story: targetStory,
          frameIds: matchedIds,
          sectionName: src.sectionName,
        });
        added++;
      }
    }
    return added;
  }
  const planGroups = groups.filter(g => g.story === planStory);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold text-brand-dark">Seleccionar vigas</h2>
          <p className="text-sm text-brand-mid mt-1">
            Seleccione las vigas a diseñar. Los elementos colineales se agrupan como una sola viga.
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-brand-accent">
            {config.selectedBeamIds.length + customBeamGroups.length}
          </div>
          <div className="text-xs text-brand-mid">
            {customBeamGroups.length > 0
              ? `${config.selectedBeamIds.length} auto + ${customBeamGroups.length} manuales`
              : 'vigas seleccionadas'}
          </div>
        </div>
      </div>

      {/* Tabs: Vista en planta / Agrupación Manual / Lista */}
      <div className="flex gap-1 border-b border-brand-border">
        {(['plan','grupos','lista'] as ViewTab[]).map(t => (
          <button key={t} onClick={() => setViewTab(t)}
            className={`px-4 py-2 text-sm font-medium transition-all ${
              viewTab===t ? 'text-brand-accent border-b-2 border-brand-accent' : 'text-brand-mid hover:text-brand-dark'}`}>
            {t==='plan' ? '🏗 Vista del Edificio' : t==='grupos' ? '🔧 Agrupación Manual' : '📋 Lista de Vigas'}
          </button>
        ))}
      </div>

      {/* ── VISTA EN PLANTA ──────────────────────────────────────────────────── */}
      {viewTab === 'plan' && (
        <div className="space-y-3">
          <div className="flex justify-between">
            <button className="btn-secondary text-sm" onClick={() => setStep('config')}>← Atrás</button>
            <button
              className="btn-primary text-sm"
              disabled={config.selectedBeamIds.length === 0 && customBeamGroups.length === 0}
              onClick={() => setStep('envelope')}
            >
              {customBeamGroups.length > 0
                ? `Diseñar ${customBeamGroups.length} viga(s) manual(es)${config.selectedBeamIds.length > 0 ? ` + ${config.selectedBeamIds.length} auto` : ''} →`
                : `Continuar con ${config.selectedBeamIds.length} seleccionadas →`}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-brand-mid font-semibold">Piso:</span>
            <div className="flex gap-1">
              {storiesAvail.map(s => (
                <button key={s} onClick={() => setPlanStory(s)}
                  className={`px-3 py-1 text-xs rounded-lg font-medium transition-all ${
                    planStory===s ? 'bg-brand-dark text-white' : 'bg-brand-light text-brand-mid hover:bg-brand-border'}`}>
                  {s}
                </button>
              ))}
            </div>
            <span className="text-xs text-brand-mid ml-auto">
              {planGroups.filter(g => selectedSet.has(g.id)).length} / {planGroups.length} vigas seleccionadas en este piso
            </span>
          </div>
          <BuildingPlanView
            beamGroups={planGroups}
            selectedIds={config.selectedBeamIds}
            beamNames={beamNames}
            axisLabelsX={axisLabelsX}
            axisLabelsY={axisLabelsY}
            onToggle={toggleBeam}
            onRename={setBeamName}
            onAxisLabelX={setAxisLabelX}
            onAxisLabelY={setAxisLabelY}
            onRemoveAxisX={removeAxisLabelX}
            onRemoveAxisY={removeAxisLabelY}
          />
        </div>
      )}

      {/* ── AGRUPACIÓN MANUAL DE FRAMES ─────────────────────────────────────── */}
      {viewTab === 'grupos' && (
        <div className="space-y-3">
          {/* Botones de navegación (accesibles desde cualquier tab) */}
          <div className="flex justify-between">
            <button className="btn-secondary text-sm" onClick={() => setStep('config')}>← Atrás</button>
            <button
              className="btn-primary text-sm"
              disabled={config.selectedBeamIds.length === 0 && customBeamGroups.length === 0}
              onClick={() => setStep('envelope')}
            >
              {customBeamGroups.length > 0
                ? `Diseñar ${customBeamGroups.length} viga(s) manual(es)${config.selectedBeamIds.length > 0 ? ` + ${config.selectedBeamIds.length} auto` : ''} →`
                : 'Continuar — Combinaciones de carga →'}
            </button>
          </div>
          <div className="card p-4 bg-blue-50 border border-blue-200">
            <p className="text-xs text-blue-800">
              <strong>Agrupación manual:</strong> Selecciona frames individuales del modelo ETABS y agrúpalos como una viga.
              Útil cuando el agrupador automático no une frames que tienen pequeños tramos diagonales
              pero comparten joints y tienen cambio de ángulo &lt; 45°.
            </p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-xs text-brand-mid font-semibold">Piso:</span>
            <div className="flex gap-1 flex-wrap">
              {storiesAvail.map(s => (
                <button key={s} onClick={() => setPlanStory(s)}
                  className={`px-3 py-1 text-xs rounded-lg font-medium transition-all ${
                    planStory===s ? 'bg-brand-dark text-white' : 'bg-brand-light text-brand-mid hover:bg-brand-border'}`}>
                  {s}
                </button>
              ))}
            </div>
            {customBeamGroups.length > 0 && (
              <span className="text-xs font-semibold text-brand-accent ml-auto">
                {customBeamGroups.length} grupo{customBeamGroups.length !== 1 ? 's' : ''} manual{customBeamGroups.length !== 1 ? 'es' : ''} definido{customBeamGroups.length !== 1 ? 's' : ''}
              </span>
            )}
          </div>
          {/* Replicar grupos a otros pisos */}
          {storiesAvail.length > 1 && customBeamGroups.filter(g => g.story === planStory).length > 0 && (
            <div className="card p-3 bg-amber-50 border border-amber-200">
              <p className="text-xs font-semibold text-amber-800 mb-2">
                Replicar {customBeamGroups.filter(g => g.story === planStory).length} grupo(s) del piso <strong>{planStory}</strong> a:
              </p>
              <div className="flex flex-wrap gap-2 items-center">
                {storiesAvail.filter(s => s !== planStory).map(s => (
                  <button key={s}
                    className="px-3 py-1 text-xs rounded-lg font-medium bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300"
                    onClick={() => {
                      const n = replicateGroupsToStory(s);
                      setReplicateMsg(n > 0
                        ? `✓ ${n} grupo(s) replicado(s) a ${s}`
                        : `Sin coincidencias en ${s} (coordenadas distintas o ya existen)`);
                      setTimeout(() => setReplicateMsg(''), 4000);
                    }}>
                    → {s}
                  </button>
                ))}
              </div>
              {replicateMsg && (
                <p className={`text-xs mt-2 font-medium ${replicateMsg.startsWith('✓') ? 'text-green-700' : 'text-amber-700'}`}>
                  {replicateMsg}
                </p>
              )}
            </div>
          )}
          {parsedModel?.frameElements && parsedModel.frameElements.length > 0 ? (
            <FrameGroupEditor
              frames={parsedModel.frameElements.filter(f => f.story === planStory)}
              story={planStory}
              customGroups={customBeamGroups.filter(g => g.story === planStory)}
              sections={parsedModel.model.sections}
              onAddGroup={addCustomGroup}
              onRemoveGroup={removeCustomGroup}
              onUpdateGroup={updateCustomGroup}
            />
          ) : (
            <div className="card p-8 text-center text-brand-mid text-sm">
              No hay datos de frames individuales disponibles.
              Vuelve a importar el modelo ETABS para habilitar la agrupación manual.
            </div>
          )}
        </div>
      )}

      {/* ── LISTA DE VIGAS ────────────────────────────────────────────────────── */}
      {viewTab === 'lista' && <>

      {/* Banner grupos manuales si existen */}
      {customBeamGroups.length > 0 && (
        <div className="card p-3 bg-amber-50 border border-amber-200">
          <p className="text-xs font-semibold text-amber-800 mb-2">
            {customBeamGroups.length} viga(s) definida(s) manualmente — serán diseñadas con prioridad sobre los grupos automáticos
          </p>
          <div className="flex flex-wrap gap-2">
            {customBeamGroups.map(g => (
              <span key={g.id} className="inline-flex items-center gap-1.5 px-2 py-1 bg-white border border-amber-300 rounded-lg text-xs font-medium text-amber-900">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                {g.name} · {g.story} · {g.frameIds.length} frames
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Controles */}
      <div className="card">
        <div className="card-body">
          <div className="flex flex-wrap gap-3 items-end">
            {/* Filtros */}
            <div>
              <label className="label">Piso</label>
              <select className="input w-36" value={filterStory} onChange={e => setFilterStory(e.target.value)}>
                <option value="">Todos</option>
                {stories.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Sección</label>
              <select className="input w-52" value={filterSection} onChange={e => setFilterSection(e.target.value)}>
                <option value="">Todas</option>
                {sections.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Dirección</label>
              <select className="input w-28" value={filterDir} onChange={e => setFilterDir(e.target.value)}>
                <option value="">Todas</option>
                <option value="X">Eje X</option>
                <option value="Y">Eje Y</option>
              </select>
            </div>

            <div className="flex-1" />

            {/* Acciones */}
            <div className="flex gap-2">
              <button className="btn-secondary text-xs" onClick={clearBeams}>
                Limpiar
              </button>
              {filterSection && (
                <button
                  className="btn-secondary text-xs"
                  onClick={() => selectBeamsBySection(filterSection)}
                >
                  Seleccionar sección
                </button>
              )}
              <button className="btn-primary text-xs" onClick={selectAllBeams}>
                Seleccionar todas ({groups.length})
              </button>
            </div>
          </div>

          {filtered.length !== groups.length && (
            <p className="text-xs text-brand-mid mt-2">
              Mostrando {filtered.length} de {groups.length} vigas ·{' '}
              {filteredSelected} seleccionadas en este filtro
            </p>
          )}
        </div>
      </div>

      {/* Tabla de vigas */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="table-header">
                <th className="px-4 py-3 text-left w-10">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && filtered.every(g => selectedSet.has(g.id))}
                    onChange={e => {
                      if (e.target.checked) filtered.forEach(g => { if (!selectedSet.has(g.id)) toggleBeam(g.id); });
                      else filtered.forEach(g => { if (selectedSet.has(g.id)) toggleBeam(g.id); });
                    }}
                    className="w-4 h-4 rounded accent-brand-accent"
                  />
                </th>
                <th className="px-4 py-3 text-left">ID / Viga</th>
                <th className="px-4 py-3 text-left">Piso</th>
                <th className="px-4 py-3 text-left">Dir</th>
                <th className="px-4 py-3 text-left">Sección</th>
                <th className="px-4 py-3 text-right">L total (m)</th>
                <th className="px-4 py-3 text-right">Elementos</th>
                <th className="px-4 py-3 text-right">b×h (cm)</th>
                <th className="px-4 py-3 text-right">f'c (MPa)</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g, i) => (
                <BeamRow key={g.id} group={g} index={i} selected={selectedSet.has(g.id)} onToggle={() => toggleBeam(g.id)} />
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="text-center py-12 text-brand-mid text-sm">
              No hay vigas con los filtros seleccionados
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-between">
        <button className="btn-secondary" onClick={() => setStep('config')}>← Atrás</button>
        <button
          className="btn-primary"
          disabled={config.selectedBeamIds.length === 0 && customBeamGroups.length === 0}
          onClick={() => setStep('envelope')}
        >
          Continuar — Combinaciones de carga →
        </button>
      </div>

      </> /* fin lista */}

    </div>
  );
}

function BeamRow({
  group, index, selected, onToggle
}: { group: BeamGroupSummary; index: number; selected: boolean; onToggle: () => void }) {
  const bCm = Math.round(group.sectionWidth * 100);
  const hCm = Math.round(group.sectionDepth * 100);

  return (
    <tr
      className={[
        'border-t border-brand-border cursor-pointer hover:bg-blue-50 transition-colors',
        selected ? 'bg-blue-50/70' : index % 2 === 0 ? 'bg-white' : 'bg-brand-light',
      ].join(' ')}
      onClick={onToggle}
    >
      <td className="px-4 py-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          onClick={e => e.stopPropagation()}
          className="w-4 h-4 rounded accent-brand-accent"
        />
      </td>
      <td className="px-4 py-3 font-mono text-xs text-brand-dark font-medium">
        {group.story}_{group.direction}
      </td>
      <td className="px-4 py-3">
        <span className="px-2 py-0.5 bg-brand-dark text-white text-xs rounded-md font-medium">
          {group.story}
        </span>
      </td>
      <td className="px-4 py-3">
        <span className={[
          'px-2 py-0.5 text-xs rounded-md font-bold',
          group.direction === 'X' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700',
        ].join(' ')}>
          {group.direction}
        </span>
      </td>
      <td className="px-4 py-3 text-xs font-mono text-brand-mid">{group.sectionName}</td>
      <td className="px-4 py-3 text-right font-mono font-medium text-brand-dark">
        {group.totalLength.toFixed(2)}
      </td>
      <td className="px-4 py-3 text-right text-brand-mid text-xs">{group.elementCount}</td>
      <td className="px-4 py-3 text-right font-mono text-xs text-brand-dark">
        {bCm}×{hCm}
      </td>
      <td className="px-4 py-3 text-right text-xs text-brand-mid">{group.fc}</td>
    </tr>
  );
}
