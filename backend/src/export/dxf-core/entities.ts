/**
 * Entidades DXF R2000 (AC1015)
 *
 * Toda entidad implementa el formato "group-code pair": pares de líneas donde
 * la primera es el código numérico y la segunda el valor. Las coordenadas se
 * aplican con la escala global del documento (metros → milímetros por defecto)
 * para compatibilidad con los formatos profesionales de referencia.
 */

export type Pt = [number, number];
export type Pt3 = [number, number, number];

// ─── Opciones comunes de entidad ──────────────────────────────────────────────
export interface EntityOptions {
  layer?: string;
  color?: number;        // ACI color, -1 = BYBLOCK, 256 = BYLAYER (default)
  linetype?: string;     // nombre de linetype, "BYLAYER" por defecto
  lineweight?: number;   // en 1/100 mm (ej. 50 = 0.50mm). -1 = BYLAYER
}

// ─── Entidades ────────────────────────────────────────────────────────────────

export interface LineEnt extends EntityOptions {
  kind: 'LINE';
  p1: Pt;
  p2: Pt;
}

export interface CircleEnt extends EntityOptions {
  kind: 'CIRCLE';
  center: Pt;
  radius: number;
}

export interface LwPolylineEnt extends EntityOptions {
  kind: 'LWPOLYLINE';
  vertices: { x: number; y: number; bulge?: number }[];
  closed?: boolean;
  constantWidth?: number;
}

export interface TextEnt extends EntityOptions {
  kind: 'TEXT';
  pos: Pt;
  height: number;
  text: string;
  style?: string;                                // text style name
  rotation?: number;                             // grados
  hAlign?: 'left' | 'center' | 'right';          // horizontal (código 72)
  vAlign?: 'base' | 'bottom' | 'middle' | 'top'; // vertical (código 73)
}

export interface MtextEnt extends EntityOptions {
  kind: 'MTEXT';
  pos: Pt;
  height: number;
  text: string;                            // puede tener \P para salto de línea
  style?: string;
  width?: number;                          // ancho de caja
  attachmentPoint?: number;                // 1-9 (5 = middle center)
  rotation?: number;                       // grados; se emite como vector X-axis (código 11)
}

export interface InsertEnt extends EntityOptions {
  kind: 'INSERT';
  blockName: string;
  pos: Pt;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  attributes?: Record<string, string>;     // tag → value; debe coincidir con los ATTDEF del bloque
}

export interface AttDefEnt extends EntityOptions {
  kind: 'ATTDEF';
  pos: Pt;
  height: number;
  tag: string;                             // identificador (p.ej. "LABEL")
  prompt?: string;                         // prompt al usuario
  defaultValue: string;                    // valor por defecto
  style?: string;
  hAlign?: 'left' | 'center' | 'right';
  vAlign?: 'base' | 'bottom' | 'middle' | 'top';
}

export interface SolidEnt extends EntityOptions {
  kind: 'SOLID';
  p1: Pt; p2: Pt; p3: Pt; p4?: Pt;         // orden en "N invertida" para AutoCAD
}

export interface HatchEnt extends EntityOptions {
  kind: 'HATCH';
  boundary: Pt[];                          // polilínea cerrada de contorno
  patternName?: string;                    // "SOLID" por defecto
  patternScale?: number;
  patternAngle?: number;
}

export interface DimAlignedEnt extends EntityOptions {
  kind: 'DIMENSION_ALIGNED';
  p1: Pt;                                  // primer punto de definición
  p2: Pt;                                  // segundo punto
  dimLinePos: Pt;                          // punto por donde pasa la línea de cota
  textOverride?: string;                   // "" = valor medido automático. undefined = usa measurement
  dimStyle?: string;
  blockName?: string;                      // asignado por el documento en pre-proceso
}

export type Entity =
  | LineEnt | CircleEnt | LwPolylineEnt | TextEnt | MtextEnt
  | InsertEnt | AttDefEnt | SolidEnt | HatchEnt | DimAlignedEnt;

// ─── Helpers de emisión ───────────────────────────────────────────────────────

