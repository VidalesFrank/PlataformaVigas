import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
  AppStep, ParsedModelResponse, ProjectConfig,
  BeamDesignApiResult, DuctilityLevel, CustomBeamGroup
} from '../types/index.js';
import { useJoistStore, type JoistSnapshot } from './useJoistStore.js';

const PROJECT_FILE_VERSION = '1.1';

export type AppMode = 'vigas' | 'nervios';

export interface StructBimFile {
  version:  string;
  name:     string;
  savedAt:  string;
  state: {
    appMode?:         AppMode;                          // añadido en v1.1
    currentStep:      AppStep;
    parsedModel:      ParsedModelResponse | null;
    customBeamGroups: CustomBeamGroup[];
    beamNames:        Record<string, string>;
    sectionOverrides: Record<string, { bCm: number; hCm: number }>;
    axisLabelsX:      Record<string, string>;
    axisLabelsY:      Record<string, string>;
    config:           ProjectConfig;
    designResults:    BeamDesignApiResult[];
    joist?:           JoistSnapshot;                    // añadido en v1.1
  };
}

interface ProjectState {
  appMode: AppMode;
  setAppMode: (m: AppMode) => void;

  currentStep: AppStep;
  setStep: (step: AppStep) => void;

  parsedModel: ParsedModelResponse | null;
  setParsedModel: (m: ParsedModelResponse) => void;

  customBeamGroups:    CustomBeamGroup[];
  addCustomGroup:      (g: CustomBeamGroup) => void;
  removeCustomGroup:   (id: string) => void;
  updateCustomGroup:   (id: string, changes: Partial<CustomBeamGroup>) => void;
  clearCustomGroups:   () => void;

  beamNames:   Record<string, string>;
  axisLabelsX: Record<string, string>;
  axisLabelsY: Record<string, string>;
  setBeamName:      (id: string, name: string) => void;
  setAxisLabelX:    (coord: number, label: string) => void;
  setAxisLabelY:    (coord: number, label: string) => void;
  removeAxisLabelX: (coord: number) => void;
  removeAxisLabelY: (coord: number) => void;

  config: ProjectConfig;
  setConfig: (c: Partial<ProjectConfig>) => void;
  setDuctility: (d: DuctilityLevel) => void;
  toggleCase: (c: string) => void;
  selectAllCases: () => void;
  clearCases: () => void;
  toggleBeam: (id: string) => void;
  selectAllBeams: () => void;
  clearBeams: () => void;
  selectBeamsBySection: (sectionName: string) => void;

  designResults: BeamDesignApiResult[];
  setDesignResults: (r: BeamDesignApiResult[]) => void;

  sectionOverrides: Record<string, { bCm: number; hCm: number }>;
  setSectionOverride: (beamId: string, dims: { bCm: number; hCm: number }) => void;
  clearSectionOverride: (beamId: string) => void;

  isLoading: boolean;
  setLoading: (v: boolean) => void;
  error: string | null;
  setError: (e: string | null) => void;

  // ─── Proyecto: guardar / abrir ─────────────────────────────────────────────
  exportProject: (name?: string) => void;
  importProject: (file: StructBimFile) => void;
}

const DEFAULT_CONFIG: ProjectConfig = {
  ductility: 'DES',
  fy: 420,
  fys: 420,
  cover: 40,
  selectedCases: [],
  selectedBeamIds: [],
};

