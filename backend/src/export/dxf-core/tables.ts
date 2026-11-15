/**
 * Tablas de encabezado DXF R2000
 *
 * Define: LTYPE, LAYER, STYLE, DIMSTYLE, VPORT, APPID, UCS, VIEW, BLOCK_RECORD.
 * AutoCAD exige TODAS estas tablas (aunque sean mínimas) para leer el DXF sin
 * emitir warning "Missing table XXX".
 */

import { g, gn } from './entities.js';

// ─── Interfaces públicas ──────────────────────────────────────────────────────

export interface LayerDef {
  name: string;
  color: number;           // ACI 1-255
  linetype?: string;       // nombre de linetype, default "Continuous"
  lineweight?: number;     // 1/100 mm. -3 = default
  plottable?: boolean;     // default true
}

export interface TextStyleDef {
  name: string;
  font: string;            // archivo .shx o .ttf (ej "romans.shx", "arial.ttf")
  fixedHeight?: number;    // 0 = altura variable (recomendado)
  widthFactor?: number;    // default 1.0
}

export interface LinetypeDef {
  name: string;
  description: string;
  pattern: number[];       // longitudes alternadas: positivas=dash, negativas=gap, 0=dot
}

export interface DimStyleDef {
  name: string;
  textStyle: string;
  textHeight: number;      // en unidades del dibujo (antes del escalado)
  arrowSize: number;
  extensionLineOffset: number;   // DIMEXO
  extensionLineExtension: number; // DIMEXE
  dimLineGap: number;      // DIMGAP
  decimals: number;        // DIMDEC
  scaleFactor?: number;    // DIMSCALE global (usualmente 1)
  textColor?: number;      // DIMCLRT
  lineColor?: number;      // DIMCLRD
  overallScale?: number;   // DIMSCALE
  textVerticalAlign?: 'above' | 'centered' | 'outside' | 'JIS';  // DIMTAD
}

// ─── Handle manager ───────────────────────────────────────────────────────────
// Devuelve handles hex únicos empezando desde un seed.
export class HandleGen {
  private counter: number;
  constructor(seed = 0x100) { this.counter = seed; }
  next(): string {
    const h = this.counter.toString(16).toUpperCase();
    this.counter += 1;
    return h;
  }
  peek(): string { return this.counter.toString(16).toUpperCase(); }
}

function dimtadValue(v: DimStyleDef['textVerticalAlign']): number {
  // DIMTAD: 0 = center, 1 = above, 2 = outside, 3 = JIS
  switch (v) {
    case 'centered': return 0;
    case 'outside':  return 2;
    case 'JIS':      return 3;
    default:         return 1;    // 'above' por defecto
  }
}

// ─── Emisión de secciones ─────────────────────────────────────────────────────

export interface TablesContext {
  handles: HandleGen;
  layers: LayerDef[];
  textStyles: TextStyleDef[];
  linetypes: LinetypeDef[];
  dimStyles: DimStyleDef[];
  blockRecords: Array<{ name: string; handle: string }>;
  scale: number;                        // escala aplicada a textos/arrows
  layoutHandles?: Record<string, string>;  // blockRecordName → layoutHandle (para grupo 340)
  plotStyleHandle?: string;             // handle del ACDBPLACEHOLDER "Normal" (para grupo 390 de cada LAYER)
}

export function emitTables(ctx: TablesContext): string[] {
  const out: string[] = [];
  out.push(g(0, 'SECTION'));
  out.push(g(2, 'TABLES'));

  out.push(...emitVportTable(ctx));
  out.push(...emitLtypeTable(ctx));
  out.push(...emitLayerTable(ctx));
  out.push(...emitStyleTable(ctx));
  out.push(...emitViewTable(ctx));
  out.push(...emitUcsTable(ctx));
  out.push(...emitAppidTable(ctx));
  out.push(...emitDimStyleTable(ctx));
  out.push(...emitBlockRecordTable(ctx));

  out.push(g(0, 'ENDSEC'));
  return out;
}

