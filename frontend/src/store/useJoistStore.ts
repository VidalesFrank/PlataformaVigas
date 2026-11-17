import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { JoistDesignApiResult, JoistStep } from '../types/joist.js';

export interface JoistSnapshot {
  joistStep:           JoistStep;
  fy:                  number;
  fys:                 number;
  cover:               number;
  typicalSupportWidth: number;
  selectedCases:       string[];
  selectedJoistIds:    string[];
  joistNames:          Record<string, string>;
  joistResults:        JoistDesignApiResult[];
}

interface JoistState extends JoistSnapshot {
  setJoistStep: (s: JoistStep) => void;

  setParam: (p: Partial<{
    fy: number; fys: number; cover: number; typicalSupportWidth: number;
  }>) => void;

  toggleCase:     (c: string) => void;
  selectAllCases: (cases: string[]) => void;
  clearCases:     () => void;

  toggleJoistId:   (id: string) => void;
  selectAllJoists: (ids: string[]) => void;
  clearJoists:     () => void;

  setJoistName: (id: string, name: string) => void;

  setJoistResults: (r: JoistDesignApiResult[]) => void;

  isLoading: boolean;
  setLoading: (v: boolean) => void;
  error: string | null;
  setError: (e: string | null) => void;

  // ─── Snapshot / hidrate (para serializar junto con el proyecto) ─────────────
  getSnapshot:    () => JoistSnapshot;
  applySnapshot:  (snap: Partial<JoistSnapshot>) => void;
}

const DEFAULTS: JoistSnapshot = {
  joistStep:           'config',
  fy:                  420,
  fys:                 420,
  cover:               20,
  typicalSupportWidth: 0.30,
  selectedCases:       [],
  selectedJoistIds:    [],
  joistNames:          {},
  joistResults:        [],
};

export const useJoistStore = create<JoistState>()(
  persist(
    (set, get) => ({
      ...DEFAULTS,

      setJoistStep: (s) => set({ joistStep: s }),

      setParam: (p) => set((s) => ({ ...s, ...p })),

      toggleCase: (c) => set((s) => ({
        selectedCases: s.selectedCases.includes(c)
          ? s.selectedCases.filter(x => x !== c)
          : [...s.selectedCases, c],
      })),
      selectAllCases: (cases) => set({ selectedCases: cases }),
      clearCases:     ()      => set({ selectedCases: [] }),

      toggleJoistId: (id) => set((s) => ({
        selectedJoistIds: s.selectedJoistIds.includes(id)
          ? s.selectedJoistIds.filter(x => x !== id)
          : [...s.selectedJoistIds, id],
      })),
      selectAllJoists: (ids) => set({ selectedJoistIds: ids }),
      clearJoists:     ()    => set({ selectedJoistIds: [] }),

      setJoistName: (id, name) => set((s) => ({
        joistNames: { ...s.joistNames, [id]: name },
      })),

      setJoistResults: (r) => set({ joistResults: r }),

      isLoading: false,
      setLoading: (v) => set({ isLoading: v }),
      error: null,
      setError: (e) => set({ error: e }),

      getSnapshot: () => {
        const s = get();
        return {
          joistStep:           s.joistStep,
          fy:                  s.fy,
          fys:                 s.fys,
          cover:               s.cover,
          typicalSupportWidth: s.typicalSupportWidth,
          selectedCases:       s.selectedCases,
          selectedJoistIds:    s.selectedJoistIds,
          joistNames:          s.joistNames,
          joistResults:        s.joistResults,
        };
      },
      applySnapshot: (snap) => set({
        joistStep:           snap.joistStep           ?? DEFAULTS.joistStep,
        fy:                  snap.fy                  ?? DEFAULTS.fy,
        fys:                 snap.fys                 ?? DEFAULTS.fys,
        cover:               snap.cover               ?? DEFAULTS.cover,
        typicalSupportWidth: snap.typicalSupportWidth ?? DEFAULTS.typicalSupportWidth,
        selectedCases:       snap.selectedCases       ?? DEFAULTS.selectedCases,
        selectedJoistIds:    snap.selectedJoistIds    ?? DEFAULTS.selectedJoistIds,
        joistNames:          snap.joistNames          ?? DEFAULTS.joistNames,
        joistResults:        snap.joistResults        ?? DEFAULTS.joistResults,
      }),
    }),
    {
      name: 'structbim-joist',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        joistStep:           s.joistStep,
        fy:                  s.fy,
        fys:                 s.fys,
        cover:               s.cover,
        typicalSupportWidth: s.typicalSupportWidth,
        selectedCases:       s.selectedCases,
        selectedJoistIds:    s.selectedJoistIds,
        joistNames:          s.joistNames,
        // joistResults excluido de localStorage (puede superar el límite de ~5 MB)
      }),
    }
  )
);
