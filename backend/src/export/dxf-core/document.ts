/**
 * DxfDocument — API de alto nivel para armar DXF R2000
 *
 * Ejemplo:
 *   const doc = new DxfDocument({ unitsScale: 1, insUnits: 6 });  // metros nativo
 *   doc.addLayer({ name: 'FC_VIGAS', color: 2 });
 *   doc.addTextStyle({ name: 'FC_TEXT', font: 'romans.shx' });
 *
 *   const ejeBlock = doc.addBlock('FC_B_Eje');
 *   ejeBlock.circle([0,0], 0.18, { layer: 'FC_CIRCULO DE EJES' });
 *   ejeBlock.attDef('LABEL', '', '1', [0,0], 0.15, { hAlign: 'center', vAlign: 'middle' });
 *
 *   doc.insert('FC_B_Eje', [5, 3], { attributes: { LABEL: 'A' } });
 *   doc.alignedDim([0, 0], [6, 0], [3, -0.4], { layer: 'FC_COTAS', dimStyle: 'FC_DIM' });
 *   const dxf = doc.toDxf();
 *
 * Dimensiones: cada DIMENSION_ALIGNED se pre-procesa en toDxf() generando un
 * BLOCK anónimo *D<n> con la geometría (ext lines + dim line + flechas + texto).
 * AutoCAD las reconoce como cotas editables; otros visores las ven como geometría.
 */

import {
  Entity, EntityOptions, Pt, EmitContext, emitEntity,
  TextEnt, AttDefEnt, DimAlignedEnt,
  g, gn,
} from './entities.js';
import {
  LayerDef, TextStyleDef, DimStyleDef, LinetypeDef,
  HandleGen, emitTables, TablesContext,
} from './tables.js';

export interface DocumentOptions {
  unitsScale?: number;          // factor coord → DXF units. Default 1 (sin escala)
  insUnits?: number;            // $INSUNITS: 4=mm, 5=cm, 6=m. Default 6 (metros)
  dimStyleDefault?: string;     // DIMSTYLE usado por defecto en cotas
  textStyleDefault?: string;    // STYLE usado por defecto en textos
}

// ─── Block (contenedor de entidades reutilizables) ────────────────────────────
export class DxfBlock {
  entities: Entity[] = [];
  attDefs: AttDefEnt[] = [];
  isAnonymous: boolean = false;
  constructor(public name: string, public basePoint: Pt = [0, 0]) {}

  add(ent: Entity): this { this.entities.push(ent); return this; }
  line(p1: Pt, p2: Pt, opts: EntityOptions = {}): this {
    return this.add({ kind: 'LINE', p1, p2, ...opts });
  }
  circle(center: Pt, radius: number, opts: EntityOptions = {}): this {
    return this.add({ kind: 'CIRCLE', center, radius, ...opts });
  }
  lwpolyline(vertices: { x: number; y: number; bulge?: number }[], opts: EntityOptions & { closed?: boolean; constantWidth?: number } = {}): this {
    return this.add({ kind: 'LWPOLYLINE', vertices, ...opts });
  }
  text(pos: Pt, text: string, height: number, opts: EntityOptions & { style?: string; rotation?: number; hAlign?: TextEnt['hAlign']; vAlign?: TextEnt['vAlign'] } = {}): this {
    return this.add({ kind: 'TEXT', pos, text, height, ...opts });
  }
  mtext(pos: Pt, text: string, height: number, opts: EntityOptions & { style?: string; width?: number; attachmentPoint?: number } = {}): this {
    return this.add({ kind: 'MTEXT', pos, text, height, ...opts });
  }
  insert(blockName: string, pos: Pt, opts: EntityOptions & { scaleX?: number; scaleY?: number; rotation?: number; attributes?: Record<string, string> } = {}): this {
    return this.add({ kind: 'INSERT', blockName, pos, ...opts });
  }
  solid(p1: Pt, p2: Pt, p3: Pt, p4: Pt | undefined, opts: EntityOptions = {}): this {
    return this.add({ kind: 'SOLID', p1, p2, p3, p4, ...opts });
  }
  hatch(boundary: Pt[], opts: EntityOptions & { patternName?: string; patternScale?: number; patternAngle?: number } = {}): this {
    return this.add({ kind: 'HATCH', boundary, ...opts });
  }
  attDef(tag: string, prompt: string, defaultValue: string, pos: Pt, height: number, opts: EntityOptions & { style?: string; hAlign?: AttDefEnt['hAlign']; vAlign?: AttDefEnt['vAlign'] } = {}): this {
    const att: AttDefEnt = { kind: 'ATTDEF', tag, prompt, defaultValue, pos, height, ...opts };
    this.entities.push(att);
    this.attDefs.push(att);
    return this;
  }
  alignedDim(p1: Pt, p2: Pt, dimLinePos: Pt, opts: EntityOptions & { textOverride?: string; dimStyle?: string } = {}): this {
    return this.add({ kind: 'DIMENSION_ALIGNED', p1, p2, dimLinePos, ...opts });
  }
}

