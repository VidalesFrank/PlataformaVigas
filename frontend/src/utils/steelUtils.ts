/**
 * Cálculo de cantidades de acero por calibre
 * Incluye: refuerzo longitudinal (corridas + bastones) y estribos
 */
import type { BeamDesignApiResult, BarRunResult, ShearZoneResult } from '../types/index.js';

// ─── Pesos unitarios ASTM A615 (kg/m) ────────────────────────────────────────
export const BAR_WEIGHT: Record<number, number> = {
  2:  0.250,
  3:  0.560,
  4:  0.994,
  5:  1.552,
  6:  2.235,
  7:  3.042,
  8:  3.974,
  10: 6.405,
};

export const BAR_DIAM_MM: Record<number, number> = {
  2: 6.35, 3: 9.53, 4: 12.70, 5: 15.88,
  6: 19.05, 7: 22.22, 8: 25.40, 10: 32.26,
};

// ─── Tipos ────────────────────────────────────────────────────────────────────
export interface BarLineItem {
  barNumber:      number;
  tipo:           string;  // 'Corrida longitudinal', 'Bastón longitudinal', 'Estribos'
  piezas:         number;  // cantidad de piezas individuales de barra
  longMedia:      number;  // longitud media por pieza (m)
  longTotal:      number;  // longitud total de acero (m)
  pesoPorMetro:   number;  // kg/m
  totalKg:        number;  // kg totales
}

export interface SteelSummary {
  byBar:         Map<string, BarLineItem[]>;  // agrupado por calibre
  totalLongKg:   number;
  totalEstKg:    number;
  totalKg:       number;
  bCm:           number;
  hCm:           number;
}

// ─── Parsear dimensiones de sección desde el nombre ──────────────────────────
// Sección típica: "01_V_0.40x0.50_(21 MPa)"
// La regex usa decimales para capturar correctamente 0.40 y 0.50
function parseSectionDims(sectionName: string): { b: number; h: number; fc: number } {
  const dim = sectionName.match(/([\d.]+)x([\d.]+)/);
  const fcM = sectionName.match(/\((\d+)\s*MPa\)/i);
  return {
    b:  dim ? Math.round(parseFloat(dim[1]) * 100) : 40,
    h:  dim ? Math.round(parseFloat(dim[2]) * 100) : 50,
    fc: fcM ? parseInt(fcM[1]) : 21,
  };
}

// ─── Longitud de estribo (perímetro + ganchos) ─────────────────────────────
function stirrupLength(bCm: number, hCm: number, barNum: number): number {
  const cover  = 40; // mm
  const bFree  = (bCm * 10) - 2 * cover; // mm
  const hFree  = (hCm * 10) - 2 * cover; // mm
  const perim  = 2 * (bFree + hFree) / 1000; // metros
  // Gancho estándar 135°: 10·db mínimo (NSR-10 C.21.5.4)
  const hookLen = 2 * 10 * (BAR_DIAM_MM[barNum] ?? 9.53) / 1000; // metros para 2 ganchos
  return Math.round((perim + hookLen) * 100) / 100;
}

// ─── Función principal ────────────────────────────────────────────────────────
export function computeSteelSummary(result: BeamDesignApiResult): SteelSummary {
  const { b: bCm, h: hCm, fc: _fc } = parseSectionDims(result.section); void _fc;
  const items: BarLineItem[] = [];

  // ── Refuerzo longitudinal ─────────────────────────────────────────────────
  const processRun = (run: BarRunResult, tipo: string) => {
    const weight = BAR_WEIGHT[run.barNumber] ?? 2.235;
    let piezas: number;
    let longTotal: number;

    if (run.pieces && run.pieces.length > 1) {
      // Corrida con empalmes: cada barra del grupo necesita todas las piezas
      const sumPiezas = run.pieces.reduce((s, p) => s + p.length, 0);
      piezas    = run.count * run.pieces.length;
      longTotal = run.count * sumPiezas;
    } else {
      piezas    = run.count;
      longTotal = run.count * (run.to - run.from);
    }

    const longMedia = longTotal / piezas;

    items.push({
      barNumber:    run.barNumber,
      tipo,
      piezas,
      longMedia:    Math.round(longMedia * 100) / 100,
      longTotal:    Math.round(longTotal * 100) / 100,
      pesoPorMetro: weight,
      totalKg:      Math.round(longTotal * weight * 10) / 10,
    });
  };

  result.longitudinalLayout.topBars.forEach(r => {
    const tipo = r.isBase ? 'Corrida superior' : 'Bastón superior';
    processRun(r, tipo);
  });
  result.longitudinalLayout.bottomBars.forEach(r => {
    const tipo = r.isBase ? 'Corrida inferior' : 'Bastón inferior';
    processRun(r, tipo);
  });

  // ── Estribos ──────────────────────────────────────────────────────────────
  result.shear.zones.forEach((zone: ShearZoneResult) => {
    const n       = Math.floor((zone.to - zone.from) * 100 / zone.spacing_cm) + 1;
    const lEst    = stirrupLength(bCm, hCm, zone.barNumber);
    const weight  = BAR_WEIGHT[zone.barNumber] ?? 0.560;
    const longTot = Math.round(n * lEst * 100) / 100;

    const tipo = zone.label.includes('Central')
      ? `Estribos zona central  @${zone.spacing_cm}cm`
      : `Estribos zona confinada @${zone.spacing_cm}cm`;

    items.push({
      barNumber:    zone.barNumber,
      tipo,
      piezas:       n,
      longMedia:    lEst,
      longTotal:    longTot,
      pesoPorMetro: weight,
      totalKg:      Math.round(longTot * weight * 10) / 10,
    });
  });

  // ── Agrupar por calibre ───────────────────────────────────────────────────
  const byBar = new Map<string, BarLineItem[]>();
  items.forEach(item => {
    const key = `#${item.barNumber}`;
    if (!byBar.has(key)) byBar.set(key, []);
    byBar.get(key)!.push(item);
  });

  const longItems = items.filter(i => i.tipo.includes('orrida') || i.tipo.includes('astón'));
  const estItems  = items.filter(i => i.tipo.includes('stribo'));

  return {
    byBar,
    totalLongKg: Math.round(longItems.reduce((s, i) => s + i.totalKg, 0) * 10) / 10,
    totalEstKg:  Math.round(estItems.reduce((s,  i) => s + i.totalKg, 0) * 10) / 10,
    totalKg:     Math.round(items.reduce((s, i) => s + i.totalKg, 0) * 10) / 10,
    bCm,
    hCm,
  };
}