export interface EmitContext {
  scale: number;                           // factor aplicado a coordenadas lineales
  nextHandle: () => string;                // genera handle hexadecimal único
  modelSpaceHandle: string;                // owner para entidades del model space
  currentOwner: string;                    // owner actual (model space o block record)
  blockAttDefs: Map<string, AttDefEnt[]>;  // ATTDEFs por nombre de bloque
  dimStyleDefault: string;
  textStyleDefault: string;
  // Para ATTRIB: handles de bloques con ATTDEFs
  blockRecords: Map<string, string>;       // blockName → block record handle
}

function g(code: number, value: string | number): string {
  // Códigos siempre con 3 dígitos padding izq.
  // CRLF entre code y value: AutoCAD en Windows requiere CRLF para que el
  // serializador del clipboard (Copy to Clipboard) funcione.
  const pad = String(code).padStart(3, ' ');
  return `${pad}\r\n${value}`;
}

function gn(code: number, value: number, decimals = 6): string {
  // Formatear flotante sin notación científica
  const s = Number.isFinite(value) ? value.toFixed(decimals) : '0';
  return g(code, s);
}

function clean(s: string): string {
  // DXF no permite ciertos caracteres en líneas de texto simple
  return s.replace(/\r/g, '').replace(/\n/g, '\\P');
}

// ─── Serialización por entidad ────────────────────────────────────────────────

export function emitEntity(e: Entity, ctx: EmitContext): string[] {
  switch (e.kind) {
    case 'LINE':               return emitLine(e, ctx);
    case 'CIRCLE':             return emitCircle(e, ctx);
    case 'LWPOLYLINE':         return emitLwPolyline(e, ctx);
    case 'TEXT':               return emitTextOrMtext(e, ctx);
    case 'MTEXT':              return emitMtext(e, ctx);
    case 'INSERT':             return emitInsert(e, ctx);
    case 'ATTDEF':             return emitAttDef(e, ctx);
    case 'SOLID':              return emitSolid(e, ctx);
    case 'HATCH':              return emitHatch(e, ctx);
    case 'DIMENSION_ALIGNED':  return emitDimAligned(e, ctx);
  }
}

// TEXT con 72/73 ≠ 0 se renderiza como left-base en el primer load de un DWG
// generado por ODA (hasta doble-click al texto). Es un bug conocido en la
// interacción ODA File Converter + AutoCAD con TEXT alineado.
// MTEXT no sufre el bug: usa attachmentPoint (código 71, valores 1-9) que es
// unívoco y se respeta desde el primer render. Cuando hay alineación no-default
// convertimos a MTEXT; si no, dejamos TEXT (más liviano).
function emitTextOrMtext(e: TextEnt, ctx: EmitContext): string[] {
  const hAlign = e.hAlign ?? 'left';
  const vAlign = e.vAlign ?? 'base';
  if (hAlign === 'left' && vAlign === 'base') {
    return emitText(e, ctx);
  }
  const m: MtextEnt = {
    kind: 'MTEXT',
    pos: e.pos,
    text: e.text,
    height: e.height,
    style: e.style,
    rotation: e.rotation,
    attachmentPoint: textAlignToAttachment(hAlign, vAlign),
    layer: e.layer,
    color: e.color,
    linetype: e.linetype,
    lineweight: e.lineweight,
  };
  return emitMtext(m, ctx);
}

function textAlignToAttachment(
  h: 'left' | 'center' | 'right',
  v: 'base' | 'bottom' | 'middle' | 'top',
): number {
  // MTEXT attachmentPoint:
  //   1 TL  2 TC  3 TR
  //   4 ML  5 MC  6 MR
  //   7 BL  8 BC  9 BR
  // 'base' se mapea a 'bottom' (diferencia de descender invisible en ingeniería).
  const row = v === 'top' ? 0 : v === 'middle' ? 1 : 2;
  const col = h === 'left' ? 0 : h === 'center' ? 1 : 2;
  return row * 3 + col + 1;
}

function commonHeader(kind: string, ent: EntityOptions, ctx: EmitContext, subclass: string): string[] {
  return commonHeaderWithHandle(kind, ent, ctx, subclass).lines;
}