export const useProjectStore = create<ProjectState>()(
  persist(
    (set, get) => ({
      appMode: 'vigas',
      setAppMode: (m) => set({ appMode: m }),

      currentStep: 'import',
      setStep: (step) => set({ currentStep: step }),

      parsedModel: null,
      setParsedModel: (m) => set({ parsedModel: m }),

      customBeamGroups: [],
      addCustomGroup:    (g) => set(s => ({ customBeamGroups: [...s.customBeamGroups, g] })),
      removeCustomGroup: (id) => set(s => ({ customBeamGroups: s.customBeamGroups.filter(g => g.id !== id) })),
      updateCustomGroup: (id, ch) => set(s => ({
        customBeamGroups: s.customBeamGroups.map(g => g.id === id ? { ...g, ...ch } : g)
      })),
      clearCustomGroups: () => set({ customBeamGroups: [] }),

      beamNames:   {},
      axisLabelsX: {},
      axisLabelsY: {},
      setBeamName:   (id, name) => set(s => ({ beamNames: { ...s.beamNames, [id]: name } })),
      setAxisLabelX: (coord, label) => set(s => ({
        axisLabelsX: { ...s.axisLabelsX, [(Math.round(coord*100)/100).toFixed(2)]: label }
      })),
      setAxisLabelY: (coord, label) => set(s => ({
        axisLabelsY: { ...s.axisLabelsY, [(Math.round(coord*100)/100).toFixed(2)]: label }
      })),
      removeAxisLabelX: (coord) => set(s => {
        const next = { ...s.axisLabelsX };
        delete next[(Math.round(coord*100)/100).toFixed(2)];
        return { axisLabelsX: next };
      }),
      removeAxisLabelY: (coord) => set(s => {
        const next = { ...s.axisLabelsY };
        delete next[(Math.round(coord*100)/100).toFixed(2)];
        return { axisLabelsY: next };
      }),

      config: { ...DEFAULT_CONFIG },
      setConfig: (c) => set(s => ({ config: { ...s.config, ...c } })),
      setDuctility: (d) => set(s => ({ config: { ...s.config, ductility: d } })),

      toggleCase: (c) => set(s => {
        const cases = s.config.selectedCases.includes(c)
          ? s.config.selectedCases.filter(x => x !== c)
          : [...s.config.selectedCases, c];
        return { config: { ...s.config, selectedCases: cases } };
      }),
      selectAllCases: () => set(s => ({
        config: { ...s.config, selectedCases: s.parsedModel?.loadCases ?? [] }
      })),
      clearCases: () => set(s => ({ config: { ...s.config, selectedCases: [] } })),

      toggleBeam: (id) => set(s => {
        const ids = s.config.selectedBeamIds.includes(id)
          ? s.config.selectedBeamIds.filter(x => x !== id)
          : [...s.config.selectedBeamIds, id];
        return { config: { ...s.config, selectedBeamIds: ids } };
      }),
      selectAllBeams: () => set(s => ({
        config: { ...s.config, selectedBeamIds: s.parsedModel?.beamGroups.map(g => g.id) ?? [] }
      })),
      clearBeams: () => set(s => ({ config: { ...s.config, selectedBeamIds: [] } })),
      selectBeamsBySection: (sectionName) => set(s => {
        const ids = (s.parsedModel?.beamGroups ?? [])
          .filter(g => g.sectionName === sectionName)
          .map(g => g.id);
        const current = new Set(s.config.selectedBeamIds);
        ids.forEach(id => current.add(id));
        return { config: { ...s.config, selectedBeamIds: [...current] } };
      }),

      designResults: [],
      setDesignResults: (r) => set({ designResults: r }),

      sectionOverrides: {},
      setSectionOverride: (id, dims) => set(s => ({
        sectionOverrides: { ...s.sectionOverrides, [id]: dims }
      })),
      clearSectionOverride: (id) => set(s => {
        const next = { ...s.sectionOverrides };
        delete next[id];
        return { sectionOverrides: next };
      }),

      isLoading: false,
      setLoading: (v) => set({ isLoading: v }),
      error: null,
      setError: (e) => set({ error: e }),

      // ── Exportar proyecto a archivo .structbim.json ─────────────────────────
      exportProject: (name) => {
        const s = get();
        const projectName = name?.trim() || 'proyecto-structbim';

        const file: StructBimFile = {
          version: PROJECT_FILE_VERSION,
          name:    projectName,
          savedAt: new Date().toISOString(),
          state: {
            appMode:          s.appMode,
            currentStep:      s.currentStep,
            parsedModel:      s.parsedModel,
            customBeamGroups: s.customBeamGroups,
            beamNames:        s.beamNames,
            sectionOverrides: s.sectionOverrides,
            axisLabelsX:      s.axisLabelsX,
            axisLabelsY:      s.axisLabelsY,
            config:           s.config,
            designResults:    s.designResults,
            joist:            useJoistStore.getState().getSnapshot(),
          },
        };

        const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = `${projectName.replace(/\s+/g, '-')}.structbim.json`;
        a.click();
        URL.revokeObjectURL(url);
      },

      // ── Importar proyecto desde archivo ─────────────────────────────────────
      importProject: (file) => {
        const { state: st } = file;
        set({
          appMode:          st.appMode          ?? 'vigas',
          currentStep:      st.currentStep      ?? 'import',
          parsedModel:      st.parsedModel      ?? null,
          customBeamGroups: st.customBeamGroups ?? [],
          beamNames:        st.beamNames        ?? {},
          sectionOverrides: st.sectionOverrides ?? {},
          axisLabelsX:      st.axisLabelsX      ?? {},
          axisLabelsY:      st.axisLabelsY      ?? {},
          config:           { ...DEFAULT_CONFIG, ...(st.config ?? {}) },
          designResults:    st.designResults    ?? [],
        });
        useJoistStore.getState().applySnapshot(st.joist ?? {});
      },
    }),
    {
      name: 'structbim-project',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        appMode:          s.appMode,
        currentStep:      s.currentStep,
        parsedModel:      s.parsedModel
          ? { ...s.parsedModel, frameElements: [] }
          : null,
        customBeamGroups: s.customBeamGroups,
        beamNames:        s.beamNames,
        sectionOverrides: s.sectionOverrides,
        axisLabelsX:      s.axisLabelsX,
        axisLabelsY:      s.axisLabelsY,
        config:           s.config,
        // designResults excluido de localStorage (puede superar el límite de ~5 MB)
      }),
    }
  )
);
