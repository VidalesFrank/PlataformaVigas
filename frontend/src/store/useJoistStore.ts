import { create } from 'zustand';
import type { JoistDesignApiResult, JoistStep } from '../types/joist.js';

interface JoistState {
  joistStep: JoistStep;
  setJoistStep: (s: JoistStep) => void;

  // ── Config ────────────────────────────────────────────────────────────────
  fy:                  number;
  fys:                 number;
  cover:               number;   // mm
  typicalSupportWidth: number;   // m
  selectedCases:       string[];
  selectedJoistIds:    string[];

  setParam: (p: Partial<{
    fy: number; fys: number; cover: number; typicalSupportWidth: number;
  }>) => void;

  toggleCase:     (c: string) => void;
  selectAllCases: (cases: string[]) => void;
  clearCases:     () => void;

  toggleJoistId:   (id: string) => void;
  selectAllJoists: (ids: string[]) => void;
  clearJoists:     () => void;

  // ── Nombres personalizados ────────────────────────────────────────────────
  joistNames:   Record<string, string>;
  setJoistName: (id: string, name: string) => void;

  // ── Results ───────────────────────────────────────────────────────────────
  joistResults:    JoistDesignApiResult[];
  setJoistResults: (r: JoistDesignApiResult[]) => void;

  isLoading: boolean;
  setLoading: (v: boolean) => void;
  error: string | null;
  setError: (e: string | null) => void;
}

export const useJoistStore = create<JoistState>()((set) => ({
  joistStep:    'config',
  setJoistStep: (s) => set({ joistStep: s }),

  fy:                  420,
  fys:                 420,
  cover:               20,
  typicalSupportWidth: 0.30,
  selectedCases:       [],
  selectedJoistIds:    [],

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

  joistNames:   {},
  setJoistName: (id, name) => set((s) => ({
    joistNames: { ...s.joistNames, [id]: name },
  })),

  joistResults:    [],
  setJoistResults: (r) => set({ joistResults: r }),

  isLoading: false,
  setLoading: (v) => set({ isLoading: v }),
  error: null,
  setError: (e) => set({ error: e }),
}));