// ─── Document principal ───────────────────────────────────────────────────────
export class DxfDocument {
  private scale: number;
  private insUnits: number;
  private textStyleDefault: string;
  private dimStyleDefault: string;
  private layers: LayerDef[] = [];
  private textStyles: TextStyleDef[] = [];
  private dimStyles: DimStyleDef[] = [];
  private linetypes: LinetypeDef[] = [];
  private blocks: DxfBlock[] = [];
  private modelEntities: Entity[] = [];

  constructor(opts: DocumentOptions = {}) {
    this.scale = opts.unitsScale ?? 1;
    this.insUnits = opts.insUnits ?? 6;                    // metros por defecto
    this.textStyleDefault = opts.textStyleDefault ?? 'Standard';
    this.dimStyleDefault = opts.dimStyleDefault ?? 'Standard';
  }

  // ─── Tablas ───────────────────────────────────────────────────────────────
  addLayer(def: LayerDef): this { this.layers.push(def); return this; }
  addTextStyle(def: TextStyleDef): this { this.textStyles.push(def); return this; }
  addDimStyle(def: DimStyleDef): this { this.dimStyles.push(def); return this; }
  addLinetype(def: LinetypeDef): this { this.linetypes.push(def); return this; }

  // ─── Blocks ───────────────────────────────────────────────────────────────
  addBlock(name: string, basePoint: Pt = [0, 0]): DxfBlock {
    const block = new DxfBlock(name, basePoint);
    this.blocks.push(block);
    return block;
  }

  // ─── Model space entities (shortcuts) ─────────────────────────────────────
  add(ent: Entity): this { this.modelEntities.push(ent); return this; }
  line(p1: Pt, p2: Pt, opts: EntityOptions = {}): this {
    return this.add({ kind: 'LINE', p1, p2, ...opts });
  }
  circle(center: Pt, radius: number, opts: EntityOptions = {}): this {
    return this.add({ kind: 'CIRCLE', center, radius, ...opts });
  }
  lwpolyline(vertices: { x: number; y: number; bulge?: number }[], opts: EntityOptions & { closed?: boolean; constantWidth?: number } = {}): this {
    return this.add({ kind: 'LWPOLYLINE', vertices, ...opts });
  }
  text(pos: Pt, text: string, height: number, opts: EntityOptions & { style?: string; rotation?: number; hAlign?: TextEnt['hAlign']; vAlign?: TextEnt['vAlign'] } = {}): this {
    return this.add({ kind: 'TEXT', pos, text, height, ...opts });
  }
  mtext(pos: Pt, text: string, height: number, opts: EntityOptions & { style?: string; width?: number; attachmentPoint?: number } = {}): this {
    return this.add({ kind: 'MTEXT', pos, text, height, ...opts });
  }
  insert(blockName: string, pos: Pt, opts: EntityOptions & { scaleX?: number; scaleY?: number; rotation?: number; attributes?: Record<string, string> } = {}): this {
    return this.add({ kind: 'INSERT', blockName, pos, ...opts });
  }
  solid(p1: Pt, p2: Pt, p3: Pt, p4: Pt | undefined, opts: EntityOptions = {}): this {
    return this.add({ kind: 'SOLID', p1, p2, p3, p4, ...opts });
  }
  hatch(boundary: Pt[], opts: EntityOptions & { patternName?: string; patternScale?: number; patternAngle?: number } = {}): this {
    return this.add({ kind: 'HATCH', boundary, ...opts });
  }
  alignedDim(p1: Pt, p2: Pt, dimLinePos: Pt, opts: EntityOptions & { textOverride?: string; dimStyle?: string } = {}): this {
    return this.add({ kind: 'DIMENSION_ALIGNED', p1, p2, dimLinePos, ...opts });
  }

