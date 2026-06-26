import { useEffect, useState } from 'react';
import { useProjectStore }  from '../../store/useProjectStore.js';
import { useJoistStore }    from '../../store/useJoistStore.js';
import { BuildingPlanView } from '../../components/model/BuildingPlanView.js';

type ViewTab = 'plan' | 'lista';

export function StepJoistSelect() {
  const {
    parsedModel,
    axisLabelsX, axisLabelsY,
    setAxisLabelX, setAxisLabelY,
    removeAxisLabelX, removeAxisLabelY,
  } = useProjectStore();

  const {
    selectedJoistIds, joistNames,
    toggleJoistId, selectAllJoists, clearJoists,
    setJoistName, setJoistStep,
  } = useJoistStore();

  const allGroups = parsedModel?.beamGroups ?? [];
  const stories   = [...new Set(allGroups.map(g => g.story))].sort();
  const sections  = [...new Set(allGroups.map(g => g.sectionName))].sort();

  const [viewTab,       setViewTab]       = useState<ViewTab>('plan');
  const [planStory,     setPlanStory]     = useState(stories[0] ?? '');
  const [filterSection, setFilterSection] = useState('');
  const [filterDir,     setFilterDir]     = useState('');
  const [nameEdit,      setNameEdit]      = useState<Record<string, string>>({});

  useEffect(() => {
    // Pre-seleccionar nervios candidatos (sección angosta) si aún no hay selección
    if (selectedJoistIds.length === 0 && allGroups.length > 0) {
      const candidates = allGroups.filter(
        g => g.sectionName.includes('02_N') || g.sectionWidth <= 0.20
      );
      selectAllJoists((candidates.length > 0 ? candidates : allGroups).map(g => g.id));
    }
    // Inicializar buffer de nombres locales
    const init: Record<string, string> = {};
    allGroups.forEach(g => { init[g.id] = joistNames[g.id] ?? ''; });
    setNameEdit(init);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedSet = new Set(selectedJoistIds);
  const planGroups  = allGroups.filter(g => g.story === planStory);

  // Lista filtrada por el piso activo + filtros de sección/dirección
  const listGroups = allGroups.filter(g => {
    if (planStory && g.story !== planStory) return false;
    if (filterSection && g.sectionName !== filterSection) return false;
    if (filterDir     && g.direction   !== filterDir)     return false;
    return true;
  });

  function toggleAllList(select: boolean) {
    const ids = listGroups.map(g => g.id);
    if (select) {
      const next = new Set(selectedJoistIds);
      ids.forEach(id => next.add(id));
      selectAllJoists([...next]);
    } else {
      const remove = new Set(ids);
      selectAllJoists(selectedJoistIds.filter(id => !remove.has(id)));
    }
  }

  function selectStory(story: string, add: boolean) {
    const ids = allGroups.filter(g => g.story === story).map(g => g.id);
    if (add) {
      const next = new Set(selectedJoistIds);
      ids.forEach(id => next.add(id));
      selectAllJoists([...next]);
    } else {
      const remove = new Set(ids);
      selectAllJoists(selectedJoistIds.filter(id => !remove.has(id)));
    }
  }

  const storyCount   = (s: string) => allGroups.filter(g => g.story === s && selectedSet.has(g.id)).length;
  const storyTotal   = (s: string) => allGroups.filter(g => g.story === s).length;

  return (
    <div className="space-y-4">

      {/* ── Encabezado ────────────────────────────────────────────────────────── */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold text-brand-dark">Seleccionar Nervios</h2>
          <p className="text-sm text-brand-mid mt-1">
            Clic = seleccionar · Doble clic = renombrar · Sección angosta pre-seleccionada.
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-brand-accent">{selectedJoistIds.length}</div>
          <div className="text-xs text-brand-mid">de {allGroups.length} seleccionados</div>
        </div>
      </div>

      {/* ── Tabs ──────────────────────────────────────────────────────────────── */}
      <div className="flex gap-1 border-b border-brand-border">
        {([
          { id: 'plan'  as ViewTab, label: '🏗 Vista en Planta' },
          { id: 'lista' as ViewTab, label: '📋 Lista' },
        ]).map(t => (
          <button key={t.id} onClick={() => setViewTab(t.id)}
            className={`px-4 py-2 text-sm font-medium transition-all ${
              viewTab === t.id
                ? 'text-brand-accent border-b-2 border-brand-accent'
                : 'text-brand-mid hover:text-brand-dark'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Navegación de pisos ───────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-xs font-semibold text-brand-mid">Piso:</span>
        <div className="flex gap-1 flex-wrap">
          {stories.map(s => (
            <button key={s}
              onClick={() => setPlanStory(s)}
              className={`px-3 py-1 text-xs rounded-lg font-medium transition-all ${
                planStory === s
                  ? 'bg-brand-dark text-white'
                  : 'bg-brand-light text-brand-mid hover:bg-brand-border'}`}>
              {s}
              <span className="ml-1 opacity-60">
                {storyCount(s)}/{storyTotal(s)}
              </span>
            </button>
          ))}
        </div>

        {/* Acciones rápidas */}
        <div className="ml-auto flex gap-2 text-xs">
          <button className="text-brand-accent hover:underline"
            onClick={() => selectStory(planStory, true)}>
            Seleccionar piso
          </button>
          <span className="text-brand-border">|</span>
          <button className="text-brand-mid hover:underline"
            onClick={() => selectStory(planStory, false)}>
            Quitar piso
          </button>
          <span className="text-brand-border">|</span>
          <button className="text-brand-accent hover:underline"
            onClick={() => selectAllJoists(allGroups.map(g => g.id))}>
            Todo
          </button>
          <span className="text-brand-border">|</span>
          <button className="text-red-400 hover:underline" onClick={clearJoists}>
            Ninguno
          </button>
        </div>
      </div>

      {/* ── Vista en planta ───────────────────────────────────────────────────── */}
      {viewTab === 'plan' && (
        <BuildingPlanView
          beamGroups={planGroups}
          selectedIds={selectedJoistIds}
          beamNames={joistNames}
          axisLabelsX={axisLabelsX}
          axisLabelsY={axisLabelsY}
          onToggle={toggleJoistId}
          onRename={setJoistName}
          onAxisLabelX={setAxisLabelX}
          onAxisLabelY={setAxisLabelY}
          onRemoveAxisX={removeAxisLabelX}
          onRemoveAxisY={removeAxisLabelY}
        />
      )}

      {/* ── Vista lista ───────────────────────────────────────────────────────── */}
      {viewTab === 'lista' && (
        <div className="card">
          {/* Filtros adicionales */}
          <div className="card-body border-b border-brand-border py-3">
            <div className="flex flex-wrap gap-3 items-center">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-brand-mid">Sección:</span>
                <select className="input text-xs py-1 w-44"
                  value={filterSection} onChange={e => setFilterSection(e.target.value)}>
                  <option value="">Todas</option>
                  {sections.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-brand-mid">Dir:</span>
                <select className="input text-xs py-1 w-20"
                  value={filterDir} onChange={e => setFilterDir(e.target.value)}>
                  <option value="">Todas</option>
                  <option value="X">X</option>
                  <option value="Y">Y</option>
                </select>
              </div>
              <div className="ml-auto flex gap-2 text-xs">
                <span className="text-brand-mid">
                  {listGroups.filter(g => selectedSet.has(g.id)).length}/{listGroups.length} sel.
                </span>
                <button className="text-brand-accent hover:underline"
                  onClick={() => toggleAllList(true)}>Seleccionar</button>
                <span className="text-brand-border">|</span>
                <button className="text-brand-mid hover:underline"
                  onClick={() => toggleAllList(false)}>Quitar</button>
              </div>
            </div>
          </div>

          {/* Cabecera tabla */}
          <div className="grid grid-cols-[auto_2fr_1.5fr_1fr_auto] gap-3 px-4 py-2 bg-brand-light text-xs font-semibold text-brand-mid uppercase tracking-wide">
            <span className="w-5" />
            <span>Nombre</span>
            <span>Sección</span>
            <span>L (m)</span>
            <span>Dir</span>
          </div>

          {/* Filas */}
          <div className="divide-y divide-brand-border max-h-96 overflow-y-auto">
            {listGroups.length === 0 ? (
              <div className="p-6 text-center text-brand-mid text-sm">
                No hay elementos con el filtro actual
              </div>
            ) : listGroups.map(g => {
              const isSelected = selectedSet.has(g.id);
              return (
                <div key={g.id}
                  className={`grid grid-cols-[auto_2fr_1.5fr_1fr_auto] gap-3 px-4 py-2.5 items-center transition-colors ${
                    isSelected ? 'bg-blue-50' : 'hover:bg-brand-light/60'}`}>
                  <input type="checkbox" checked={isSelected}
                    onChange={() => toggleJoistId(g.id)}
                    className="w-4 h-4 rounded accent-brand-accent" />
                  <input
                    type="text"
                    placeholder={`N-${g.story}-${g.direction}`}
                    value={nameEdit[g.id] ?? ''}
                    onChange={e => setNameEdit(prev => ({ ...prev, [g.id]: e.target.value }))}
                    onBlur={() => setJoistName(g.id, nameEdit[g.id]?.trim() ?? '')}
                    className="input text-xs py-1 font-mono"
                  />
                  <span className="text-xs font-mono text-brand-mid">
                    {(g.sectionWidth*100).toFixed(0)}×{(g.sectionDepth*100).toFixed(0)}cm
                  </span>
                  <span className="text-xs font-mono text-brand-dark">
                    {g.totalLength.toFixed(2)}
                  </span>
                  <span className="text-xs text-brand-mid">{g.direction}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Navegación ────────────────────────────────────────────────────────── */}
      <div className="flex justify-between pt-2">
        <button className="btn-secondary" onClick={() => setJoistStep('config')}>← Configuración</button>
        <button
          className="btn-primary"
          disabled={selectedJoistIds.length === 0}
          onClick={() => setJoistStep('design')}>
          Diseñar ({selectedJoistIds.length}) →
        </button>
      </div>
    </div>
  );
}