// ─── VPORT ────────────────────────────────────────────────────────────────────
function emitVportTable(ctx: TablesContext): string[] {
  const h = ctx.handles.next();
  const vpHandle = ctx.handles.next();
  return [
    g(0, 'TABLE'), g(2, 'VPORT'), g(5, h),
    g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, 1),
    g(0, 'VPORT'), g(5, vpHandle), g(330, h),
    g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbViewportTableRecord'),
    g(2, '*ACTIVE'), g(70, 0),
    gn(10, 0), gn(20, 0),
    gn(11, 1), gn(21, 1),
    gn(12, 0), gn(22, 0),
    gn(13, 0), gn(23, 0),
    gn(14, 10), gn(24, 10),
    gn(15, 10), gn(25, 10),
    gn(16, 0), gn(26, 0), gn(36, 1),
    gn(17, 0), gn(27, 0), gn(37, 0),
    gn(40, 500), gn(41, 1.5),
    gn(42, 50), gn(43, 0), gn(44, 0),
    gn(50, 0), gn(51, 0),
    g(71, 0), g(72, 100), g(73, 1),
    g(74, 3), g(75, 0), g(76, 0), g(77, 0), g(78, 0),
    g(0, 'ENDTAB'),
  ];
}

// ─── LTYPE ────────────────────────────────────────────────────────────────────
function emitLtypeTable(ctx: TablesContext): string[] {
  const out: string[] = [];
  const tableHandle = ctx.handles.next();
  out.push(g(0, 'TABLE'), g(2, 'LTYPE'), g(5, tableHandle),
           g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, ctx.linetypes.length + 3));

  // ByBlock, ByLayer, Continuous (obligatorios)
  const standard: LinetypeDef[] = [
    { name: 'ByBlock', description: '', pattern: [] },
    { name: 'ByLayer', description: '', pattern: [] },
    { name: 'Continuous', description: 'Solid line', pattern: [] },
  ];

  for (const lt of [...standard, ...ctx.linetypes]) {
    const h = ctx.handles.next();
    const totalLen = lt.pattern.reduce((sum, d) => sum + Math.abs(d), 0);
    out.push(
      g(0, 'LTYPE'), g(5, h), g(330, tableHandle),
      g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbLinetypeTableRecord'),
      g(2, lt.name), g(70, 0),
      g(3, lt.description), g(72, 65),
      g(73, lt.pattern.length),
      gn(40, totalLen),
    );
    for (const d of lt.pattern) {
      out.push(gn(49, d));
      out.push(g(74, 0));
    }
  }

  out.push(g(0, 'ENDTAB'));
  return out;
}

// ─── LAYER ────────────────────────────────────────────────────────────────────
function emitLayerTable(ctx: TablesContext): string[] {
  const out: string[] = [];
  const tableHandle = ctx.handles.next();
  const layersPlus0 = [
    { name: '0', color: 7, linetype: 'Continuous', lineweight: -3, plottable: true },
    ...ctx.layers.filter(l => l.name !== '0'),
  ];
  out.push(g(0, 'TABLE'), g(2, 'LAYER'), g(5, tableHandle),
           g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, layersPlus0.length));

  // En R2000+ cada LAYER debe tener group 390 apuntando a un ACDBPLACEHOLDER real.
  // Si no se pasa plotStyleHandle, AUDIT reporta "PlotstyleName Id Invalid Null"
  // y esos errores rompen el serializador de clipboard de AutoCAD.
  const plotStyleH = ctx.plotStyleHandle ?? 'F';

  for (const l of layersPlus0) {
    const h = ctx.handles.next();
    out.push(
      g(0, 'LAYER'), g(5, h), g(330, tableHandle),
      g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbLayerTableRecord'),
      g(2, l.name),
      g(70, 0),                                 // flags
      g(62, l.color),
      g(6, l.linetype ?? 'Continuous'),
      g(370, l.lineweight ?? -3),
      g(390, plotStyleH),                       // handle real del ACDBPLACEHOLDER "Normal"
    );
  }

  out.push(g(0, 'ENDTAB'));
  return out;
}