  // ─── Pre-proceso: crear BLOQUES ANÓNIMOS *D<n> para DIMENSIONs ────────────
  //
  // Cada DIMENSION_ALIGNED necesita un bloque anónimo con su geometría pre-
  // calculada (ext lines + dim line + flechas + texto). Lo asignamos como
  // blockName del DimEnt y creamos el bloque en this.blocks. AutoCAD muestra
  // la cota editable (se puede modificar su estilo, texto override, posición)
  // y el DWG convertido mantiene la relación "entidad DIMENSION ↔ bloque".
  //
  private preprocessDimensions(): void {
    let dimCounter = 1;
    const assign = (entities: Entity[]): void => {
      for (const ent of entities) {
        if (ent.kind === 'DIMENSION_ALIGNED' && !ent.blockName) {
          const anonName = `*D${dimCounter++}`;
          const anonBlock = new DxfBlock(anonName);
          anonBlock.isAnonymous = true;
          this.buildDimGeometry(ent, anonBlock);
          this.blocks.push(anonBlock);
          ent.blockName = anonName;
        }
      }
    };
    assign(this.modelEntities);
    for (const b of this.blocks) {
      // No procesar los bloques anónimos que acabamos de crear
      if (!b.isAnonymous) assign(b.entities);
    }
  }

  // ─── Construir geometría visual de una cota ───────────────────────────────
  //
  // Coordenadas en unidades internas del documento (sin escalar — la escala
  // se aplica al emitir las entidades del bloque, igual que cualquier otra).
  //
  private buildDimGeometry(dim: DimAlignedEnt, block: DxfBlock): void {
    const style = this.dimStyles.find(d => d.name === (dim.dimStyle ?? this.dimStyleDefault));
    const textH  = style?.textHeight ?? 0.15;
    const arrSz  = style?.arrowSize ?? 0.10;
    const extExt = style?.extensionLineExtension ?? 0.08;
    const extOff = style?.extensionLineOffset ?? 0.03;
    const gap    = style?.dimLineGap ?? 0.04;
    const tvAlign = style?.textVerticalAlign ?? 'above';   // DIMTAD

    const layer = dim.layer;
    const textStyle = dim.dimStyle
      ? this.dimStyles.find(d => d.name === dim.dimStyle)?.textStyle ?? this.textStyleDefault
      : this.textStyleDefault;

    const [x1, y1] = dim.p1;
    const [x2, y2] = dim.p2;
    const [dx, dy] = dim.dimLinePos;

    const dist = Math.hypot(x2 - x1, y2 - y1);
    const label = dim.textOverride || dist.toFixed(2);

    const isHoriz = Math.abs(y1 - y2) < 0.001;
    const isVert  = Math.abs(x1 - x2) < 0.001;

    if (isHoriz) {
      const dir = Math.sign(dy - y1) || 1;         // 1 si cota por encima, -1 si por debajo
      // Extension lines
      block.lwpolyline([
        { x: x1, y: y1 + dir * extOff },
        { x: x1, y: dy + dir * extExt },
      ], { layer });
      block.lwpolyline([
        { x: x2, y: y2 + dir * extOff },
        { x: x2, y: dy + dir * extExt },
      ], { layer });
      // Dim line
      block.lwpolyline([{ x: x1, y: dy }, { x: x2, y: dy }], { layer });
      // Flechas triangulares apuntando hacia dentro
      block.solid(
        [x1, dy], [x1 + arrSz, dy + arrSz * 0.4], [x1 + arrSz, dy - arrSz * 0.4], undefined,
        { layer });
      block.solid(
        [x2, dy], [x2 - arrSz, dy + arrSz * 0.4], [x2 - arrSz, dy - arrSz * 0.4], undefined,
        { layer });
      // Texto: 'above' por encima de la línea, 'centered' sobre la línea
      const yTxt = tvAlign === 'centered' ? dy : dy + dir * (gap + textH * 0.5);
      block.text([(x1 + x2) / 2, yTxt], label, textH, {
        layer, style: textStyle, hAlign: 'center', vAlign: 'middle',
      });
    } else if (isVert) {
      const dir = Math.sign(dx - x1) || 1;
      block.lwpolyline([
        { x: x1 + dir * extOff, y: y1 },
        { x: dx + dir * extExt, y: y1 },
      ], { layer });
      block.lwpolyline([
        { x: x2 + dir * extOff, y: y2 },
        { x: dx + dir * extExt, y: y2 },
      ], { layer });
      block.lwpolyline([{ x: dx, y: y1 }, { x: dx, y: y2 }], { layer });
      block.solid(
        [dx, y1], [dx + arrSz * 0.4, y1 + arrSz], [dx - arrSz * 0.4, y1 + arrSz], undefined,
        { layer });
      block.solid(
        [dx, y2], [dx + arrSz * 0.4, y2 - arrSz], [dx - arrSz * 0.4, y2 - arrSz], undefined,
        { layer });
      block.text([dx + dir * (gap + textH * 0.5), (y1 + y2) / 2], label, textH, {
        layer, style: textStyle, hAlign: 'center', vAlign: 'middle', rotation: 90,
      });
    } else {
      // Cota diagonal — fallback simple
      block.lwpolyline([{ x: x1, y: y1 }, { x: x2, y: y2 }], { layer });
      block.text([(x1 + x2) / 2, (y1 + y2) / 2], label, textH, {
        layer, style: textStyle, hAlign: 'center',
      });
    }
  }

