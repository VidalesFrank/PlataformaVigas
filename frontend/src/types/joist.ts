import type { EnvelopePoint } from './index.js';

export type { EnvelopePoint };

export interface JoistApiFlexureZone {
  label:      string;
  from:       number;
  to:         number;
  Mu_pos:     number;
  Mu_neg:     number;
  n_bot:      number;
  n_top:      number;
  phi_Mn_bot: number;
  phi_Mn_top: number;
  ok_bot:     boolean;
  ok_top:     boolean;
  warnings:   string[];
}

export interface JoistApiBarRun {
  count:      number;
  barNumber:  number;
  from:       number;
  to:         number;
  label:      string;
  hookLeft?:  boolean;
  hookRight?: boolean;
  splices?:   number[];
}

export interface JoistApiHookZone {
  from:      number;
  to:        number;
  Vu:        number;
  phi_Vc:    number;
  barNumber: number;
  spacing:   number;
  phi_Vn:    number;
  ok:        boolean;
  label:     string;
}

export interface JoistDesignApiResult {
  joistGroupId:   string;
  story:          string;
  direction:      string;
  section:        string;          // e.g. "10x20" (cm)
  totalLength:    number;
  bar:            number;          // rebar number e.g. 3, 4, 5
  flexureZones:   JoistApiFlexureZone[];
  bottomBars:     JoistApiBarRun[];
  topBars:        JoistApiBarRun[];
  hookZones:      JoistApiHookZone[];
  ok:             boolean;
  warnings:       string[];
  envelopePoints: EnvelopePoint[];
}

export type JoistStep = 'config' | 'select' | 'design' | 'export';
