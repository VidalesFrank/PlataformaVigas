/**
 * Cálculo de traslapos con barras comerciales (6 m y 9 m, preferida 9 m)
 *
 * REGLAS NSR-10 / ACI 318-19 seísmo:
 *   - Barras SUPERIORES (momento negativo): traslapo en el TERCIO CENTRAL de cada vano libre.
 *     Los tercios extremos son zonas de fluencia → prohibido.
 *   - Barras INFERIORES (momento positivo): traslapo CERCA DE LOS APOYOS (primer o último
 *     tercio del vano libre), donde el esfuerzo de tracción es mínimo o la barra comprime.
 *   - El traslapo NUNCA puede quedar dentro de una columna o muro (joint).
 */

export interface SplicePiece {
  from:     number;   // metros desde inicio de la viga
  to:       number;
  length:   number;   // longitud nominal de la pieza (m)
  isSplice: boolean;  // true = esta pieza empalma con la anterior
}

export interface SplicePlan {
  pieces:    SplicePiece[];
  splicePts: number[];    // posición de inicio del traslapo de cada empalme (m)
  lapLength: number;
  label:     string;
}

type Support = { position: number; width: number };
type Zone    = { from: number; to: number };

function r2(x: number) { return Math.round(x * 100) / 100; }
function r3(x: number) { return Math.round(x * 1000) / 1000; }

// ─── Vanos libres entre apoyos ────────────────────────────────────────────────
function buildSpans(supports: Support[], L: number): { start: number; end: number; Ln: number }[] {
  if (supports.length < 2) return [{ start: 0, end: L, Ln: L }];

  const spans: { start: number; end: number; Ln: number }[] = [];
  for (let i = 0; i < supports.length - 1; i++) {
    const start = supports[i].position + supports[i].width;   // cara derecha del apoyo i
    const end   = supports[i + 1].position;                   // cara izquierda del apoyo i+1
    const Ln    = end - start;
    if (Ln > 0.10) spans.push({ start, end, Ln });
  }
  return spans.length > 0 ? spans : [{ start: 0, end: L, Ln: L }];
}

// ─── Zonas permitidas para el inicio del traslapo ────────────────────────────
function allowedZones(
  spans: { start: number; end: number; Ln: number }[],
  face: 'top' | 'bot',
  lapLength: number,
): Zone[] {
  const zones: Zone[] = [];

  for (const sp of spans) {
    if (face === 'top') {
      // Tercio central del vano libre: [start + Ln/3, end - Ln/3]
      const lo = sp.start + sp.Ln / 3;
      const hi = sp.end   - sp.Ln / 3;
      if (hi - lo >= lapLength * 0.8) {
        zones.push({ from: lo, to: hi });
      } else {
        // Vano muy corto — usar zona centrada como fallback
        const mid = (sp.start + sp.end) / 2;
        zones.push({ from: mid - lapLength / 2, to: mid + lapLength / 2 });
      }
    } else {
      // Primer tercio (cerca apoyo izquierdo)
      zones.push({ from: sp.start, to: sp.start + sp.Ln / 3 });
      // Último tercio (cerca apoyo derecho)
      zones.push({ from: sp.end - sp.Ln / 3, to: sp.end });
    }
  }

  return zones;
}

// ─── Mejor inicio de traslapo dentro de las zonas permitidas ─────────────────
// Solo el INICIO del traslapo necesita quedar dentro de la zona — el solape
// puede extenderse más allá (interpretación práctica ACI/NSR-10).
// Usar z.to - lapLength como límite superior era demasiado estricto: cuando el
// tercio central de un vano es más angosto que el traslapo, descartaba la zona
// y el fallback colocaba el empalme junto a un apoyo.
function bestSpliceStart(
  candidate:   number,
  zones:       Zone[],
  lapLength:   number,
  minFrom:     number,    // el traslapo no puede empezar antes de este punto
  maxPieceEnd: number,    // la pieza no puede terminar más allá de este punto
): number {
  let best    = candidate;
  let dist    = Infinity;
  let found   = false;

  for (const z of zones) {
    const lo = Math.max(z.from, minFrom);
    // hi: el inicio del traslapo puede llegar hasta z.to; la longitud de pieza
    // se limita por maxPieceEnd (spliceStart + lapLength ≤ maxPieceEnd).
    const hi = Math.min(z.to, maxPieceEnd - lapLength);
    if (lo > hi + 0.01) continue;

    const clamped = Math.max(lo, Math.min(hi, candidate));
    const d       = Math.abs(clamped - candidate);
    if (d < dist) { dist = d; best = clamped; found = true; }
  }

  // Fallback sin restricción de longitud: aceptar pieza algo más larga antes
  // de caer en una posición fuera de zona (p.ej. junto a un apoyo).
  if (!found) {
    for (const z of zones) {
      const lo = Math.max(z.from, minFrom);
      const hi = z.to;
      if (lo > hi + 0.01) continue;
      const clamped = Math.max(lo, Math.min(hi, candidate));
      const d       = Math.abs(clamped - candidate);
      if (d < dist) { dist = d; best = clamped; }
    }
  }

  return best;
}