  // ─── Emisión ──────────────────────────────────────────────────────────────
  toDxf(): string {
    // Expandir DIMENSIONs a geometría pura (sin bloques anónimos)
    this.preprocessDimensions();
    const allBlocks = [...this.blocks];

    const handles = new HandleGen(0x100);

    // Pre-asignar handles a los BLOCK_RECORDs
    const blockRecords = allBlocks.map(b => ({
      name: b.name,
      handle: handles.next(),
      isAnonymous: b.isAnonymous,
    }));
    const modelSpaceHandle = handles.next();
    const paperSpaceHandle = handles.next();

    // Pre-asignar handles de los LAYOUTs (necesarios en BLOCK_RECORD grupo 340
    // para que el copy/paste de AutoCAD pueda serializar correctamente)
    const modelLayoutHandle = handles.next();
    const paperLayoutHandle = handles.next();

    // Pre-asignar handle del ACDBPLACEHOLDER "Normal" que todas las LAYERs
    // referencian via group 390. Sin esto, AUDIT marca cada LAYER con
    // "PlotstyleName Id Invalid Null" y el clipboard de AutoCAD falla.
    const plotStylePlaceholderHandle = handles.next();
    const plotStyleDictHandle = handles.next();

    const blockRecordMap = new Map<string, string>();
    blockRecordMap.set('*Model_Space', modelSpaceHandle);
    blockRecordMap.set('*Paper_Space', paperSpaceHandle);
    for (const br of blockRecords) blockRecordMap.set(br.name, br.handle);

    const blockAttDefs = new Map<string, AttDefEnt[]>();
    for (const b of this.blocks) blockAttDefs.set(b.name, b.attDefs);

    // El HEADER se construye AL FINAL para poder poner $HANDSEED > max handle usado
    const out: string[] = [];

    // ─── CLASSES ───────────────────────────────────────────────────────────
    // Requerida por R2000+ para clases "no-nativas" que AutoCAD registra al abrir.
    // Sin esto, el copy-to-clipboard falla porque el serializador interno no
    // puede registrar las clases usadas (HATCH, LAYOUT, PLACEHOLDER, etc.).
    out.push(...emitClasses());

    // ─── TABLES ────────────────────────────────────────────────────────────
    const tablesHandles = new HandleGen(parseInt(handles.peek(), 16));
    const tablesCtx: TablesContext = {
      handles: tablesHandles,
      layers: this.layers,
      textStyles: this.textStyles,
      linetypes: this.linetypes,
      dimStyles: this.dimStyles,
      blockRecords: [
        { name: '*Model_Space', handle: modelSpaceHandle },
        { name: '*Paper_Space', handle: paperSpaceHandle },
        ...blockRecords.map(b => ({ name: b.name, handle: b.handle })),
      ],
      scale: this.scale,
      layoutHandles: {
        '*Model_Space': modelLayoutHandle,
        '*Paper_Space': paperLayoutHandle,
      },
      plotStyleHandle: plotStylePlaceholderHandle,
    };
    const tablesLines = emitTables(tablesCtx);
    const mainHandles = new HandleGen(parseInt(tablesHandles.peek(), 16));
    out.push(...tablesLines);

    // ─── BLOCKS ────────────────────────────────────────────────────────────
    out.push(g(0, 'SECTION'));
    out.push(g(2, 'BLOCKS'));

    out.push(...emitBlockBeginEnd('*Model_Space', '0', [0, 0], modelSpaceHandle, mainHandles, [], false, undefined, false));
    out.push(...emitBlockBeginEnd('*Paper_Space', '0', [0, 0], paperSpaceHandle, mainHandles, [], false, undefined, true));

    for (let i = 0; i < allBlocks.length; i++) {
      const block = allBlocks[i];
      const recordHandle = blockRecords[i].handle;
      const ctx: EmitContext = {
        scale: this.scale,
        nextHandle: () => mainHandles.next(),
        modelSpaceHandle,
        currentOwner: recordHandle,
        blockAttDefs,
        dimStyleDefault: this.dimStyleDefault,
        textStyleDefault: this.textStyleDefault,
        blockRecords: blockRecordMap,
      };
      out.push(...emitBlockBeginEnd(
        block.name, '0', block.basePoint, recordHandle, mainHandles,
        block.entities, block.isAnonymous, ctx, false,
      ));
    }

    out.push(g(0, 'ENDSEC'));

    // ─── ENTITIES (model space) ────────────────────────────────────────────
    out.push(g(0, 'SECTION'));
    out.push(g(2, 'ENTITIES'));
    const modelCtx: EmitContext = {
      scale: this.scale,
      nextHandle: () => mainHandles.next(),
      modelSpaceHandle,
      currentOwner: modelSpaceHandle,
      blockAttDefs,
      dimStyleDefault: this.dimStyleDefault,
      textStyleDefault: this.textStyleDefault,
      blockRecords: blockRecordMap,
    };
    for (const ent of this.modelEntities) {
      out.push(...emitEntity(ent, modelCtx));
    }
    out.push(g(0, 'ENDSEC'));

    out.push(...emitObjects(
      mainHandles,
      modelSpaceHandle, paperSpaceHandle,
      modelLayoutHandle, paperLayoutHandle,
      plotStylePlaceholderHandle, plotStyleDictHandle,
    ));
    out.push(g(0, 'EOF'));

    // $HANDSEED debe ser > max handle emitido. mainHandles.peek() devuelve el
    // siguiente handle disponible (= max + 1), que es exactamente lo que necesitamos.
    const seed = mainHandles.peek();
    const header = emitHeader(this.insUnits, seed);

    // AutoCAD en Windows escribe DXF con CRLF. El parser tolera LF solo (por
    // eso el archivo abre), pero el serializador del clipboard FALLA con LF:
    // "Copy to clipboard failed". CRLF es requisito del formato en Windows.
    return header.join('\r\n') + '\r\n' + out.join('\r\n') + '\r\n';
  }
}

