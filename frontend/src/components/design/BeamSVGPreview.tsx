/**
 * Preview SVG del despiece — replica la lógica del DXF
 * Coordenadas en metros, Y invertido para SVG (SVG Y↓, DXF Y↑)
 */
import type { BeamDesignApiResult, BarRunResult, ShearZoneResult, SupportInfo } from '../../types/index.js';

// ─── Constantes de layout (deben coincidir con dxf.generator.ts) ─────────────
const BEAM_H    = 2.10;
const Y_BOT     = 1.10;              // actualizado = DXF
const Y_TOP     = Y_BOT + BEAM_H;   // = 3.20
const Y_DT      = Y_TOP + 0.15;     // cotas a 0.15m de la viga (igual que DXF)
const Y_EJE     = Y_DT  + 0.32;     // ejes sobre las cotas
const TOTAL_H   = Y_EJE + 0.28;     // altura total del bloque
const BAR_OFF   = 0.14;             // offset primera barra desde la cara
const BAR_SEP   = 0.30;             // separación corrida → bastón
const LBL_OFF   = 0.10;             // etiqueta muy pegada a la barra
const PIECE_SEP = 0.05;             // piezas casi superpuestas (solo zona de traslapo)
const OVAL_RX   = 0.50;
const OVAL_RY   = 0.22;
const TH        = 0.15;
const TITLE_W   = 2.20;

// SVG: Y↓ (flip desde DXF Y↑)
const sy = (y: number) => TOTAL_H - y;

// Colores
const C_VIG  = '#005500';
const C_COL  = '#E06800';
const C_BAR  = '#0000CC';
const C_TXT  = '#CC0000';
const C_OVAL = '#CC0000';
const C_EJE  = '#006699';
const C_MKO  = '#005500';
const C_CFILL = '#FFD580';

// ─── Helpers ─────────────────────────────────────────────────────────────────
function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
}

