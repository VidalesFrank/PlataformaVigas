import { useProjectStore } from '../../store/useProjectStore.js';

export function Step2Config() {
  const { config, setConfig, setDuctility, setStep, parsedModel } = useProjectStore();

  function handleNext() {
    setStep('beams');
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-brand-dark">Configuración del proyecto</h2>
        <p className="text-sm text-brand-mid mt-1">
          Parámetros de diseño aplicados a todas las vigas del proyecto.
        </p>
      </div>

      {/* Ductilidad */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Nivel de ductilidad — NSR-10</h3>
        </div>
        <div className="card-body space-y-3">
          <p className="text-xs text-brand-mid">
            Define los requisitos sísmicos del sistema estructural según el Título A de la NSR-10.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {[
              {
                id: 'DES' as const,
                label: 'DES — Ductilidad Especial',
                desc: 'Zonas de alta amenaza sísmica. Requisitos más estrictos: cortante de diseño por Mpr, Vc=0 en zonas confinadas, s_max=d/4, 6db, 150mm.',
                color: 'blue',
              },
              {
                id: 'DMO' as const,
                label: 'DMO — Ductilidad Moderada',
                desc: 'Zonas de amenaza sísmica moderada. Requisitos intermedios: s_max=d/4, 8db, 24db_est, 300mm. Vc activo en zonas confinadas.',
                color: 'gray',
              },
            ].map(opt => (
              <button
                key={opt.id}
                onClick={() => setDuctility(opt.id)}
                className={[
                  'text-left p-4 rounded-xl border-2 transition-all',
                  config.ductility === opt.id
                    ? 'border-brand-accent bg-blue-50 shadow-sm'
                    : 'border-brand-border hover:border-brand-mid bg-white',
                ].join(' ')}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-sm text-brand-dark">{opt.id}</span>
                  <div className={[
                    'w-4 h-4 rounded-full border-2 flex items-center justify-center',
                    config.ductility === opt.id ? 'border-brand-accent' : 'border-brand-border',
                  ].join(' ')}>
                    {config.ductility === opt.id && (
                      <div className="w-2 h-2 rounded-full bg-brand-accent" />
                    )}
                  </div>
                </div>
                <p className="text-xs font-semibold text-brand-dark mb-1">{opt.label}</p>
                <p className="text-xs text-brand-mid leading-relaxed">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>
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
              <input
                type="number"
                className="input"
                value={config.fy}
                min={280} max={520}
                onChange={e => setConfig({ fy: Number(e.target.value) })}
              />
              <p className="text-xs text-brand-mid mt-1">Acero ASTM A615 Grado 60 = 420 MPa</p>
            </div>
            <div>
              <label className="label">fys estribos (MPa)</label>
              <input
                type="number"
                className="input"
                value={config.fys}
                min={280} max={520}
                onChange={e => setConfig({ fys: Number(e.target.value) })}
              />
              <p className="text-xs text-brand-mid mt-1">Mismo grado que longitudinal</p>
            </div>
          </div>
        </div>
      </div>

      {/* Recubrimiento */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark">Recubrimiento</h3>
        </div>
        <div className="card-body">
          <div className="max-w-xs">
            <label className="label">Recubrimiento libre al exterior del estribo (mm)</label>
            <input
              type="number"
              className="input"
              value={config.cover}
              min={20} max={75}
              onChange={e => setConfig({ cover: Number(e.target.value) })}
            />
            <p className="text-xs text-brand-mid mt-1">
              NSR-10 C.20.6.1: 40mm para elementos en contacto con el suelo,
              40mm para interiores sin exposición.
            </p>
          </div>
        </div>
      </div>

      {/* Modelo cargado */}
      {parsedModel && (
        <div className="bg-brand-dark/5 rounded-xl p-4 text-xs text-brand-mid">
          <span className="font-semibold text-brand-dark">Modelo: </span>
          {parsedModel.model.stories.join(' · ')} ·{' '}
          {parsedModel.beamGroups.length} vigas agrupadas ·{' '}
          {parsedModel.loadCases.length} casos de carga
        </div>
      )}

      <div className="flex justify-between pt-2">
        <button className="btn-secondary" onClick={() => setStep('import')}>← Atrás</button>
        <button className="btn-primary" onClick={handleNext}>
          Continuar — Seleccionar vigas →
        </button>
      </div>
    </div>
  );
}