// ─── Helpers de emisión ───────────────────────────────────────────────────────

// ─── Sección CLASSES — registra tipos no-nativos usados ─────────────────────
// Cada CLASS registra una clase ObjectDBX usada en el DXF. Sin esto, AutoCAD
// no puede serializar al clipboard entidades modernas (HATCH, LAYOUT, etc.).
function emitClasses(): string[] {
  const classes = [
    // name                     cppClass                        isEntity
    // ACDBDICTIONARYWDFLT y ACDBPLACEHOLDER son requeridas porque los
    // emitimos en OBJECTS (para ACAD_PLOTSTYLENAME). Sin registrar su CLASS,
    // AutoCAD no puede instanciar esas clases al serializar el clipboard.
    ['ACDBDICTIONARYWDFLT',     'AcDbDictionaryWithDefault',    0],
    ['ACDBPLACEHOLDER',         'AcDbPlaceHolder',              0],
    ['LAYOUT',                  'AcDbLayout',                   0],
    ['DICTIONARYVAR',           'AcDbDictionaryVar',            0],
    ['HATCH',                   'AcDbHatch',                    1],
    ['LWPOLYLINE',              'AcDbPolyline',                 1],
    ['MTEXT',                   'AcDbMText',                    1],
  ] as const;

  const out: string[] = [g(0, 'SECTION'), g(2, 'CLASSES')];
  for (const [name, cpp, isEnt] of classes) {
    out.push(
      g(0, 'CLASS'),
      g(1, name),
      g(2, cpp),
      g(3, 'ObjectDBX Classes'),
      g(90, 0),                // proxy capabilities flag
      g(280, 0),                // was-a-proxy flag
      g(281, isEnt),            // is-an-entity flag
    );
  }
  out.push(g(0, 'ENDSEC'));
  return out;
}

