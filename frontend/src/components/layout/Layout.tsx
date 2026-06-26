import { useRef, type ReactNode } from 'react';
import { useProjectStore, type StructBimFile } from '../../store/useProjectStore.js';
import { StepIndicator }      from './StepIndicator.js';
import { JoistStepIndicator } from './JoistStepIndicator.js';

export function Layout({ children }: { children: ReactNode }) {
  const { error, setError, exportProject, importProject, appMode, setAppMode } = useProjectStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleSave() {
    const name = prompt('Nombre del proyecto:', 'mi-proyecto') ?? '';
    if (name.trim()) exportProject(name.trim());
  }

  function handleOpen() {
    fileInputRef.current?.click();
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target?.result as string) as StructBimFile;
        if (!data.version || !data.state) throw new Error('Archivo inválido');
        importProject(data);
        setError(null);
      } catch {
        setError('No se pudo abrir el archivo. Verifica que sea un proyecto .structbim.json válido.');
      } finally {
        // Limpiar el input para permitir abrir el mismo archivo dos veces
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="min-h-screen flex flex-col bg-brand-light">
      {/* ─── Header ────────────────────────────────────────────────────── */}
      <header className="bg-brand-dark text-white shadow-lg">
        <div className="max-w-screen-xl mx-auto px-6 py-4 flex items-center gap-4">
          {/* Logo */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-brand-accent flex items-center justify-center font-bold text-lg">
              S
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight tracking-tight">StructBIM</h1>
              <p className="text-xs text-gray-400 leading-tight">Despiece de Vigas · NSR-10</p>
            </div>
          </div>

          <div className="flex-1" />

          {/* Modo: Vigas / Nervios */}
          <div className="flex items-center rounded-lg bg-white/10 p-0.5 gap-0.5">
            {(['vigas', 'nervios'] as const).map(m => (
              <button
                key={m}
                onClick={() => setAppMode(m)}
                className={[
                  'px-3 py-1.5 rounded-md text-xs font-semibold transition-all capitalize',
                  appMode === m
                    ? 'bg-white text-brand-dark shadow-sm'
                    : 'text-gray-300 hover:text-white',
                ].join(' ')}
              >
                {m === 'vigas' ? 'Vigas' : 'Nervios'}
              </button>
            ))}
          </div>

          {/* Acciones de proyecto */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleOpen}
              title="Abrir proyecto guardado (.structbim.json)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium
                         bg-white/10 hover:bg-white/20 transition-colors text-white"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2}
                   viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round"
                      d="M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2M7 11l5 5 5-5M12 4v12"/>
              </svg>
              Abrir
            </button>

            <button
              onClick={handleSave}
              title="Guardar proyecto como archivo .structbim.json"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium
                         bg-brand-accent hover:bg-brand-accent/90 transition-colors text-white"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2}
                   viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round"
                      d="M12 4v12m0 0l-4-4m4 4l4-4M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2"/>
              </svg>
              Guardar
            </button>
          </div>

          {/* Etiquetas de norma */}
          <div className="hidden md:flex items-center gap-2 text-xs text-gray-400">
            <span className="px-2 py-1 rounded bg-white/10">NSR-10 C.21</span>
            <span className="px-2 py-1 rounded bg-white/10">ACI 318-14</span>
            <span className="px-2 py-1 rounded bg-white/10">ETABS</span>
          </div>
        </div>
      </header>

      {/* Input oculto para abrir archivos */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.structbim.json"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* ─── Step Indicator ─────────────────────────────────────────────── */}
      <div className="bg-white border-b border-brand-border shadow-sm">
        <div className="max-w-screen-xl mx-auto px-6 py-3">
          {appMode === 'vigas' ? <StepIndicator /> : <JoistStepIndicator />}
        </div>
      </div>

      {/* ─── Error global ───────────────────────────────────────────────── */}
      {error && (
        <div className="max-w-screen-xl mx-auto px-6 pt-4 w-full">
          <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-start gap-3">
            <span className="text-brand-error text-lg mt-0.5">⚠</span>
            <div className="flex-1 text-sm text-red-700">{error}</div>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600 text-lg leading-none">×</button>
          </div>
        </div>
      )}

      {/* ─── Main content ───────────────────────────────────────────────── */}
      <main className="flex-1 max-w-screen-xl mx-auto px-6 py-6 w-full">
        {children}
      </main>

      {/* ─── Footer ─────────────────────────────────────────────────────── */}
      <footer className="bg-white border-t border-brand-border mt-auto">
        <div className="max-w-screen-xl mx-auto px-6 py-3 flex items-center justify-between text-xs text-gray-400">
          <span>StructBIM · Diseño estructural de vigas según NSR-10</span>
          <span>Colombia · {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  );
}
