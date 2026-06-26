import { useJoistStore }   from '../../store/useJoistStore.js';
import { useProjectStore } from '../../store/useProjectStore.js';
import type { JoistStep }  from '../../types/joist.js';

const STEPS: { id: JoistStep; label: string; short: string }[] = [
  { id: 'config', label: 'Configurar',  short: '1' },
  { id: 'select', label: 'Seleccionar', short: '2' },
  { id: 'design', label: 'Diseño',      short: '3' },
  { id: 'export', label: 'Exportar',    short: '4' },
];

export function JoistStepIndicator() {
  const { joistStep, setJoistStep, joistResults, selectedJoistIds } = useJoistStore();
  const { parsedModel } = useProjectStore();

  const currentIdx = STEPS.findIndex(s => s.id === joistStep);

  function canNavigate(stepId: JoistStep): boolean {
    if (stepId === 'config') return true;
    if (!parsedModel) return false;
    if (stepId === 'select') return true;
    if (stepId === 'design') return selectedJoistIds.length > 0;
    if (stepId === 'export') return joistResults.length > 0;
    return false;
  }

  return (
    <nav className="flex items-center gap-0.5">
      {STEPS.map((step, idx) => {
        const isDone   = idx < currentIdx;
        const isActive = step.id === joistStep;
        const canNav   = canNavigate(step.id);

        return (
          <div key={step.id} className="flex items-center">
            <button
              onClick={() => canNav && setJoistStep(step.id)}
              disabled={!canNav}
              className={[
                'flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all',
                isActive  ? 'bg-brand-accent text-white shadow-sm' :
                isDone    ? 'text-brand-dark hover:bg-brand-light' :
                canNav    ? 'text-brand-mid hover:bg-brand-light' :
                            'text-brand-border cursor-not-allowed',
              ].join(' ')}
            >
              <span className={[
                'w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold',
                isActive ? 'bg-white/20' :
                isDone   ? 'bg-brand-ok text-white' :
                           'bg-brand-border text-brand-mid',
              ].join(' ')}>
                {isDone ? '✓' : step.short}
              </span>
              <span className="hidden md:inline">{step.label}</span>
            </button>
            {idx < STEPS.length - 1 && (
              <span className={['mx-1 text-xs', idx < currentIdx ? 'text-brand-ok' : 'text-brand-border'].join(' ')}>›</span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