function commonHeaderWithHandle(
  kind: string, ent: EntityOptions, ctx: EmitContext, subclass: string,
  ownerOverride?: string,
): { lines: string[]; handle: string } {
  const handle = ctx.nextHandle();
  const lines: string[] = [
    g(0, kind),
    g(5, handle),
    g(330, ownerOverride ?? ctx.currentOwner),
    g(100, 'AcDbEntity'),
    g(8, ent.layer ?? '0'),
  ];
  if (ent.linetype)  lines.push(g(6, ent.linetype));
  if (ent.color !== undefined && ent.color >= 0) lines.push(g(62, ent.color));
  if (ent.lineweight !== undefined) lines.push(g(370, ent.lineweight));
  lines.push(g(100, subclass));
  return { lines, handle };
}

function emitLine(e: LineEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  return [
    ...commonHeader('LINE', e, ctx, 'AcDbLine'),
    gn(10, e.p1[0] * s), gn(20, e.p1[1] * s), gn(30, 0),
    gn(11, e.p2[0] * s), gn(21, e.p2[1] * s), gn(31, 0),
  ];
}

function emitCircle(e: CircleEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  return [
    ...commonHeader('CIRCLE', e, ctx, 'AcDbCircle'),
    gn(10, e.center[0] * s), gn(20, e.center[1] * s), gn(30, 0),
    gn(40, e.radius * s),
  ];
}

function emitLwPolyline(e: LwPolylineEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  const lines = commonHeader('LWPOLYLINE', e, ctx, 'AcDbPolyline');
  lines.push(g(90, e.vertices.length));
  lines.push(g(70, e.closed ? 1 : 0));
  if (e.constantWidth !== undefined) {
    lines.push(gn(43, e.constantWidth * s));
  }
  for (const v of e.vertices) {
    lines.push(gn(10, v.x * s));
    lines.push(gn(20, v.y * s));
    if (v.bulge !== undefined && v.bulge !== 0) lines.push(gn(42, v.bulge));
  }
  return lines;
}

const H_ALIGN = { left: 0, center: 1, right: 2 } as const;
const V_ALIGN = { base: 0, bottom: 1, middle: 2, top: 3 } as const;

function emitText(e: TextEnt, ctx: EmitContext): string[] {
  // IMPORTANTE: el orden y la presencia de códigos debe replicar lo que AutoCAD
  // emite, no basta con el mínimo "válido" del spec. ODA File Converter ignora
  // el código 72 (hAlign) si faltan 71/41/51/210 → el DWG queda con texto
  // left-aligned aunque el DXF diga center. Por eso emitimos TODOS los opcionales
  // con sus defaults, igual que AutoCAD.
  const s = ctx.scale;
  const hAlign = e.hAlign ?? 'left';
  const vAlign = e.vAlign ?? 'base';
  const hCode  = H_ALIGN[hAlign];
  const vCode  = V_ALIGN[vAlign];
  const lines = commonHeader('TEXT', e, ctx, 'AcDbText');
  lines.push(gn(10, e.pos[0] * s));
  lines.push(gn(20, e.pos[1] * s));
  lines.push(gn(30, 0));
  lines.push(gn(40, e.height * s));
  lines.push(g(1, clean(e.text)));
  lines.push(gn(50, e.rotation ?? 0));                        // rotación
  lines.push(gn(41, 1));                                      // X scale factor
  lines.push(gn(51, 0));                                      // oblique angle
  lines.push(g(7, e.style ?? ctx.textStyleDefault));
  lines.push(g(71, 0));                                       // generation flags
  lines.push(g(72, hCode));                                   // horizontal justif
  // Second alignment point: siempre presente. Si 72=0 y 73=0 AutoCAD lo ignora,
  // pero si uno de los dos es ≠0 DEBE estar o el texto queda left-aligned.
  const alignPt: Pt = (hCode !== 0 || vCode !== 0) ? e.pos : e.pos;
  lines.push(gn(11, alignPt[0] * s));
  lines.push(gn(21, alignPt[1] * s));
  lines.push(gn(31, 0));
  lines.push(gn(210, 0), gn(220, 0), gn(230, 1));             // extrusion default
  lines.push(g(100, 'AcDbText'));                             // 2do subclass
  lines.push(g(73, vCode));                                   // vertical justif
  return lines;
}

