import { useProjectStore } from '../../store/useProjectStore.js';
import type { AppStep } from '../../types/index.js';

const STEPS: { id: AppStep; label: string; short: string }[] = [
  { id: 'import',   label: 'Importar ETABS',     short: '1' },
  { id: 'config',   label: 'Configurar',          short: '2' },
  { id: 'beams',    label: 'Seleccionar Vigas',   short: '3' },
  { id: 'envelope', label: 'Combinaciones',        short: '4' },
  { id: 'design',   label: 'Diseño NSR-10',       short: '5' },
  { id: 'export',   label: 'Exportar',            short: '6' },
];

export function StepIndicator() {
  const { currentStep, setStep, parsedModel, config, designResults } = useProjectStore();

  const currentIdx = STEPS.findIndex(s => s.id === currentStep);

  function canNavigate(stepId: AppStep): boolean {
    if (stepId === 'import') return true;
    if (!parsedModel) return false;
    if (stepId === 'config') return true;
    if (stepId === 'beams') return true;
    if (stepId === 'envelope') return config.selectedBeamIds.length > 0;
    if (stepId === 'design') return config.selectedCases.length > 0;
    if (stepId === 'export') return designResults.length > 0;
    return false;
  }

  return (
    <nav className="flex items-center gap-0.5">
      {STEPS.map((step, idx) => {
        const isDone    = idx < currentIdx;
        const isActive  = step.id === currentStep;
        const canNav    = canNavigate(step.id);

        return (
          <div key={step.id} className="flex items-center">
            <button
              onClick={() => canNav && setStep(step.id)}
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
              <span className={[
                'mx-1 text-xs',
                idx < currentIdx ? 'text-brand-ok' : 'text-brand-border'
              ].join(' ')}>›</span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