// GUID v4 pseudo-aleatorio en formato {XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}.
// AutoCAD usa $FINGERPRINTGUID y $VERSIONGUID para identificar el documento
// al construir el payload del clipboard (CopyClip). Si faltan, "Copy to
// clipboard failed" aunque AUDIT reporte 0 errores.
function makeGuid(): string {
  const hex = () => Math.floor(Math.random() * 16).toString(16).toUpperCase();
  const seq = (n: number) => Array.from({ length: n }, hex).join('');
  return `{${seq(8)}-${seq(4)}-4${seq(3)}-${['8','9','A','B'][Math.floor(Math.random()*4)]}${seq(3)}-${seq(12)}}`;
}

function emitHeader(insUnits: number, handseed: string): string[] {
  return [
    g(0, 'SECTION'), g(2, 'HEADER'),
    g(9, '$ACADVER'),     g(1, 'AC1015'),
    g(9, '$ACADMAINTVER'), g(70, 6),
    g(9, '$DWGCODEPAGE'), g(3, 'ANSI_1252'),
    g(9, '$INSBASE'),   gn(10, 0), gn(20, 0), gn(30, 0),
    g(9, '$EXTMIN'),    gn(10, 0), gn(20, 0), gn(30, 0),
    g(9, '$EXTMAX'),    gn(10, 1000), gn(20, 1000), gn(30, 0),
    g(9, '$INSUNITS'),  g(70, insUnits),
    g(9, '$MEASUREMENT'), g(70, 1),
    g(9, '$LUNITS'),    g(70, 2),
    g(9, '$LUPREC'),    g(70, 2),
    g(9, '$AUNITS'),    g(70, 0),
    g(9, '$AUPREC'),    g(70, 0),
    g(9, '$PDMODE'),    g(70, 0),
    g(9, '$PDSIZE'),    gn(40, 0),
    g(9, '$PLINEWID'),  gn(40, 0),
    g(9, '$LTSCALE'),   gn(40, 1),
    g(9, '$TEXTSIZE'),  gn(40, 0.2),
    g(9, '$CLAYER'),    g(8, '0'),
    g(9, '$CELTYPE'),   g(6, 'ByLayer'),
    g(9, '$CECOLOR'),   g(62, 256),
    g(9, '$CELWEIGHT'), g(370, -1),
    g(9, '$CEPSNTYPE'), g(380, 0),
    g(9, '$TEXTSTYLE'), g(7, 'Standard'),
    g(9, '$CMLSTYLE'),  g(2, 'Standard'),
    g(9, '$DIMSTYLE'),  g(2, 'Standard'),
    g(9, '$FILLMODE'),  g(70, 1),
    g(9, '$TILEMODE'),  g(70, 1),
    g(9, '$VISRETAIN'), g(70, 1),
    g(9, '$PLINEGEN'),  g(70, 0),
    g(9, '$PSLTSCALE'), g(70, 1),
    g(9, '$TREEDEPTH'), g(70, 3020),
    g(9, '$LWDISPLAY'), g(290, 0),
    g(9, '$EXTNAMES'),  g(290, 1),
    g(9, '$PSTYLEMODE'), g(290, 1),
    g(9, '$FINGERPRINTGUID'), g(2, makeGuid()),
    g(9, '$VERSIONGUID'),     g(2, makeGuid()),
    g(9, '$HANDSEED'),  g(5, handseed),
    g(0, 'ENDSEC'),
  ];
}