function emitMtext(e: MtextEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  const lines = commonHeader('MTEXT', e, ctx, 'AcDbMText');
  lines.push(gn(10, e.pos[0] * s));
  lines.push(gn(20, e.pos[1] * s));
  lines.push(gn(30, 0));
  lines.push(gn(40, e.height * s));
  lines.push(gn(41, (e.width ?? 0) * s));
  lines.push(g(71, e.attachmentPoint ?? 5));
  lines.push(g(72, 5));  // drawing direction: by style
  // Texto: se puede partir en chunks de 250 chars (grupo 3) + remainder (grupo 1)
  const cleaned = clean(e.text);
  if (cleaned.length <= 250) {
    lines.push(g(1, cleaned));
  } else {
    for (let i = 0; i + 250 < cleaned.length; i += 250) {
      lines.push(g(3, cleaned.substring(i, i + 250)));
    }
    lines.push(g(1, cleaned.substring(Math.floor(cleaned.length / 250) * 250)));
  }
  lines.push(g(7, e.style ?? ctx.textStyleDefault));
  // Rotación vía vector X-axis: evita la ambigüedad grados/radianes del code 50.
  if (e.rotation !== undefined && e.rotation !== 0) {
    const rad = e.rotation * Math.PI / 180;
    lines.push(gn(11, Math.cos(rad)));
    lines.push(gn(21, Math.sin(rad)));
    lines.push(gn(31, 0));
  }
  return lines;
}

function emitAttDef(e: AttDefEnt, ctx: EmitContext): string[] {
  // Mismo criterio que emitText: emitir TODOS los opcionales con defaults para
  // que ODA/AutoCAD respeten la alineación horizontal.
  const s = ctx.scale;
  const hCode = H_ALIGN[e.hAlign ?? 'left'];
  const vCode = V_ALIGN[e.vAlign ?? 'base'];
  const lines = commonHeader('ATTDEF', e, ctx, 'AcDbText');
  lines.push(gn(10, e.pos[0] * s));
  lines.push(gn(20, e.pos[1] * s));
  lines.push(gn(30, 0));
  lines.push(gn(40, e.height * s));
  lines.push(g(1, clean(e.defaultValue)));
  lines.push(gn(50, 0));                                      // rotación
  lines.push(gn(41, 1));                                      // X scale
  lines.push(gn(51, 0));                                      // oblique
  lines.push(g(7, e.style ?? ctx.textStyleDefault));
  lines.push(g(71, 0));                                       // generation flags
  lines.push(g(72, hCode));                                   // horizontal justif
  lines.push(gn(11, e.pos[0] * s));
  lines.push(gn(21, e.pos[1] * s));
  lines.push(gn(31, 0));
  lines.push(gn(210, 0), gn(220, 0), gn(230, 1));             // extrusion default
  lines.push(g(100, 'AcDbAttributeDefinition'));
  lines.push(g(3, e.prompt ?? e.tag));
  lines.push(g(2, e.tag));
  lines.push(g(70, 0));                                       // attribute flags
  lines.push(g(73, 0));                                       // field length
  lines.push(g(74, vCode));                                   // vertical justif
  return lines;
}