// ─── Consolidar cantidades de múltiples vigas ─────────────────────────────────
export function consolidateSteelByBar(results: BeamDesignApiResult[]): Map<string, {
  barNumber: number;
  totalPiezas: number;
  totalLongM: number;
  totalKg: number;
  pesoPorMetro: number;
}> {
  const consolidated = new Map<string, {
    barNumber: number; totalPiezas: number;
    totalLongM: number; totalKg: number; pesoPorMetro: number;
  }>();

  for (const result of results) {
    const summary = computeSteelSummary(result);
    for (const [key, items] of summary.byBar.entries()) {
      if (!consolidated.has(key)) {
        consolidated.set(key, {
          barNumber: items[0].barNumber,
          totalPiezas: 0, totalLongM: 0, totalKg: 0,
          pesoPorMetro: items[0].pesoPorMetro,
        });
      }
      const entry = consolidated.get(key)!;
      items.forEach(i => {
        entry.totalPiezas += i.piezas;
        entry.totalLongM  += i.longTotal;
        entry.totalKg     += i.totalKg;
      });
    }
  }

  return consolidated;
}

// ─── Sugerencia de sección cuando la capacidad es insuficiente ───────────────
export interface SectionSuggestion {
  currentB: number; currentH: number;
  suggestH?: number; suggestB?: number;
  maxMu: number;   // kN·m máximo demandado
  text: string;
}

const BAR_AREAS: Record<number, number> = {
  2:31.67,3:71.26,4:126.68,5:197.93,6:284.86,7:387.08,8:506.71,10:819.35
};

export function suggestSection(result: BeamDesignApiResult): SectionSuggestion | null {
  if (result.ok) return null;

  const { b: bCm, h: hCm, fc } = parseSectionDims(result.section);
  const fy = 420; // MPa
  const barNum = result.longitudinalLayout.topBars[0]?.barNumber ?? 6;
  const barArea = BAR_AREAS[barNum] ?? 284.86;

  // Momento máximo demandado (mayor en todas las zonas, positivo y negativo)
  const maxMu = Math.max(
    ...result.flexureZones.flatMap(z => [Math.abs(z.Mu_pos), Math.abs(z.Mu_neg)])
  );

  // Metodología del ingeniero: d = h - 40mm, ρ_max = 0.75·ρ_b, φ = 0.90
  const b1  = fc <= 28 ? 0.85 : Math.max(0.65, 0.85-0.05*(fc-28)/7);
  const rhoB = (0.85 * b1 * fc / fy) * (600 / (600 + fy));
  const rMax = 0.75 * rhoB;

  const phiMn_section = (bCm: number, hCm: number): number => {
    const b = bCm * 10, d = hCm * 10 - 40;
    const AsMax = rMax * b * d;
    const a = AsMax * fy / (0.85 * fc * b);
    return 0.90 * AsMax * fy * (d - a/2) / 1e6;
  };

  // Intentar aumentar h en pasos de 5cm
  for (let hTry = hCm + 5; hTry <= hCm + 60; hTry += 5) {
    const phiMn = phiMn_section(bCm, hTry);
    if (phiMn >= maxMu) {
      return {
        currentB: bCm, currentH: hCm,
        suggestH: hTry,
        maxMu: Math.round(maxMu * 10) / 10,
        text: `Aumentar peralte a h=${hTry}cm (${bCm}×${hTry}cm) — φMn_max=${Math.round(phiMn)}kN·m ≥ Mu=${Math.round(maxMu)}kN·m`,
      };
    }
  }

  // Intentar aumentar b en pasos de 5cm
  for (let bTry = bCm + 5; bTry <= bCm + 30; bTry += 5) {
    const b    = bTry * 10;
    const d    = hCm * 10 - 40;
    const AsMax = rMax * b * d;
    const a    = AsMax * fy / (0.85 * fc * b);
    const et_dummy = 0; void et_dummy; // reemplazado por φ=0.90 fijo
    const phi  = et >= 0.005 ? 0.90 : et >= 0.004 ? 0.65 + (et-0.004)/0.001*0.25 : 0.65;
    const phiMn = 0.90 * AsMax * fy * (d - a/2) / 1e6;  // φ = 0.90 fijo

    if (phiMn >= maxMu) {
      return {
        currentB: bCm, currentH: hCm,
        suggestB: bTry,
        maxMu: Math.round(maxMu * 10) / 10,
        text: `Aumentar base a b=${bTry}cm (${bTry}×${hCm}cm) — φMn_max=${Math.round(phiMn)}kN·m ≥ Mu=${Math.round(maxMu)}kN·m`,
      };
    }
  }

  return {
    currentB: bCm, currentH: hCm,
    maxMu: Math.round(maxMu * 10) / 10,
    text: `Revisar f'c o usar sección mayor a ${bCm}×${hCm}cm — Mu_max=${Math.round(maxMu)}kN·m excede capacidad máxima calculada`,
  };
}
