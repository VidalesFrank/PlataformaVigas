import type { BeamGroup, EnvelopePoint } from './index.js';
import type { RebarBar } from '../design/rebar.js';

// ─── Configuración del proyecto de nervios ────────────────────────────────────
export interface JoistConfig {
  fy:                  number;   // MPa — acero longitudinal
  fys:                 number;   // MPa — acero transversal (ganchos)
  cover:               number;   // mm  — recubrimiento libre a cara exterior del estribo
  typicalSupportWidth: number;   // m   — ancho típico de la viga apoyo
  selectedCases:       string[]; // combinaciones de carga a considerar
  selectedJoistIds:    string[]; // IDs de grupos a diseñar
}

// Los nervios comparten la misma estructura de agrupamiento ETABS que las vigas
export type JoistGroup = BeamGroup;

// ─── Zona de flexión por vano/apoyo ──────────────────────────────────────────
export interface JoistFlexureZone {
  label:      string;   // 'Apoyo Izquierdo', 'Vano 1', 'Apoyo Interior 1', etc.
  from:       number;   // m desde el inicio del nervio
  to:         number;
  Mu_pos:     number;   // kN·m — momento positivo máx en la zona
  Mu_neg:     number;   // kN·m — momento negativo máx (valor absoluto)
  // Cara inferior (corrida)
  n_bot:      number;   // barras inferiores requeridas
  phi_Mn_bot: number;   // kN·m — capacidad inferior
  ok_bot:     boolean;
  // Cara superior (bastón, 0 si Mu_neg ≈ 0)
  n_top:      number;   // barras superiores requeridas
  phi_Mn_top: number;   // kN·m — capacidad superior
  ok_top:     boolean;
  warnings:   string[];
}

// ─── Barra longitudinal de nervio ────────────────────────────────────────────
export interface JoistBarRun {
  bar:        RebarBar;
  count:      number;
  from:       number;   // m
  to:         number;   // m
  isBase:     boolean;  // true = corrida inferior | false = bastón superior
  hookLeft:   boolean;
  hookRight:  boolean;
  label:      string;
  // Empalmes (solo para corridas > 9 m)
  splices?:   number[];
  lapLength?: number;
  pieces?:    { from: number; to: number; length: number; isSplice: boolean }[];
}

// ─── Zona con ganchos de cortante ────────────────────────────────────────────
export interface JoistHookZone {
  from:       number;   // m
  to:         number;   // m
  Vu:         number;   // kN
  phi_Vc:     number;   // kN
  bar:        RebarBar; // barra del gancho
  legs:       number;   // ramas (generalmente 2 — un gancho cerrado)
  spacing:    number;   // cm — separación diseñada
  spacingMax: number;   // cm — separación máxima ACI
  phi_Vn:     number;   // kN
  ok:         boolean;
  label:      string;
}

// ─── Resultado completo del diseño de un nervio ───────────────────────────────
export interface JoistDesignResult {
  joistGroupId:   string;
  joistGroup:     JoistGroup;
  config:         JoistConfig;
  envelopePoints: EnvelopePoint[];
  flexureZones:   JoistFlexureZone[];
  bar:            RebarBar;        // calibre único seleccionado
  bottomBars:     JoistBarRun[];   // corrida inferior (1 BarRun con posibles empalmes)
  topBars:        JoistBarRun[];   // bastones superiores (0..N BarRuns)
  hookZones:      JoistHookZone[]; // zonas con ganchos de cortante
  ok:             boolean;
  warnings:       string[];
}
