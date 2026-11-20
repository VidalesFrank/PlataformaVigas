import type { RebarBar, BarArrangement } from '../types/index.js';

export type { RebarBar };

// Barras comerciales Colombia: #2 a #10 (ASTM A615 Gr.60)
export const REBAR: RebarBar[] = [
  { number: 2,  diameter:  6.35, area:  31.67 }, // mm, mm²
  { number: 3,  diameter:  9.53, area:  71.26 },
  { number: 4,  diameter: 12.70, area: 126.68 },
  { number: 5,  diameter: 15.88, area: 197.93 },
  { number: 6,  diameter: 19.05, area: 284.86 },
  { number: 7,  diameter: 22.22, area: 387.08 },
  { number: 8,  diameter: 25.40, area: 506.71 },
  { number: 10, diameter: 32.26, area: 819.35 },
];

// Estribo de confinamiento — usualmente #3 o #4
export const STIRRUP_BARS = REBAR.filter(b => [3, 4].includes(b.number));

// ─── Ganchos estándar 90° NSR-10 C.7.1 ──────────────────────────────────────
//
// Devuelve las longitudes del gancho en METROS, redondeadas al múltiplo
// superior de 5 cm (práctica de taller: nunca cortar menos del mínimo NSR-10).
//
//   · leg      = 12·db  → pata visible (lo que se dibuja y se cota en el plano)
//   · material = 14.5·db → consumo de material incluyendo el arco del doblez,
//                          sólo para verificar que la pieza cabe en la barra
//                          comercial de 9 m.
//
export function hookLengths(db_mm: number): { leg: number; material: number } {
  const dbM     = db_mm / 1000;
  const roundUp = (x: number) => Math.ceil(x / 0.05) * 0.05;
  return {
    leg:      roundUp(12   * dbM),
    material: roundUp(14.5 * dbM),
  };
}

// ─── Selección automática de barras ─────────────────────────────────────────
//
// Dado As_req (mm²) y el ancho disponible (mm), selecciona la combinación
// de N barras del mismo calibre que:
//   • As_prov ≥ As_req
//   • Las barras caben en el ancho libre
//   • Minimiza el exceso de acero
//
export function selectBars(
  AsReq: number,
  bWidth: number,     // mm ancho total de sección
  cover: number,      // mm recubrimiento libre al exterior del estribo
  stirrupDiam: number // mm diámetro del estribo
): BarArrangement {
  const bAvail = bWidth - 2 * (cover + stirrupDiam); // mm disponibles para barras

  // Espaciado mínimo: max(25mm, db) — NSR-10 C.25.2.1
  // (usamos db del bar al evaluar cada calibre)

  let best: BarArrangement | null = null;

  for (const bar of [...REBAR].reverse()) { // de #10 a #2
    const spacing_min = Math.max(25, bar.diameter);
    const nMax = Math.floor((bAvail + spacing_min) / (bar.diameter + spacing_min));
    if (nMax < 2) continue; // NSR-10 requiere mín 2 barras

    const nReq = Math.max(2, Math.ceil(AsReq / bar.area));
    if (nReq > nMax) continue; // no caben

    const totalArea = nReq * bar.area;
    const layerWidth = nReq * bar.diameter + (nReq - 1) * spacing_min;

    const candidate: BarArrangement = { count: nReq, bar, totalArea, layerWidth };

    if (!best || totalArea < best.totalArea) {
      best = candidate;
    }
  }

  // Fallback: máximas barras #10 que caben
  if (!best) {
    const bigBar = REBAR[REBAR.length - 1];
    const sp = Math.max(25, bigBar.diameter);
    const nMax = Math.max(2, Math.floor((bAvail + sp) / (bigBar.diameter + sp)));
    best = {
      count: nMax,
      bar: bigBar,
      totalArea: nMax * bigBar.area,
      layerWidth: nMax * bigBar.diameter + (nMax - 1) * sp,
    };
  }

  return best;
}

// Selección de estribo dado Av_req (mm²) y número de ramas
export function selectStirrup(AvReq: number, legs: number): RebarBar {
  for (const bar of REBAR) {
    if (bar.area * legs >= AvReq) return bar;
  }
  return REBAR[REBAR.length - 1];
}
