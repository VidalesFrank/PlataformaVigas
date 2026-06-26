import { useProjectStore }    from '../store/useProjectStore.js';
import { useJoistStore }      from '../store/useJoistStore.js';
import { Step1Import }        from './steps/Step1Import.js';
import { Step2Config }        from './steps/Step2Config.js';
import { Step3Beams }         from './steps/Step3Beams.js';
import { Step4Envelope }      from './steps/Step4Envelope.js';
import { Step5Design }        from './steps/Step5Design.js';
import { Step6Export }        from './steps/Step6Export.js';
import { StepJoistConfig }    from './steps/StepJoistConfig.js';
import { StepJoistSelect }    from './steps/StepJoistSelect.js';
import { StepJoistDesign }    from './steps/StepJoistDesign.js';
import { StepJoistExport }    from './steps/StepJoistExport.js';

export function MainPage() {
  const { currentStep, appMode, parsedModel } = useProjectStore();
  const { joistStep }                          = useJoistStore();

  if (appMode === 'nervios') {
    // Si no hay modelo cargado, pedir que importen primero
    if (!parsedModel) return <Step1Import />;

    return (
      <>
        {joistStep === 'config' && <StepJoistConfig />}
        {joistStep === 'select' && <StepJoistSelect />}
        {joistStep === 'design' && <StepJoistDesign />}
        {joistStep === 'export' && <StepJoistExport />}
      </>
    );
  }

  return (
    <>
      {currentStep === 'import'   && <Step1Import />}
      {currentStep === 'config'   && <Step2Config />}
      {currentStep === 'beams'    && <Step3Beams />}
      {currentStep === 'envelope' && <Step4Envelope />}
      {currentStep === 'design'   && <Step5Design />}
      {currentStep === 'export'   && <Step6Export />}
    </>
  );
}
