// Tipos espejo de la API del backend

export type DuctilityLevel = 'DMO' | 'DES';
export type BeamDirection  = 'X' | 'Y' | 'diagonal';

export interface ModelSummary {
  stories: string[];
  totalBeamElements: number;
  sections: { name: string; depth: number; width: number; fc: number; designType: string }[];
}

export interface BeamGroupSummary {
  id: string;
  story: string;
  direction: BeamDirection;
  totalLength: number;
  elementCount: number;
  sectionName: string;
  sectionDepth: number;
  sectionWidth: number;
  fc: number;
  startCoord: { x: number; y: number };
  endCoord: { x: number; y: number };
}

// Frame individual (para selección manual y agrupación)
export interface FrameElementData {
  uniqueName:  number;
  story:       string;
  label:       string;
  sectionName: string;
  designType:  string;
  startCoord:  { x: number; y: number };
  endCoord:    { x: number; y: number };
  autoGroupId: string | null;
}

// Grupo personalizado definido por el usuario
export interface CustomBeamGroup {
  id:          string;          // generado en frontend
  name:        string;          // nombre que da el usuario (V-A, V-B...)
  story:       string;
  frameIds:    number[];        // uniqueNames de los frames
  sectionName: string;          // sección principal del grupo
}

export interface ParsedModelResponse {
  model: ModelSummary;
  beamGroups: BeamGroupSummary[];
  loadCases: string[];
  frameElements: FrameElementData[];  // frames individuales
}

export interface ProjectConfig {
  ductility: DuctilityLevel;
  fy: number;
  fys: number;
  cover: number;
  selectedCases: string[];
  selectedBeamIds: string[];
}

// ─── Resultados del diseño ────────────────────────────────────────────────────

export interface FlexureZoneResult {
  label: string;
  Mu_pos: number;
  Mu_neg: number;
  As_req_top: number;
  As_req_bot: number;
  As_min: number;
  top: { count: number; barNumber: number; area_cm2: number };
  bot: { count: number; barNumber: number; area_cm2: number };
  phi_Mn_top: number;
  phi_Mn_bot: number;
  rho_top: number;
  rho_bot: number;
  ok_top: boolean;
  ok_bot: boolean;
  warnings: string[];
}

export interface ShearZoneResult {
  label: string;
  from: number;
  to: number;
  Vu: number;
  Ve: number;
  Vc: number;
  barNumber: number;
  legs: number;
  spacing_cm: number;
  spacingMax_cm: number;
  phi_Vn: number;
  ok: boolean;
  warnings: string[];
}

export interface BarRunResult {
  count:      number;
  barNumber:  number;
  from:       number;
  to:         number;
  label:      string;
  isBase?:    boolean;
  hookLeft?:  boolean;
  hookRight?: boolean;
  layers?:    { L1: number; L2: number };
  splices?:   number[];
  lapLength?: number;
  pieces?:    { from: number; to: number; length: number; isSplice: boolean }[];
}

export interface SupportInfo {
  position: number;  // metros desde inicio de la viga
  width:    number;  // metros
  label:    string;
}

export interface BeamDesignApiResult {
  beamGroupId:  string;
  name?:        string;
  ductility?:   'DES' | 'DMO';
  story:        string;
  section:      string;
  totalLength:  number;
  direction:    BeamDirection;
  supports:     SupportInfo[];  // apoyos detectados del modelo ETABS
  flexureZones: FlexureZoneResult[];
  shear: {
    confinedLength: number;
    zones: ShearZoneResult[];
  };
  longitudinalLayout: {
    topBars: BarRunResult[];
    bottomBars: BarRunResult[];
  };
  Mpr_left: number;
  Mpr_right: number;
  ok: boolean;
  summary: string;
  envelopePoints: EnvelopePoint[];
}

export interface EnvelopePoint {
  stationGlobal: number;
  maxM3: number;
  minM3: number;
  maxV2: number;
  minV2: number;
}

export type AppStep = 'import' | 'config' | 'beams' | 'envelope' | 'design' | 'export';