function emitBlockBeginEnd(
  name: string,
  layer: string,
  basePoint: Pt,
  blockRecordHandle: string,
  handles: HandleGen,
  entities: Entity[],
  isAnonymous: boolean,
  entCtx?: EmitContext,
  isPaperspace: boolean = false,
): string[] {
  const out: string[] = [];
  const blockHandle = handles.next();
  // Flag: bit 1 = anonymous block (generado por hatching/dimensioning)
  const flags = isAnonymous ? 1 : 0;
  out.push(
    g(0, 'BLOCK'),
    g(5, blockHandle),
    g(330, blockRecordHandle),
    g(100, 'AcDbEntity'),
    // Paperspace flag: sin esto, AUDIT marca BlockBegin del *Paper_Space como
    // "Null or invalid" porque el BLOCK no coincide con el flag del BLOCK_RECORD.
    ...(isPaperspace ? [g(67, 1)] : []),
    g(8, layer),
    g(100, 'AcDbBlockBegin'),
    g(2, name),
    g(70, flags),
    gn(10, basePoint[0]), gn(20, basePoint[1]), gn(30, 0),
    g(3, name),
    g(1, ''),
  );

  if (entCtx) {
    for (const ent of entities) {
      out.push(...emitEntity(ent, entCtx));
    }
  }

  const endHandle = handles.next();
  out.push(
    g(0, 'ENDBLK'),
    g(5, endHandle),
    g(330, blockRecordHandle),
    g(100, 'AcDbEntity'),
    ...(isPaperspace ? [g(67, 1)] : []),
    g(8, layer),
    g(100, 'AcDbBlockEnd'),
  );
  return out;
}

function emitObjects(
  handles: HandleGen,
  modelSpaceHandle: string,
  paperSpaceHandle: string,
  modelLayoutH: string,              // pre-asignado para enlazar con BLOCK_RECORD
  paperLayoutH: string,
  plotStylePlaceholderH: string,     // pre-asignado: ACDBPLACEHOLDER "Normal"
  plotStyleDictH: string,            // pre-asignado: dict ACAD_PLOTSTYLENAME
): string[] {
  const rootDictH   = handles.next();
  const groupDictH  = handles.next();
  const mlineDictH  = handles.next();
  const layoutDictH = handles.next();

  const out: string[] = [
    g(0, 'SECTION'), g(2, 'OBJECTS'),
    // ─── Root Named Object Dictionary ───
    g(0, 'DICTIONARY'), g(5, rootDictH), g(330, '0'),
    g(100, 'AcDbDictionary'), g(281, 1),
    g(3, 'ACAD_GROUP'),          g(350, groupDictH),
    g(3, 'ACAD_LAYOUT'),         g(350, layoutDictH),
    g(3, 'ACAD_MLINESTYLE'),     g(350, mlineDictH),
    g(3, 'ACAD_PLOTSTYLENAME'),  g(350, plotStyleDictH),
    // ─── ACAD_GROUP ───
    g(0, 'DICTIONARY'), g(5, groupDictH), g(330, rootDictH),
    g(100, 'AcDbDictionary'), g(281, 1),
    // ─── ACAD_MLINESTYLE ───
    g(0, 'DICTIONARY'), g(5, mlineDictH), g(330, rootDictH),
    g(100, 'AcDbDictionary'), g(281, 1),
    // ─── ACAD_PLOTSTYLENAME (AcDbDictionaryWithDefault) ───
    // Resuelve las referencias group 390 de todas las LAYERs al placeholder
    // "Normal". Sin este diccionario, AUDIT marca cada LAYER como invalid.
    g(0, 'ACDBDICTIONARYWDFLT'), g(5, plotStyleDictH), g(330, rootDictH),
    g(100, 'AcDbDictionary'), g(281, 1),
    g(3, 'Normal'), g(350, plotStylePlaceholderH),
    g(100, 'AcDbDictionaryWithDefault'),
    g(340, plotStylePlaceholderH),
    // ─── ACDBPLACEHOLDER "Normal" ───
    g(0, 'ACDBPLACEHOLDER'), g(5, plotStylePlaceholderH), g(330, plotStyleDictH),
    // ─── ACAD_LAYOUT (contiene Model + Layout1) ───
    g(0, 'DICTIONARY'), g(5, layoutDictH), g(330, rootDictH),
    g(100, 'AcDbDictionary'), g(281, 1),
    g(3, 'Layout1'), g(350, paperLayoutH),
    g(3, 'Model'),   g(350, modelLayoutH),
  ];

  // ─── Model Layout (tab "Model", apunta al BLOCK_RECORD *Model_Space) ───
  out.push(...emitLayout('Model', 0, modelLayoutH, layoutDictH, modelSpaceHandle));

  // ─── Paper Layout (tab "Layout1", apunta a *Paper_Space) ───
  out.push(...emitLayout('Layout1', 1, paperLayoutH, layoutDictH, paperSpaceHandle));

  out.push(g(0, 'ENDSEC'));
  return out;
}

