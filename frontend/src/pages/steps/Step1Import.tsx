import { useState, useRef } from 'react';
import { useProjectStore } from '../../store/useProjectStore.js';
import type { ParsedModelResponse } from '../../types/index.js';

export function Step1Import() {
  const { setParsedModel, setStep, setLoading, setError, isLoading } = useProjectStore();
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<ParsedModelResponse | null>(null);
  const [fileName, setFileName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    if (!file.name.endsWith('.xlsx') && !file.name.endsWith('.xls')) {
      setError('Por favor seleccione un archivo Excel (.xlsx) exportado de ETABS');
      return;
    }
    setFileName(file.name);
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json() as { error: string };
        throw new Error(err.error);
      }
      const data = await res.json() as ParsedModelResponse;
      setPreview(data);
      setParsedModel(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error cargando archivo');
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Encabezado */}
      <div>
        <h2 className="text-2xl font-bold text-brand-dark">Importar modelo ETABS</h2>
        <p className="text-sm text-brand-mid mt-1">
          Cargue el archivo Excel exportado desde ETABS con las tablas del modelo.
        </p>
      </div>

      {/* Zona de carga */}
      <div
        className={[
          'relative border-2 border-dashed rounded-2xl p-12 text-center transition-all cursor-pointer',
          dragOver ? 'border-brand-accent bg-blue-50' : 'border-brand-border hover:border-brand-accent hover:bg-blue-50/30',
          isLoading ? 'pointer-events-none opacity-60' : '',
        ].join(' ')}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
        />

        {isLoading ? (
          <div className="space-y-3">
            <div className="w-12 h-12 mx-auto border-4 border-brand-accent border-t-transparent rounded-full animate-spin" />
            <p className="text-brand-mid font-medium">Procesando modelo ETABS...</p>
            <p className="text-xs text-gray-400">Agrupando vigas colineales y extrayendo fuerzas</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="w-16 h-16 mx-auto bg-brand-light border-2 border-brand-border rounded-2xl flex items-center justify-center text-3xl">
              📊
            </div>
            <div>
              <p className="text-brand-dark font-semibold">
                {fileName || 'Arrastre el archivo aquí'}
              </p>
              <p className="text-sm text-brand-mid mt-1">
                o haga clic para seleccionar · Excel exportado de ETABS (.xlsx)
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Guía de exportación */}
      <div className="card">
        <div className="card-header">
          <h3 className="font-semibold text-sm text-brand-dark">
            Tablas requeridas en el archivo ETABS
          </h3>
        </div>
        <div className="card-body">
          <div className="grid grid-cols-2 gap-2 text-xs text-brand-mid">
            {[
              'Beam Object Connectivity',
              'Frame Assigns - Sect Prop',
              'Frame Sec Def - Conc Rect',
              'Mat Prop - Concrete Data',
              'Point Object Connectivity',
              'Element Forces - Beams',
            ].map(t => (
              <div key={t} className="flex items-center gap-2">
                <span className="text-brand-ok">✓</span>
                <span className="font-mono">{t}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Preview del modelo */}
      {preview && (
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <h3 className="font-semibold text-brand-dark">Modelo cargado exitosamente</h3>
            <span className="badge-ok">✓ Procesado</span>
          </div>
          <div className="card-body space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: 'Pisos', value: preview.model.stories.length },
                { label: 'Vigas (grupos)', value: preview.beamGroups.length },
                { label: 'Elem. Frame', value: preview.model.totalBeamElements },
                { label: 'Casos de carga', value: preview.loadCases.length },
              ].map(item => (
                <div key={item.label} className="bg-brand-light rounded-xl p-4 text-center">
                  <div className="text-2xl font-bold text-brand-dark">{item.value}</div>
                  <div className="text-xs text-brand-mid mt-1">{item.label}</div>
                </div>
              ))}
            </div>

            <div>
              <p className="label">Pisos detectados</p>
              <div className="flex flex-wrap gap-2">
                {preview.model.stories.map(s => (
                  <span key={s} className="px-3 py-1 bg-brand-dark text-white text-xs rounded-lg font-medium">
                    {s}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <p className="label">Secciones de viga</p>
              <div className="flex flex-col gap-1">
                {preview.model.sections
                  .filter(s => s.designType === 'Beam')
                  .map(s => (
                    <div key={s.name} className="flex items-center justify-between text-xs bg-brand-light rounded-lg px-3 py-2">
                      <span className="font-mono font-medium text-brand-dark">{s.name}</span>
                      <span className="text-brand-mid">
                        b={Math.round(s.width * 100)}cm · h={Math.round(s.depth * 100)}cm · f'c={s.fc}MPa
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button className="btn-primary" onClick={() => setStep('config')}>
                Continuar — Configurar proyecto →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