// ─── STYLE (text) ─────────────────────────────────────────────────────────────
function emitStyleTable(ctx: TablesContext): string[] {
  const out: string[] = [];
  const tableHandle = ctx.handles.next();
  const withStandard = [
    { name: 'Standard', font: 'arial.ttf', fixedHeight: 0, widthFactor: 1 },
    ...ctx.textStyles.filter(s => s.name !== 'Standard'),
  ];
  out.push(g(0, 'TABLE'), g(2, 'STYLE'), g(5, tableHandle),
           g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, withStandard.length));

  for (const s of withStandard) {
    const h = ctx.handles.next();
    out.push(
      g(0, 'STYLE'), g(5, h), g(330, tableHandle),
      g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbTextStyleTableRecord'),
      g(2, s.name),
      g(70, 0),
      gn(40, s.fixedHeight ?? 0),
      gn(41, s.widthFactor ?? 1),
      gn(50, 0),                                // oblique angle
      g(71, 0),                                 // text generation flags
      gn(42, 2.5),                              // last-used text height
      g(3, s.font),
      g(4, ''),                                 // big font (empty)
    );
  }

  out.push(g(0, 'ENDTAB'));
  return out;
}

// ─── VIEW (vacía pero obligatoria) ────────────────────────────────────────────
function emitViewTable(ctx: TablesContext): string[] {
  const h = ctx.handles.next();
  return [
    g(0, 'TABLE'), g(2, 'VIEW'), g(5, h),
    g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, 0),
    g(0, 'ENDTAB'),
  ];
}

// ─── UCS (vacía pero obligatoria) ─────────────────────────────────────────────
function emitUcsTable(ctx: TablesContext): string[] {
  const h = ctx.handles.next();
  return [
    g(0, 'TABLE'), g(2, 'UCS'), g(5, h),
    g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, 0),
    g(0, 'ENDTAB'),
  ];
}

// ─── APPID ────────────────────────────────────────────────────────────────────
function emitAppidTable(ctx: TablesContext): string[] {
  const h = ctx.handles.next();
  const acadH = ctx.handles.next();
  return [
    g(0, 'TABLE'), g(2, 'APPID'), g(5, h),
    g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, 1),
    g(0, 'APPID'), g(5, acadH), g(330, h),
    g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbRegAppTableRecord'),
    g(2, 'ACAD'), g(70, 0),
    g(0, 'ENDTAB'),
  ];
}