// Un LAYOUT contiene: AcDbPlotSettings + AcDbLayout
// El campo 330 final apunta al BLOCK_RECORD (Model_Space o Paper_Space).
function emitLayout(
  name: string,
  tabOrder: number,            // 0 = Model (siempre primero)
  handle: string,
  ownerDictHandle: string,
  blockRecordHandle: string,
): string[] {
  return [
    g(0, 'LAYOUT'), g(5, handle), g(330, ownerDictHandle),
    // ─── AcDbPlotSettings ───
    g(100, 'AcDbPlotSettings'),
    g(1, ''),                              // page setup name (vacío)
    g(2, 'none_device'),                   // plotter config
    g(4, 'ANSI_A_(8.50_x_11.00_Inches)'),  // paper size
    g(6, ''),                              // plot view name
    gn(40, 6.35),  gn(41, 6.35),           // margins (mm)
    gn(42, 6.35),  gn(43, 6.35),
    gn(44, 215.9), gn(45, 279.4),          // plot paper size (mm)
    gn(46, 0),     gn(47, 0),              // plot origin
    gn(48, 0),     gn(49, 0),              // plot window
    gn(140, 0),    gn(141, 0),             // view center
    gn(142, 1),    gn(143, 1),             // custom scale num/denom
    g(70, 688),                            // plot layout flags
    g(72, 0), g(73, 0), g(74, 0),          // units/rotation/type
    g(7, ''),                              // current style sheet
    g(75, 0),                              // standard scale
    gn(147, 1),                            // scale factor
    gn(76, 0), gn(77, 2), gn(78, 300),     // shade plot / quality / dpi
    // ─── AcDbLayout ───
    g(100, 'AcDbLayout'),
    g(1, name),                            // layout name
    g(70, 1),                              // flags
    g(71, tabOrder),                       // tab order
    gn(10, 0),     gn(20, 0),              // min limit
    gn(11, 12),    gn(21, 9),              // max limit
    gn(12, 0),     gn(22, 0), gn(32, 0),   // insertion base
    gn(14, 0),     gn(24, 0), gn(34, 0),   // extents min
    gn(15, 0),     gn(25, 0), gn(35, 0),   // extents max
    gn(146, 0),                            // elevation
    gn(13, 0),     gn(23, 0), gn(33, 0),   // UCS origin
    gn(16, 1),     gn(26, 0), gn(36, 0),   // UCS X axis
    gn(17, 0),     gn(27, 1), gn(37, 0),   // UCS Y axis
    g(76, 0),                              // orthographic UCS
    g(330, blockRecordHandle),             // asociado al BLOCK_RECORD
  ];
}