// ═══════════════════════════════════════════════════════════════════════════════
// FUNCIÓN PRINCIPAL
// ═══════════════════════════════════════════════════════════════════════════════
export function computeSplicePlan(
  L:         number,
  lapLength: number,
  face:      'top' | 'bot',
  supports:  Support[] = [],
  hookL:     boolean = true,
  hookR:     boolean = true,
): SplicePlan {

  // Material extra que consume un gancho estándar en una barra comercial de 9 m
  // (vertical del doblez - inset horizontal). Debe sumarse a la longitud "recta"
  // para verificar que la pieza cabe en la varilla.
  const HOOK_EXTRA = 0.16;

  // Caso trivial: la viga cabe en una sola barra comercial — PERO incluyendo ganchos
  const totalExtra = (hookL ? HOOK_EXTRA : 0) + (hookR ? HOOK_EXTRA : 0);
  if (L + totalExtra <= 9.05) {
    return {
      pieces:    [{ from: 0, to: L, length: r2(L), isSplice: false }],
      splicePts: [],
      lapLength,
      label:     `ls=${lapLength.toFixed(2)} m  [${r2(L).toFixed(2)} m]`,
    };
  }

  const spans  = buildSpans(supports, L);
  const zones  = allowedZones(spans, face, lapLength);

  const pieces:    SplicePiece[] = [];
  const splicePts: number[]      = [];

  let pos   = 0;
  let first = true;

  while (pos < L - 0.01) {
    // Primera pieza: tiene gancho izquierdo (si hookL)
    // Última pieza: tiene gancho derecho (si hookR)
    // Intermedias: sin ganchos (empalmadas en ambos extremos)
    const hookExtraL = first && hookL ? HOOK_EXTRA : 0;

    // Fin natural de la pieza actual (máx 9 m de material = runLen + gancho izq)
    const naturalEnd = Math.min(pos + 9.0 - hookExtraL, L);

    // ¿Última pieza? (cabe lo que queda incluyendo gancho derecho)
    const hookExtraR = hookR ? HOOK_EXTRA : 0;
    const remainingLen = L - pos;
    if (remainingLen + hookExtraL + hookExtraR <= 9.05) {
      pieces.push({ from: pos, to: L, length: r2(remainingLen), isSplice: !first });
      break;
    }

    // Candidato al inicio del traslapo (si la pieza terminara en naturalEnd)
    const candidateSplice = naturalEnd - lapLength;

    // La pieza actual debe tener al menos 0.5 m de longitud más el traslapo
    const minNext = pos + Math.max(0.5, lapLength * 0.4);

    // Límite superior: la pieza no puede superar barra comercial (9 m + tolerancia)
    // descontando el gancho izquierdo si lo tiene
    const maxPieceEnd  = pos + 9.5 - hookExtraL;
    const maxSpliceSt  = naturalEnd - lapLength;

    const rawSplice = zones.length > 0
      ? bestSpliceStart(candidateSplice, zones, lapLength, minNext, maxPieceEnd)
      : candidateSplice;

    // Validaciones estrictas antes de aceptar el empalme:
    // 1. spliceStart debe estar al menos minNext más allá de pos
    // 2. spliceStart + lapLength ≤ L (el traslapo no puede desbordar)
    // 3. spliceStart < naturalEnd (debe quedar al menos un pedacito de empalme)
    let spliceStart = Math.min(rawSplice, maxSpliceSt);
    if (spliceStart < minNext) spliceStart = minNext;
    if (spliceStart + lapLength > L - 0.01) {
      // No cabe otro empalme: cerrar como última pieza
      pieces.push({ from: pos, to: L, length: r2(L - pos), isSplice: !first });
      break;
    }

    const pieceEnd = spliceStart + lapLength;
    pieces.push({ from: pos, to: pieceEnd, length: r2(pieceEnd - pos), isSplice: !first });
    splicePts.push(r3(spliceStart));

    // Validación de no-superposición temporal: la próxima pieza debe empezar
    // después del inicio del traslapo (sí solapa físicamente, pero no en metadata)
    const nextPos = spliceStart;
    if (nextPos <= pos + 0.01) {
      // No hay progreso: forzar cierre para evitar loop infinito
      pieces.push({ from: pos, to: L, length: r2(L - pos), isSplice: !first });
      break;
    }
    pos   = nextPos;
    first = false;

    if (pieces.length > 25) break;
  }

  const pieceLens = pieces.map(p => p.length.toFixed(2)).join(' + ') + ' m';
  const label     = `ls=${lapLength.toFixed(2)} m  [${pieceLens}]`;

  return { pieces, splicePts, lapLength, label };
}
