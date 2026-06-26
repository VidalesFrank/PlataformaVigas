import { useEffect } from 'react';
import { useProjectStore } from '../../store/useProjectStore.js';
import { useJoistStore }   from '../../store/useJoistStore.js';

export function StepJoistConfig() {
  const { parsedModel } = useProjectStore();
  const {
    fy, fys, cover, typicalSupportWidth,
    selectedCases,
    setParam, toggleCase, selectAllCases, clearCases,
    setJoistStep,
  } = useJoistStore();

  const allCases = parsedModel?.loadCases ?? [];

  // Pre-seleccionar combinaciones gravitacionales al entrar por primera vez
  useEffect(() => {
    if (selectedCases.length === 0 && allCases.length > 0) {
      const gravityCases = allCases.filter(c => /_d/i.test(c) && !/envol/i.test(c));
      selectAllCases(gravityCases.length > 0 ? gravityCases : allCases);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-brand-dark">Configuración de Nervios</h2>
        <p className="text-sm text-brand-mid mt-1">
          Parámetros de diseño gravitacional ACI 318 para nervios (losas nervadas).
        </p>
      </div>

      {/* Materiales */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Acero de refuerzo</h3>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">fy longitudinal (MPa)</label>
              <input type="number" className="input"
                value={fy} min={280} max={520}
                onChange={e => setParam({ fy: Number(e.target.value) })} />
              <p className="text-xs text-brand-mid mt-1">ASTM A615 Gr 60 = 420 MPa</p>
            </div>
            <div>
              <label className="label">fys ganchos (MPa)</label>
              <input type="number" className="input"
                value={fys} min={280} max={520}
                onChange={e => setParam({ fys: Number(e.target.value) })} />
            </div>
          </div>
        </div>
      </div>

      {/* Geometría */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Geometría</h3>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Recubrimiento libre al gancho (mm)</label>
              <input type="number" className="input"
                value={cover} min={10} max={50}
                onChange={e => setParam({ cover: Number(e.target.value) })} />
              <p className="text-xs text-brand-mid mt-1">Típico 20 mm para nervio interior</p>
            </div>
            <div>
              <label className="label">Ancho típico de apoyo (m)</label>
              <input type="number" className="input"
                value={typicalSupportWidth} min={0.10} max={1.0} step={0.05}
                onChange={e => setParam({ typicalSupportWidth: Number(e.target.value) })} />
              <p className="text-xs text-brand-mid mt-1">Ancho de la viga portante</p>
            </div>
          </div>
        </div>
      </div>

      {/* Casos de carga */}
      <div className="card">
        <div className="card-header flex items-center justify-between">
          <h3 className="font-semibold text-brand-dark">Combinaciones de carga</h3>
          <div className="flex gap-2 text-xs">
            <button className="text-brand-accent hover:underline"
              onClick={() => selectAllCases(allCases)}>Todas</button>
            <span className="text-brand-border">|</span>
            <button className="text-brand-mid hover:underline"
              onClick={clearCases}>Ninguna</button>
          </div>
        </div>
        <div className="card-body">
          {allCases.length === 0 ? (
            <p className="text-xs text-brand-mid">
              No hay casos disponibles. Importe primero el modelo ETABS.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {allCases.map(c => (
                <button
                  key={c}
                  onClick={() => toggleCase(c)}
                  className={[
                    'px-2.5 py-1 rounded-lg text-xs font-mono border transition-all',
                    selectedCases.includes(c)
                      ? 'bg-brand-accent text-white border-brand-accent'
                      : 'bg-white text-brand-mid border-brand-border hover:border-brand-accent',
                  ].join(' ')}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
          <p className="text-xs text-brand-mid mt-2">
            {selectedCases.length} de {allCases.length} combinaciones seleccionadas ·
            <span className="ml-1 text-brand-dark">Solo diseño gravitacional (sin sismo)</span>
          </p>
        </div>
      </div>

      {/* Info modelo */}
      {parsedModel && (
        <div className="bg-brand-dark/5 rounded-xl p-4 text-xs text-brand-mid">
          <span className="font-semibold text-brand-dark">Modelo: </span>
          {parsedModel.model.stories.join(' · ')} ·{' '}
          {parsedModel.beamGroups.length} grupos ·{' '}
          {parsedModel.loadCases.length} casos de carga
        </div>
      )}

      <div className="flex justify-end pt-2">
        <button
          className="btn-primary"
          onClick={() => setJoistStep('select')}
        >
          Continuar — Seleccionar nervios →
        </button>
      </div>
    </div>
  );
}
