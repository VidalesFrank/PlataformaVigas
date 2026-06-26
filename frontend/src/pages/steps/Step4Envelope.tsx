import { useProjectStore } from '../../store/useProjectStore.js';

// Categorías para agrupar los casos de carga
const CASE_CATEGORIES: { label: string; pattern: RegExp; color: string }[] = [
  { label: 'Gravity (CM/CV)',      pattern: /cm|cv|cargaviva|pesoprior|sobreimp/i, color: 'bg-green-100 text-green-800' },
  { label: 'Sismo X',             pattern: /sx|ortx|sismox/i,                     color: 'bg-blue-100 text-blue-800' },
  { label: 'Sismo Y',             pattern: /sy|orty|sismoy/i,                     color: 'bg-purple-100 text-purple-800' },
  { label: 'Combinaciones (NSR)', pattern: /_d\)/i,                               color: 'bg-amber-100 text-amber-800' },
  { label: 'Envolventes',         pattern: /envol/i,                              color: 'bg-red-100 text-red-800' },
];

function getCategory(caseName: string) {
  for (const cat of CASE_CATEGORIES) {
    if (cat.pattern.test(caseName)) return cat;
  }
  return { label: 'Otros', pattern: /x/, color: 'bg-gray-100 text-gray-700' };
}

export function Step4Envelope() {
  const {
    parsedModel, config,
    toggleCase, selectAllCases, clearCases,
    setStep,
  } = useProjectStore();

  const loadCases = parsedModel?.loadCases ?? [];
  const selectedSet = new Set(config.selectedCases);

  // Agrupar por categoría
  const grouped = new Map<string, { cases: string[]; color: string }>();
  for (const c of loadCases) {
    const cat = getCategory(c);
    if (!grouped.has(cat.label)) grouped.set(cat.label, { cases: [], color: cat.color });
    grouped.get(cat.label)!.cases.push(c);
  }

  // Selección rápida: solo combinaciones de diseño (las que terminan en _d)
  function selectDesignCombos() {
    clearCases();
    loadCases
      .filter(c => /_d\)/.test(c) && !/envol/i.test(c))
      .forEach(c => { if (!selectedSet.has(c)) toggleCase(c); });
  }

  function selectEnvelopes() {
    clearCases();
    loadCases.filter(c => /envol/i.test(c)).forEach(c => { if (!selectedSet.has(c)) toggleCase(c); });
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold text-brand-dark">Combinaciones de carga</h2>
          <p className="text-sm text-brand-mid mt-1">
            Seleccione los casos con los que se calculará la envolvente de diseño.
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-brand-accent">{config.selectedCases.length}</div>
          <div className="text-xs text-brand-mid">casos seleccionados</div>
        </div>
      </div>

      {/* Acciones rápidas */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark text-sm">Selección rápida</h3>
        </div>
        <div className="card-body">
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary text-xs" onClick={clearCases}>
              Limpiar
            </button>
            <button className="btn-secondary text-xs" onClick={selectEnvelopes}>
              Solo envolventes ETABS
            </button>
            <button className="btn-secondary text-xs" onClick={selectDesignCombos}>
              Combinaciones NSR-10 (_d)
            </button>
            <button className="btn-primary text-xs" onClick={selectAllCases}>
              Todos los casos ({loadCases.length})
            </button>
          </div>
          <p className="text-xs text-brand-mid mt-3">
            <span className="font-semibold text-brand-dark">Recomendado:</span>{' '}
            Si ETABS ya calculó las envolventes <code className="font-mono bg-brand-light px-1 rounded">EnvolventeFlexión</code> y{' '}
            <code className="font-mono bg-brand-light px-1 rounded">EnvolventeCortanteVigas</code>, selecciónelas directamente
            para mayor precisión. Si prefiere recalcular, seleccione las combinaciones <code className="font-mono bg-brand-light px-1 rounded">_d</code>.
          </p>
        </div>
      </div>

      {/* Casos por categoría */}
      <div className="grid md:grid-cols-2 gap-4">
        {[...grouped.entries()].map(([catLabel, { cases, color }]) => {
          const catSelected = cases.filter(c => selectedSet.has(c)).length;
          const allCatSelected = catSelected === cases.length;

          return (
            <div key={catLabel} className="card">
              <div className="card-header flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${color}`}>
                    {catLabel}
                  </span>
                  <span className="text-xs text-brand-mid">{catSelected}/{cases.length}</span>
                </div>
                <button
                  className="text-xs text-brand-accent hover:underline"
                  onClick={() => {
                    if (allCatSelected) cases.forEach(c => { if (selectedSet.has(c)) toggleCase(c); });
                    else cases.forEach(c => { if (!selectedSet.has(c)) toggleCase(c); });
                  }}
                >
                  {allCatSelected ? 'Quitar todos' : 'Seleccionar todos'}
                </button>
              </div>
              <div className="card-body">
                <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                  {cases.map(c => (
                    <label
                      key={c}
                      className="flex items-center gap-2 cursor-pointer hover:bg-brand-light rounded-lg px-2 py-1 transition-colors group"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSet.has(c)}
                        onChange={() => toggleCase(c)}
                        className="w-3.5 h-3.5 rounded accent-brand-accent flex-shrink-0"
                      />
                      <span className="text-xs font-mono text-brand-dark group-hover:text-brand-accent transition-colors truncate">
                        {c}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {config.selectedCases.length > 0 && (
        <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-3 text-sm">
          <span className="font-semibold text-green-800">Envolvente lista: </span>
          <span className="text-green-700">
            {config.selectedCases.length} caso{config.selectedCases.length !== 1 ? 's' : ''} seleccionado{config.selectedCases.length !== 1 ? 's' : ''}.
            Se calculará la envolvente de M3 y V2 en {config.selectedBeamIds.length} viga{config.selectedBeamIds.length !== 1 ? 's' : ''}.
          </span>
        </div>
      )}

      <div className="flex justify-between">
        <button className="btn-secondary" onClick={() => setStep('beams')}>← Atrás</button>
        <button
          className="btn-primary"
          disabled={config.selectedCases.length === 0}
          onClick={() => setStep('design')}
        >
          Continuar — Ejecutar diseño NSR-10 →
        </button>
      </div>
    </div>
  );
}