function emitInsert(e: InsertEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  const allAttDefs = ctx.blockAttDefs.get(e.blockName) ?? [];

  // Split por alineación: los left/base van como ATTRIB inline normal; los
  // alineados se emiten como MTEXT en model space después del INSERT, porque
  // ATTRIB con 72/74 ≠ 0 sufre el bug ODA→DWG (ver emitTextOrMtext) y
  // Multiline ATTRIB es descartado por ODA File Converter al convertir a DWG.
  // Trade-off: los labels alineados pierden semántica de atributo (no EATTEDIT),
  // pero se pueden editar con doble-click al texto como MTEXT standalone.
  const inlineAttDefs: AttDefEnt[] = [];
  const overlayAttDefs: AttDefEnt[] = [];
  for (const a of allAttDefs) {
    const h = a.hAlign ?? 'left';
    const v = a.vAlign ?? 'base';
    if (h === 'left' && v === 'base') inlineAttDefs.push(a);
    else overlayAttDefs.push(a);
  }

  const hasAttribs = e.attributes && inlineAttDefs.length > 0;

  const { lines, handle: insertHandle } = commonHeaderWithHandle(
    'INSERT', e, ctx, 'AcDbBlockReference',
  );
  if (hasAttribs) lines.push(g(66, 1));
  lines.push(g(2, e.blockName));
  lines.push(gn(10, e.pos[0] * s));
  lines.push(gn(20, e.pos[1] * s));
  lines.push(gn(30, 0));
  if (e.scaleX !== undefined) lines.push(gn(41, e.scaleX));
  if (e.scaleY !== undefined) lines.push(gn(42, e.scaleY));
  if (e.rotation !== undefined) lines.push(gn(50, e.rotation));

  if (hasAttribs) {
    for (const attDef of inlineAttDefs) {
      const value = e.attributes![attDef.tag] ?? attDef.defaultValue;
      const absolutePos: Pt = [
        e.pos[0] + attDef.pos[0] * (e.scaleX ?? 1),
        e.pos[1] + attDef.pos[1] * (e.scaleY ?? 1),
      ];
      lines.push(g(0, 'ATTRIB'));
      lines.push(g(5, ctx.nextHandle()));
      lines.push(g(330, insertHandle));            // ATTRIB owned by INSERT
      lines.push(g(100, 'AcDbEntity'));
      lines.push(g(8, attDef.layer ?? e.layer ?? '0'));
      lines.push(g(100, 'AcDbText'));
      lines.push(gn(10, absolutePos[0] * s));
      lines.push(gn(20, absolutePos[1] * s));
      lines.push(gn(30, 0));
      lines.push(gn(40, attDef.height * s));
      lines.push(g(1, clean(value)));
      lines.push(gn(50, 0));                                  // rotación
      lines.push(gn(41, 1));                                  // X scale
      lines.push(gn(51, 0));                                  // oblique
      lines.push(g(7, attDef.style ?? ctx.textStyleDefault));
      lines.push(g(71, 0));                                   // generation flags
      lines.push(g(72, 0));                                   // hjust = left
      lines.push(gn(11, absolutePos[0] * s));
      lines.push(gn(21, absolutePos[1] * s));
      lines.push(gn(31, 0));
      lines.push(gn(210, 0), gn(220, 0), gn(230, 1));
      lines.push(g(100, 'AcDbAttribute'));
      lines.push(g(2, attDef.tag));
      lines.push(g(70, 0));                                   // attribute flags
      lines.push(g(73, 0));                                   // field length
      lines.push(g(74, 0));                                   // vjust = base
    }
    lines.push(g(0, 'SEQEND'));
    lines.push(g(5, ctx.nextHandle()));
    lines.push(g(330, insertHandle));
    lines.push(g(100, 'AcDbEntity'));
    lines.push(g(8, e.layer ?? '0'));
  }

  // Overlay MTEXT para cada ATTDEF con alineación no-default. Se emite como
  // entidad standalone en el stream (owner = owner actual del INSERT), con
  // posición absoluta = INSERT.pos + attDef.pos * scale.
  if (e.attributes) {
    for (const attDef of overlayAttDefs) {
      const value = e.attributes[attDef.tag] ?? attDef.defaultValue;
      const absolutePos: Pt = [
        e.pos[0] + attDef.pos[0] * (e.scaleX ?? 1),
        e.pos[1] + attDef.pos[1] * (e.scaleY ?? 1),
      ];
      const mtext: MtextEnt = {
        kind: 'MTEXT',
        pos: absolutePos,
        text: value,
        height: attDef.height,
        style: attDef.style,
        attachmentPoint: textAlignToAttachment(attDef.hAlign ?? 'left', attDef.vAlign ?? 'base'),
        layer: attDef.layer ?? e.layer,
        color: attDef.color,
        linetype: attDef.linetype,
        lineweight: attDef.lineweight,
      };
      lines.push(...emitMtext(mtext, ctx));
    }
  }

  return lines;
}

function emitSolid(e: SolidEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  const p4 = e.p4 ?? e.p3;
  const lines = commonHeader('SOLID', e, ctx, 'AcDbTrace');
  lines.push(gn(10, e.p1[0] * s), gn(20, e.p1[1] * s), gn(30, 0));
  lines.push(gn(11, e.p2[0] * s), gn(21, e.p2[1] * s), gn(31, 0));
  lines.push(gn(12, e.p3[0] * s), gn(22, e.p3[1] * s), gn(32, 0));
  lines.push(gn(13, p4[0] * s),   gn(23, p4[1] * s),   gn(33, 0));
  return lines;
}