// ─── DIMSTYLE ─────────────────────────────────────────────────────────────────
function emitDimStyleTable(ctx: TablesContext): string[] {
  const out: string[] = [];
  const tableHandle = ctx.handles.next();
  const standard: DimStyleDef = {
    name: 'Standard',
    textStyle: 'Standard',
    textHeight: 2.5,
    arrowSize: 2.5,
    extensionLineOffset: 0.625,
    extensionLineExtension: 1.25,
    dimLineGap: 0.625,
    decimals: 2,
    scaleFactor: 1,
  };
  const all = [standard, ...ctx.dimStyles.filter(d => d.name !== 'Standard')];
  out.push(g(0, 'TABLE'), g(2, 'DIMSTYLE'), g(5, tableHandle),
           g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, all.length),
           g(100, 'AcDbDimStyleTable'), g(71, all.length));

  for (const d of all) {
    const h = ctx.handles.next();
    out.push(
      g(0, 'DIMSTYLE'), g(105, h), g(330, tableHandle),
      g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbDimStyleTableRecord'),
      g(2, d.name),
      g(70, 0),
      g(3, ''), g(4, ''), g(5, ''), g(6, ''), g(7, ''),
      gn(40, d.scaleFactor ?? 1),               // DIMSCALE
      gn(41, d.arrowSize),                      // DIMASZ
      gn(42, d.extensionLineOffset),            // DIMEXO
      gn(44, d.extensionLineExtension),         // DIMEXE
      gn(140, d.textHeight),                    // DIMTXT
      gn(141, 0.09),                            // DIMCEN
      gn(143, 25.4),                            // DIMALTF (not used)
      gn(144, 1),                               // DIMLFAC
      gn(146, 1),                               // DIMTFAC
      gn(147, d.dimLineGap),                    // DIMGAP
      g(71, 0),                                 // DIMTOL
      g(72, 0),                                 // DIMLIM
      g(73, 0),                                 // DIMTIH (text inside horizontal)
      g(74, 0),                                 // DIMTOH
      g(75, 0),                                 // DIMSE1
      g(76, 0),                                 // DIMSE2
      g(77, dimtadValue(d.textVerticalAlign)),  // DIMTAD
      g(78, 8),                                 // DIMZIN
      g(170, 0),                                // DIMALT
      g(171, 2),                                // DIMALTD
      g(172, 1),                                // DIMTOFL
      g(173, 0),                                // DIMSAH
      g(174, 0),                                // DIMTIX
      g(175, 0),                                // DIMSOXD
      g(176, d.lineColor ?? 256),               // DIMCLRD
      g(177, d.lineColor ?? 256),               // DIMCLRE
      g(178, d.textColor ?? 256),               // DIMCLRT
      g(179, d.decimals),                       // DIMADEC
      g(271, d.decimals),                       // DIMDEC
      g(272, d.decimals),                       // DIMTDEC
      g(273, 2),                                // DIMALTU
      g(274, 2),                                // DIMALTTD
      g(275, 0),                                // DIMAUNIT
      g(280, 0),                                // DIMJUST
      g(281, 0),                                // DIMSD1
      g(282, 0),                                // DIMSD2
      g(283, 0),                                // DIMTOLJ
      g(284, 8),                                // DIMTZIN
      g(285, 0),                                // DIMALTZ
      g(286, 0),                                // DIMALTTZ
      g(288, 0),                                // DIMUPT
      // Group codes 340-344 (DIMTXSTY/DIMLDRBLK/DIMBLK/DIMBLK1/DIMBLK2) son
      // HARD pointers — si apuntan a handles inexistentes, ODA File Converter
      // falla con "Object was erased". Mejor omitirlos (son opcionales en
      // R2000; AutoCAD usa text style Standard por defecto si faltan).
    );
  }

  out.push(g(0, 'ENDTAB'));
  return out;
}

// ─── BLOCK_RECORD ─────────────────────────────────────────────────────────────
function emitBlockRecordTable(ctx: TablesContext): string[] {
  const out: string[] = [];
  const tableHandle = ctx.handles.next();

  // El caller debe incluir *Model_Space y *Paper_Space en ctx.blockRecords con
  // sus handles pre-asignados (document.ts lo hace). Si los añadiéramos aquí
  // "por seguridad" terminarían duplicados en la tabla: una entrada con el
  // handle real y otra con uno nuevo huérfano. El duplicado huérfano rompe
  // la triangulación BLOCK_RECORD ↔ BLOCK ↔ LAYOUT y hace que AUDIT marque
  // "BlockBegin Id Invalid Null" + "Layout Doesn't point to BTR".
  const allBlocks = ctx.blockRecords.map(b => ({ ...b }));
  for (const b of allBlocks) {
    if (!b.handle) b.handle = ctx.handles.next();
  }

  out.push(g(0, 'TABLE'), g(2, 'BLOCK_RECORD'), g(5, tableHandle),
           g(330, '0'), g(100, 'AcDbSymbolTable'), g(70, allBlocks.length));

  for (const b of allBlocks) {
    // *Model_Space y *Paper_Space DEBEN apuntar a sus LAYOUTs (fix copy/paste)
    const layoutH = ctx.layoutHandles?.[b.name] ?? '0';
    out.push(
      g(0, 'BLOCK_RECORD'), g(5, b.handle), g(330, tableHandle),
      g(100, 'AcDbSymbolTableRecord'), g(100, 'AcDbBlockTableRecord'),
      g(2, b.name),
      g(340, layoutH),                          // handle del LAYOUT asociado
      g(70, 0),
      g(280, 1),
      g(281, 0),
    );
  }

  out.push(g(0, 'ENDTAB'));
  return out;
}
