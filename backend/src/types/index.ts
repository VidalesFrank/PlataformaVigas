// ─── Modelo ETABS parseado ────────────────────────────────────────────────────

export interface EtabsModel {
  stories: string[];
  joints: Map<number, Joint>;
  sections: Map<string, BeamSection>;
  beamElements: BeamElement[];
  loadCases: string[];
  forces: Map<number, BeamForceRecord[]>;          // key = uniqueName del elemento
  elementStations: Map<number, ElementStationInfo>; // estaciones primera y última por elemento
  gridLines: GridLines;                            // ejes con nombre tomados de ETABS
}

// ─── Ejes de grilla ETABS ────────────────────────────────────────────────────
// Un "eje X" tiene coordenada X constante (línea vertical en planta); su nombre
// suele ser numérico ("2", "3", "4"). Un "eje Y" tiene coordenada Y constante
// (línea horizontal); su nombre suele ser alfabético ("A", "B", "C"). Las vigas
// que corren en dirección X (planta horizontal) *van sobre* un eje Y → se
// nombran V-A, V-B… Las vigas en dirección Y van sobre un eje X → V-2, V-3…
export interface GridLine {
  id: string;        // nombre del eje tal como lo dibuja ETABS ("A", "3")
  ordinate: number;  // coordenada constante del eje (m)
}
export interface GridLines {
  x: GridLine[];     // líneas con X=const (vigas en dir Y pasan sobre estos)
  y: GridLine[];     // líneas con Y=const (vigas en dir X pasan sobre estos)
}

// Posición de la cara del apoyo izquierdo y derecho dentro del elemento
export interface ElementStationInfo {
  first: number; // metros — cara del apoyo izquierdo (inicio del vano libre)
  last:  number; // metros — cara del apoyo derecho (fin del vano libre)
}

export interface Joint {
  uniqueName: number;
  story: string;
  x: number; // metros
  y: number; // metros
  z: number; // metros
}

export interface BeamSection {
  name: string;
  material: string;
  depth: number;  // h en metros
  width: number;  // b en metros
  fc: number;     // f'c en MPa
  designType: 'Beam' | 'Column' | 'Brace';
}

export interface BeamElement {
  uniqueName: number;
  story: string;
  label: string;      // B9, B10, etc.
  ptI: number;        // uniqueName del nodo I
  ptJ: number;        // uniqueName del nodo J
  length: number;     // metros
  sectionName: string;
}

export interface BeamForceRecord {
  uniqueName: number;
  outputCase: string;
  caseType: string;
  stepType: string;
  stepNumber: number;
  station: number;  // metros desde el inicio del elemento
  M3: number;       // kN-m (positivo = fibra inferior en tensión)
  V2: number;       // kN
  T: number;        // kN-m torsión
}

// ─── Vigas agrupadas ─────────────────────────────────────────────────────────

export type BeamDirection = 'X' | 'Y' | 'diagonal';

export interface SupportInfo {
  position: number;        // metros desde inicio de la viga (borde izquierdo del apoyo)
  width: number;           // metros (ancho del apoyo = columna o muro). 0 si es punta de voladizo
  label: string;           // 'izquierdo', 'derecho', 'interior N'
  isCantilever?: boolean;  // true = extremo libre (no hay columna aquí)
}

export interface BeamGroup {
  id: string;
  name: string;                 // "V-A", "V-3" — derivado del eje ETABS por el que pasa
  axisLabel: string;            // "A", "3" — nombre del eje o "" si fuera de la grilla
  story: string;
  direction: BeamDirection;
  axisValue: number;
  elements: BeamElement[];
  totalLength: number;          // metros (incluye voladizos y zonas de apoyo)
  section: BeamSection;
  offsets: number[];
  nodeCoords: { x: number; y: number }[];
  supports: SupportInfo[];      // incluye voladizos como supports con width=0 isCantilever=true
  clearLength: number;          // metros — vano libre entre caras de los dos primeros/últimos apoyos reales
  cantileverLeft: number;       // metros — longitud del voladizo izquierdo (0 si no hay)
  cantileverRight: number;      // metros — longitud del voladizo derecho (0 si no hay)
}

// ─── Envolvente de diseño ────────────────────────────────────────────────────

export interface EnvelopePoint {
  stationGlobal: number; // metros desde el inicio de la viga grupal
  maxM3: number;         // kN-m (momento positivo máximo)
  minM3: number;         // kN-m (momento negativo mínimo, valor negativo)
  maxV2: number;         // kN (cortante máximo en valor absoluto)
  minV2: number;         // kN
}

// ─── Configuración del proyecto ───────────────────────────────────────────────

export type DuctilityLevel = 'DMO' | 'DES';

export interface ProjectConfig {
  ductility: DuctilityLevel;
  fy: number;           // MPa acero longitudinal (420)
  fys: number;          // MPa acero transversal/estribos (420)
  cover: number;        // mm recubrimiento libre al exterior del estribo (40mm)
  selectedCases: string[];
  selectedBeamIds: string[];
}