function emitHatch(e: HatchEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  const pattern = e.patternName ?? 'SOLID';
  const isSolid = pattern === 'SOLID';

  const lines = commonHeader('HATCH', e, ctx, 'AcDbHatch');
  lines.push(gn(10, 0), gn(20, 0), gn(30, 0));           // elevation point
  lines.push(gn(210, 0), gn(220, 0), gn(230, 1));        // extrusion dir (Z+)
  lines.push(g(2, pattern));
  lines.push(g(70, isSolid ? 1 : 0));                    // solid fill flag
  lines.push(g(71, 0));                                  // associativity: 0 (non-associative)
  lines.push(g(91, 1));                                  // number of boundary paths

  // Un solo boundary path tipo polyline
  lines.push(g(92, 2 + 1));                              // path type flags: 2=polyline + 1=external
  lines.push(g(72, 0));                                  // polyline edge type (not arcs here, but required)
  lines.push(g(73, 1));                                  // closed
  lines.push(g(93, e.boundary.length));                  // vertex count
  for (const p of e.boundary) {
    lines.push(gn(10, p[0] * s));
    lines.push(gn(20, p[1] * s));
  }
  lines.push(g(97, 0));                                  // source boundary objects: 0

  lines.push(g(75, 0));                                  // hatch style: normal
  lines.push(g(76, 1));                                  // pattern type: predefined
  if (!isSolid) {
    lines.push(gn(52, e.patternAngle ?? 0));
    lines.push(gn(41, e.patternScale ?? 1));
    lines.push(g(77, 0));                                // pattern double: no
    lines.push(g(78, 0));                                // pattern line count: 0 (predefined)
  }
  lines.push(g(98, 0));                                  // seed points: 0
  return lines;
}

function emitDimAligned(e: DimAlignedEnt, ctx: EmitContext): string[] {
  const s = ctx.scale;
  // Para cota alineada horizontal:
  //   10,20 = punto donde la línea de cota se cruza con la segunda extensión
  //   11,21 = posición del texto sobre la línea de cota
  //   13,23 = definition point 1 (p1 — origen primera extensión)
  //   14,24 = definition point 2 (p2 — origen segunda extensión)

  // Punto de definición DXF: donde la línea de cota se posiciona (usualmente sobre p2)
  // Para horizontal: (p2.x, dimLine.y)
  // Para vertical:   (dimLine.x, p2.y)
  const isHorizontal = Math.abs(e.p1[1] - e.p2[1]) < Math.abs(e.p1[0] - e.p2[0]);
  const defPoint: Pt = isHorizontal
    ? [e.p2[0], e.dimLinePos[1]]
    : [e.dimLinePos[0], e.p2[1]];
  const textPos: Pt = isHorizontal
    ? [(e.p1[0] + e.p2[0]) / 2, e.dimLinePos[1]]
    : [e.dimLinePos[0], (e.p1[1] + e.p2[1]) / 2];

  if (!e.blockName) {
    throw new Error('DIMENSION_ALIGNED needs a blockName (asignado por el documento en pre-proceso)');
  }

  // Medida real (distancia euclídea entre p1 y p2) — en unidades escaladas
  const measurement = Math.hypot(e.p2[0] - e.p1[0], e.p2[1] - e.p1[1]) * s;

  return [
    g(0, 'DIMENSION'),
    g(5, ctx.nextHandle()),
    g(330, ctx.currentOwner),
    g(100, 'AcDbEntity'),
    g(8, e.layer ?? '0'),
    g(100, 'AcDbDimension'),
    g(2, e.blockName),
    gn(10, defPoint[0] * s), gn(20, defPoint[1] * s), gn(30, 0),
    gn(11, textPos[0] * s), gn(21, textPos[1] * s), gn(31, 0),
    g(70, 1),                                            // 1 = aligned
    g(71, 5),                                            // attachment: middle center
    gn(42, measurement),                                 // distancia medida real
    g(1, e.textOverride ?? ''),                          // "" = usa measurement
    g(3, e.dimStyle ?? ctx.dimStyleDefault),
    g(100, 'AcDbAlignedDimension'),
    gn(13, e.p1[0] * s), gn(23, e.p1[1] * s), gn(33, 0),
    gn(14, e.p2[0] * s), gn(24, e.p2[1] * s), gn(34, 0),
  ];
}

// Re-export helpers para uso en document.ts
export { g, gn, clean };