interface TextProps {
  x: number; y: number; size: number; text: string;
  fill?: string; anchor?: 'start'|'middle'|'end'; weight?: string;
}
function Txt({ x, y, size, text, fill = C_TXT, anchor = 'middle', weight = 'normal' }: TextProps) {
  return (
    <text x={x} y={y} fontSize={size} fill={fill} textAnchor={anchor}
          fontFamily="Times New Roman, serif" fontWeight={weight}
          dominantBaseline="middle">
      {text}
    </text>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
export function BeamSVGPreview({ result, index }: { result: BeamDesignApiResult; index: number }) {
  const Lm   = result.totalLength;
  const xT   = TITLE_W;
  const viewW = TITLE_W + Lm + 0.4;

  // Apoyos: usar los del resultado o fallback con columnas exteriores estimadas
  const raw: SupportInfo[] = result.supports ?? [];
  const sups: SupportInfo[] = raw.length > 0 ? raw : [
    { position: 0,          width: 0.30, label: 'Apoyo Izquierdo' },
    { position: Lm - 0.30,  width: 0.30, label: 'Apoyo Derecho'   },
  ];

  const yBB = Y_BOT;
  const yBT = Y_TOP;
  const yMid = (yBB + yBT) / 2;

  return (
    <div className="w-full overflow-x-auto bg-white rounded-lg border border-brand-border">
      <svg viewBox={`0 0 ${viewW.toFixed(2)} ${TOTAL_H.toFixed(2)}`}
           style={{ width: '100%', minWidth: '700px', fontFamily: 'Times New Roman, serif' }}>

        {/* Fondo */}
        <rect x={0} y={0} width={viewW} height={TOTAL_H} fill="#f9fafb" />

        {/* ── Bloque de título ────────────────────────────────────────────── */}
        <TitleBlock result={result} index={index} />

        {/* ── Ejes numerados ──────────────────────────────────────────────── */}
        {sups.map((s, i) => {
          const xe = xT + s.position + s.width / 2;
          const yEje = sy(Y_EJE);
          const R = 0.17;
          return (
            <g key={i} stroke={C_EJE} fill="none" strokeWidth="0.025">
              <line x1={xe} y1={sy(yBT) + 0.05} x2={xe} y2={yEje + R} />
              <circle cx={xe} cy={yEje} r={R} />
              <line x1={xe - R*0.6} y1={yEje} x2={xe + R*0.6} y2={yEje} />
              <line x1={xe} y1={yEje - R*0.6} x2={xe} y2={yEje + R*0.6} />
              <Txt x={xe} y={yEje} size={TH} text={String(i+1)} fill={C_EJE} />
              <line x1={xe} y1={sy(yBB)} x2={xe} y2={sy(yBB) + 0.08} />
            </g>
          );
        })}

        {/* ── Viga: contorno ──────────────────────────────────────────────── */}
        <rect x={xT} y={sy(yBT)} width={Lm} height={BEAM_H}
              fill="none" stroke={C_VIG} strokeWidth="0.055" />

        {/* ── Columnas ────────────────────────────────────────────────────── */}
        {sups.map((s, i) => (
          <ColBlock key={i} x={xT + s.position} yBB={yBB} w={s.width} h={BEAM_H} />
        ))}

        {/* ── Barras superiores ───────────────────────────────────────────── */}
        {result.longitudinalLayout.topBars.map((run, idx) => (
          <BarRunSVG key={`t${idx}`} run={run} xT={xT} Lm={Lm}
            y={run.isBase ? yBT - BAR_OFF : yBT - BAR_OFF - BAR_SEP} face="top" />
        ))}

        {/* ── Barras inferiores ───────────────────────────────────────────── */}
        {result.longitudinalLayout.bottomBars.map((run, idx) => (
          <BarRunSVG key={`b${idx}`} run={run} xT={xT} Lm={Lm}
            y={run.isBase ? yBB + BAR_OFF : yBB + BAR_OFF + BAR_SEP} face="bot" />
        ))}

        {/* ── Óvalos de estribos ──────────────────────────────────────────── */}
        {sups.length > 1 && result.shear.zones.length > 0 &&
          sups.slice(0, -1).map((s, i) => (
            <StirrupOvalsSVG key={i}
              spanL={xT + s.position + s.width}
              spanR={xT + sups[i+1].position}
              yMid={sy(yMid)}
              loM={result.shear.confinedLength}
              zones={result.shear.zones}
            />
          ))}

        {/* ── Cotas superiores ────────────────────────────────────────────── */}
        {sups.slice(0,-1).map((s, i) => {
          const x1 = xT + s.position + s.width;
          const x2 = xT + sups[i+1].position;
          if (Math.abs(x2-x1) < 0.05) return null;
          return (
            <DimLine key={i} x1={x1} x2={x2}
              y={sy(Y_DT)} lbl={(x2-x1).toFixed(2)} />
          );
        })}

        {/* Cota total */}
        <DimLine x1={xT} x2={xT+Lm} y={sy(Y_BOT - 0.65)} lbl={`${Lm.toFixed(2)} m`} />
      </svg>
    </div>
  );
}

// ── Bloque de título ──────────────────────────────────────────────────────────
function TitleBlock({ result, index }: { result: BeamDesignApiResult; index: number }) {
  const cX  = TITLE_W / 2;
  const yB  = sy(Y_TOP);   // en SVG: top del rectángulo = sy(Y_TOP) (cara superior de viga)
  const yT  = sy(Y_BOT);   // en SVG: bottom del rect = sy(Y_BOT) (cara inferior de viga)
  const yDiv = yB + BEAM_H * 0.40;
  const g   = result;

  return (
    <g>
      <rect x={0} y={yB} width={TITLE_W-0.06} height={BEAM_H}
            fill="none" stroke={C_MKO} strokeWidth="0.05" />
      <line x1={0} y1={yDiv} x2={TITLE_W-0.06} y2={yDiv}
            stroke={C_MKO} strokeWidth="0.03" />
      {/* ID viga */}
      <Txt x={cX} y={yB + BEAM_H*0.18} size={0.22} text={`V-${index}`}
           fill={C_TXT} weight="bold" />
      <Txt x={cX} y={yB + BEAM_H*0.30} size={TH} text={g.story} fill={C_TXT} />
      {/* Datos técnicos */}
      <Txt x={cX} y={yDiv + BEAM_H*0.18} size={TH}
           text={g.section.split('_(')[0].replace('01_V_','').replace('02_N_','')} fill={C_TXT} />
      <Txt x={cX} y={yDiv + BEAM_H*0.36} size={TH}
           text={`L = ${g.totalLength.toFixed(2)} m`} fill={C_TXT} />
      <Txt x={cX} y={yDiv + BEAM_H*0.54} size={TH}
           text={`NSR-10 · ${result.shear?.zones?.[0] ? 'DES' : ''}`} fill={C_TXT} />
    </g>
  );
}

// ── Columna con tramado ───────────────────────────────────────────────────────
function ColBlock({ x, yBB, w, h }: { x:number; yBB:number; w:number; h:number }) {
  const lines: React.ReactElement[] = [];
  const N = Math.max(3, Math.floor(w * 15));
  for (let i = 1; i < N; i++) {
    const d = i * (w + h) / N;
    const x1 = x + Math.max(0, d-h), y1 = yBB + Math.min(d, h);
    const x2 = x + Math.min(d, w),   y2 = yBB + Math.max(0, d-w);
    lines.push(
      <line key={i} x1={x1} y1={sy(y1)} x2={x2} y2={sy(y2)}
            stroke={C_COL} strokeWidth="0.018" />
    );
  }
  return (
    <g>
      <rect x={x} y={sy(yBB+h)} width={w} height={h}
            fill={C_CFILL} stroke={C_COL} strokeWidth="0.04" opacity={0.85} />
      {lines}
    </g>
  );
}

// ── Barra o corrida ───────────────────────────────────────────────────────────
function BarRunSVG({ run, xT, Lm, y, face }:
  { run: BarRunResult; xT:number; Lm:number; y:number; face:'top'|'bot' }) {

  const tc      = face === 'top' ? -1 : +1;  // hacia el centro de la viga
  const hookUp  = face === 'bot';
  const tk      = TH * 0.55;
  // Gancho: hSz = recubrimiento (segmento horizontal), vSz = longitud real del gancho
  const hSz    = 0.04;   // 4cm = recubrimiento libre
  const vSz    = 0.20;   // 20cm ≈ 12×db para #6, #7, #8

  if (run.isBase && run.pieces && run.pieces.length > 1) {
    // ── Corrida con piezas intercaladas (zigzag) ────────────────────────────
    const splicePts = run.splices ?? [];
    const lap       = run.lapLength ?? 0;
    const elems: React.ReactElement[] = [];

    run.pieces.forEach((piece, i) => {
      const x1  = xT + piece.from;
      const x2  = xT + piece.to;
      const yP  = y + tc * (i % 2) * PIECE_SEP;  // zigzag alternado
      const yS  = sy(yP);

      elems.push(
        <line key={`l${i}`} x1={x1} y1={yS} x2={x2} y2={yS}
              stroke={C_BAR} strokeWidth="0.055" />,
      );

      // Gancho correcto: hSz horizontal (recubrimiento) + vSz vertical (gancho)
      // Top bars: gancho va ABAJO (tc=-1 → vy positivo en SVG coords)
      // Bot bars: gancho va ARRIBA (tc=+1 → vy negativo en SVG coords)
      const vy = hookUp ? -vSz : vSz;  // dirección vertical del gancho en SVG
      if (piece.from < 0.02) {
        // Gancho izquierdo: entra a la derecha (hSz) luego gira
        elems.push(<path key={`hl${i}`} d={
          `M${x1},${yS} L${x1+hSz},${yS} L${x1+hSz},${yS+vy}`}
          stroke={C_BAR} fill="none" strokeWidth="0.04" />);
      } else {
        elems.push(<line key={`tl${i}`} x1={x1} y1={yS-tk} x2={x1} y2={yS+tk}
          stroke={C_BAR} strokeWidth="0.03" />);
      }
      if (piece.to > Lm - 0.02) {
        // Gancho derecho: entra a la izquierda (hSz) luego gira
        elems.push(<path key={`hr${i}`} d={
          `M${x2},${yS} L${x2-hSz},${yS} L${x2-hSz},${yS+vy}`}
          stroke={C_BAR} fill="none" strokeWidth="0.04" />);
      } else {
        elems.push(<line key={`tr${i}`} x1={x2} y1={yS-tk} x2={x2} y2={yS+tk}
          stroke={C_BAR} strokeWidth="0.03" />);
      }

      // Etiqueta de la pieza
      const xMid = (x1 + x2) / 2;
      const yLbl = sy(yP + tc * LBL_OFF);
      elems.push(
        <Txt key={`lbl${i}`} x={xMid} y={yLbl} size={TH * 0.88}
             text={`${run.count}#${run.barNumber}  ${piece.length.toFixed(2)} m`}
             fill={C_TXT} />
      );
    });

    // Corchetes de traslapo
    splicePts.forEach((sp, si) => {
      const xs  = xT + sp;
      const xe  = xs + lap;
      const yA  = y + tc * (si % 2)       * PIECE_SEP;
      const yB  = y + tc * ((si + 1) % 2) * PIECE_SEP;
      const yMc = (sy(yA) + sy(yB)) / 2;
      const bH  = Math.abs(sy(yA) - sy(yB)) * 0.4;
      elems.push(
        <g key={`sp${si}`} stroke={C_TXT} fill="none" strokeWidth="0.02">
          <line x1={xs} y1={yMc-bH} x2={xs} y2={yMc+bH} />
          <line x1={xe} y1={yMc-bH} x2={xe} y2={yMc+bH} />
          <line x1={xs} y1={yMc}    x2={xe} y2={yMc} />
          <Txt x={(xs+xe)/2} y={yMc - Math.abs(tc)*TH*0.7} size={TH*0.82}
               text={`ls=${lap.toFixed(2)} m`} fill={C_TXT} />
        </g>
      );
    });

    return <g>{elems}</g>;
  }

  // ── Bastón simple ──────────────────────────────────────────────────────────
  const x1  = xT + run.from;
  const x2  = xT + run.to;
  const yS  = sy(y);
  const yLbl = sy(y + tc * LBL_OFF);
  const useHL = run.hookLeft  ?? (run.from < 0.05);
  const useHR = run.hookRight ?? (run.to > Lm - 0.05);

  // Gancho: hSz=cover horizontal, vSz=longitud del gancho vertical
  const hSz2 = 0.04, vSz2 = 0.20;
  const vy2  = hookUp ? -vSz2 : vSz2;  // dirección vertical SVG

  return (
    <g>
      <line x1={x1} y1={yS} x2={x2} y2={yS} stroke={C_BAR} strokeWidth="0.055" />
      {useHL
        ? <path d={`M${x1},${yS} L${x1+hSz2},${yS} L${x1+hSz2},${yS+vy2}`}
                stroke={C_BAR} fill="none" strokeWidth="0.04" />
        : <><line x1={x1} y1={yS-tk} x2={x1} y2={yS+tk} stroke={C_BAR} strokeWidth="0.03" />
           <line x1={x1-tk*.4} y1={yS-tk*.7} x2={x1+tk*.4} y2={yS-tk*.7} stroke={C_BAR} strokeWidth="0.02" />
           <line x1={x1-tk*.4} y1={yS+tk*.7} x2={x1+tk*.4} y2={yS+tk*.7} stroke={C_BAR} strokeWidth="0.02" />
          </>}
      {useHR
        ? <path d={`M${x2},${yS} L${x2-hSz2},${yS} L${x2-hSz2},${yS+vy2}`}
                stroke={C_BAR} fill="none" strokeWidth="0.04" />
        : <><line x1={x2} y1={yS-tk} x2={x2} y2={yS+tk} stroke={C_BAR} strokeWidth="0.03" />
           <line x1={x2-tk*.4} y1={yS-tk*.7} x2={x2+tk*.4} y2={yS-tk*.7} stroke={C_BAR} strokeWidth="0.02" />
           <line x1={x2-tk*.4} y1={yS+tk*.7} x2={x2+tk*.4} y2={yS+tk*.7} stroke={C_BAR} strokeWidth="0.02" />
          </>}
      <Txt x={(x1+x2)/2} y={yLbl} size={TH} text={run.label} fill={C_TXT} />
    </g>
  );
}

// ── Óvalos de estribos con conteo ─────────────────────────────────────────────
function StirrupOvalsSVG({ spanL, spanR, yMid, loM, zones }:
  { spanL:number; spanR:number; yMid:number; loM:number; zones:ShearZoneResult[] }) {
  const spanW = spanR - spanL;
  if (spanW < OVAL_RX * 2.5) return null;
  const zA = zones[0], zB = zones[1];
  const loEff = Math.min(loM, spanW * 0.35);
  const midW  = Math.max(0, spanW - 2 * loEff);

  const ovals: { cx:number; z:ShearZoneResult; zLen:number }[] = [];
  const cxA1 = spanL + Math.max(OVAL_RX + 0.05, loEff / 2);
  const cxA2 = spanR - Math.max(OVAL_RX + 0.05, loEff / 2);
  const cxB  = (spanL + spanR) / 2;

  ovals.push({ cx: cxA1, z: zA, zLen: loM });
  if (midW > 0.1 && cxB - OVAL_RX > cxA1 + OVAL_RX + 0.1)
    ovals.push({ cx: cxB, z: zB, zLen: midW });
  if (cxA2 - OVAL_RX > cxB + OVAL_RX + 0.1)
    ovals.push({ cx: cxA2, z: zA, zLen: loM });

  return (
    <>
      {ovals.map(({ cx, z, zLen }, i) => {
        const nEst = Math.floor(zLen * 100 / z.spacing) + 1;
        return (
          <g key={i}>
            <path d={ellipsePath(cx, yMid, OVAL_RX, OVAL_RY)}
                  stroke={C_OVAL} fill="none" strokeWidth="0.032" />
            <Txt x={cx} y={yMid - OVAL_RY*0.22} size={TH*0.82}
                 text={`${nEst} est.`} fill={C_OVAL} />
            <Txt x={cx} y={yMid + OVAL_RY*0.35} size={TH*0.82}
                 text={`#${z.barNumber}@${z.spacing_cm}cm`} fill={C_OVAL} />
          </g>
        );
      })}
    </>
  );
}

// ── Cota horizontal ───────────────────────────────────────────────────────────
function DimLine({ x1, x2, y, lbl }: { x1:number; x2:number; y:number; lbl:string }) {
  if (Math.abs(x2-x1) < 0.05) return null;
  const tk = 0.05, aw = 0.05;
  return (
    <g stroke={C_TXT} strokeWidth="0.02" fill="none">
      <line x1={x1} y1={y} x2={x2} y2={y} />
      <line x1={x1} y1={y-tk} x2={x1} y2={y+tk} />
      <line x1={x2} y1={y-tk} x2={x2} y2={y+tk} />
      <line x1={x1} y1={y} x2={x1+aw} y2={y-aw*.4} />
      <line x1={x1} y1={y} x2={x1+aw} y2={y+aw*.4} />
      <line x1={x2} y1={y} x2={x2-aw} y2={y-aw*.4} />
      <line x1={x2} y1={y} x2={x2-aw} y2={y+aw*.4} />
      <Txt x={(x1+x2)/2} y={y - TH*0.7} size={TH*0.85} text={lbl} fill={C_TXT} />
    </g>
  );
}