// ─── Barras comerciales ───────────────────────────────────────────────────────

export interface RebarBar {
  number: number;      // #3, #4, etc.
  diameter: number;    // mm
  area: number;        // mm²
}

export interface BarArrangement {
  count: number;
  bar: RebarBar;
  totalArea: number;   // mm²
  layerWidth: number;  // mm que ocupa la capa
}

// ─── Diseño a flexión ─────────────────────────────────────────────────────────

export interface FlexureZoneResult {
  label: string;             // 'Apoyo Izquierdo', 'Centro', 'Apoyo Derecho'
  stationStart: number;      // m desde inicio de viga (zona)
  stationEnd: number;        // m
  Mu_pos: number;            // kN-m (máximo positivo en la zona)
  Mu_neg: number;            // kN-m (máximo negativo en la zona, valor negativo)
  d_top: number;             // mm profundidad efectiva para armadura superior
  d_bot: number;             // mm profundidad efectiva para armadura inferior
  As_req_top: number;        // mm² requerido para Mu_neg
  As_req_bot: number;        // mm² requerido para Mu_pos
  As_min: number;            // mm² mínimo NSR-10
  As_max: number;            // mm² máximo NSR-10 (0.025*b*d)
  top: BarArrangement;       // armadura seleccionada superior
  bot: BarArrangement;       // armadura seleccionada inferior
  phi_Mn_top: number;        // kN-m capacidad nominal φMn top
  phi_Mn_bot: number;        // kN-m capacidad nominal φMn bot
  rho_top: number;           // ratio de refuerzo real
  rho_bot: number;
  ok_top: boolean;           // cumple todos los chequeos
  ok_bot: boolean;
  warnings: string[];
}

export interface LongitudinalLayout {
  topBars: BarRun[];
  bottomBars: BarRun[];
}

export interface BarRun {
  bar: RebarBar;
  count: number;        // total de barras del grupo
  from: number;         // metros desde inicio de viga
  to: number;           // metros
  label: string;        // etiqueta: "N#D  L=X.XX m"
  isBase?: boolean;     // true = corrida (full length), false = bastón
  hookLeft?: boolean;   // gancho 90° en extremo izquierdo (apoyo exterior)
  hookRight?: boolean;  // gancho 90° en extremo derecho
  layers?: { L1: number; L2: number };  // barras por capa (L2>0 = segunda capa)
  splices?: number[];   // posiciones de inicio de traslapo en corridas (m)
  lapLength?: number;   // longitud de traslapo (m)
  pieces?: { from:number; to:number; length:number; isSplice:boolean }[];
}

// ─── Diseño a cortante ────────────────────────────────────────────────────────

export interface StirrupZone {
  label: string;
  from: number;    // metros desde inicio de viga
  to: number;      // metros
  Vu: number;      // kN cortante de diseño en la zona
  Ve: number;      // kN cortante de capacidad (DES)
  Vc: number;      // kN contribución del concreto
  Vs_req: number;  // kN requerido al acero
  bar: RebarBar;
  legs: number;
  Av: number;      // mm² área de acero transversal (legs * bar.area)
  spacing: number; // cm espaciado diseñado
  spacingMax: number; // cm espaciado máximo permitido
  phi_Vn: number;  // kN capacidad total
  ok: boolean;
  warnings: string[];
}

export interface ShearDesignResult {
  confinedLength: number; // metros desde cada apoyo
  zones: StirrupZone[];
}

// ─── Resultado completo de diseño de una viga ─────────────────────────────────

export interface BeamDesignResult {
  beamGroupId: string;
  beamGroup: BeamGroup;
  config: ProjectConfig;
  envelopePoints: EnvelopePoint[];
  flexureZones: FlexureZoneResult[];
  longitudinalLayout: LongitudinalLayout;
  shear: ShearDesignResult;
  Mpr_left: number;   // kN-m momento probable izquierdo (para Ve DES)
  Mpr_right: number;  // kN-m momento probable derecho
  ok: boolean;
  summary: string;
}

// ─── Respuestas de la API ─────────────────────────────────────────────────────

export interface FrameElementSummary {
  uniqueName: number;
  story:       string;
  label:       string;
  sectionName: string;
  designType:  string;
  startCoord:  { x: number; y: number };
  endCoord:    { x: number; y: number };
  autoGroupId: string | null;
}

export interface ParsedModelResponse {
  model: EtabsModelSummary;
  beamGroups: BeamGroupSummary[];
  diagonalBeamGroups: BeamGroupSummary[];  // vigas inclinadas (rampas, cubierta) — fuera del despiece por defecto
  gridLines: GridLines;
  loadCases: string[];
  frameElements: FrameElementSummary[];
}

export interface EtabsModelSummary {
  stories: string[];
  totalBeamElements: number;
  sections: { name: string; depth: number; width: number; fc: number; designType: string }[];
}

export interface BeamGroupSummary {
  id: string;
  name: string;         // "V-A", "V-3", "V-S/E-1" (sin eje)
  axisLabel: string;    // "A", "3" — "" si no mapea a eje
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
