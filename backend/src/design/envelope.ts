import type { BeamGroup, EnvelopePoint, EtabsModel, BeamForceRecord } from '../types/index.js';

const N_STATIONS = 21; // puntos de evaluación a lo largo de la viga

// ─── Calcular envolvente de diseño para una viga grupal ──────────────────────
export function computeEnvelope(
  group: BeamGroup,
  model: EtabsModel,
  selectedCases: string[]
): EnvelopePoint[] {
  const { elements, offsets, totalLength } = group;
  const caseSet = new Set(selectedCases);

  // Generar estaciones: uniformes + posiciones reales reportadas por ETABS.
  // Sin incluir las posiciones reales, los picos en caras de apoyo (~0.225m
  // del soporte) quedan entre dos puntos uniformes y la interpolación los
  // subestima significativamente.
  const stationSet = new Set<number>();
  for (let i = 0; i <= N_STATIONS; i++) {
    stationSet.add(+((i / N_STATIONS) * totalLength).toFixed(6));
  }
  for (let ei = 0; ei < elements.length; ei++) {
    const offset = offsets[ei];
    const recs = model.forces.get(elements[ei].uniqueName) ?? [];
    for (const r of recs) {
      if (caseSet.has(r.outputCase)) {
        stationSet.add(+(offset + r.station).toFixed(6));
      }
    }
  }
  const stations = [...stationSet].sort((a, b) => a - b);

  // Inicializar envolvente
  const envelope: EnvelopePoint[] = stations.map(s => ({
    stationGlobal: s,
    maxM3: 0,
    minM3: 0,
    maxV2: 0,
    minV2: 0,
  }));

  // Para cada elemento de la viga, interpolar fuerzas en las estaciones globales
  for (let ei = 0; ei < elements.length; ei++) {
    const elem = elements[ei];
    const offset = offsets[ei];
    const records = model.forces.get(elem.uniqueName) ?? [];

    // Filtrar solo los casos seleccionados
    const filtered = records.filter(r => {
      if (!caseSet.has(r.outputCase)) return false;
      // Para combos con Step Type, tomar solo el valor máximo (Envelope)
      return true;
    });

    if (filtered.length === 0) continue;

    // Agrupar por caso → obtener todos los pares (station, M3, V2)
    const byCase = groupByCase(filtered);

    // Para cada estación global que cae dentro de este elemento
    for (let si = 0; si < stations.length; si++) {
      const stGlobal = stations[si];
      if (stGlobal < offset - 1e-6 || stGlobal > offset + elem.length + 1e-6) continue;

      const stLocal = stGlobal - offset;

      // Para cada combinación, interpolar y actualizar min/max
      for (const caseRecords of byCase.values()) {
        const M3 = interpolate(caseRecords, stLocal, 'M3');
        const V2 = interpolate(caseRecords, stLocal, 'V2');

        if (M3 > envelope[si].maxM3) envelope[si].maxM3 = M3;
        if (M3 < envelope[si].minM3) envelope[si].minM3 = M3;
        if (V2 > envelope[si].maxV2) envelope[si].maxV2 = V2;
        if (V2 < envelope[si].minV2) envelope[si].minV2 = V2;
      }
    }
  }

  return envelope;
}

// ─── Utilidades ───────────────────────────────────────────────────────────────

function groupByCase(records: BeamForceRecord[]): Map<string, BeamForceRecord[]> {
  const map = new Map<string, BeamForceRecord[]>();
  for (const r of records) {
    // Incluir stepType para separar correctamente Max/Min de combos envolventes
    const key = `${r.outputCase}__${r.stepType}__${r.stepNumber}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(r);
  }
  return map;
}

function interpolate(
  records: BeamForceRecord[],
  stLocal: number,
  field: 'M3' | 'V2'
): number {
  if (records.length === 0) return 0;

  const sorted = [...records].sort((a, b) => a.station - b.station);

  if (stLocal <= sorted[0].station) return sorted[0][field];
  if (stLocal >= sorted[sorted.length - 1].station) return sorted[sorted.length - 1][field];

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (stLocal >= a.station && stLocal <= b.station) {
      const t = (stLocal - a.station) / (b.station - a.station);
      return a[field] + t * (b[field] - a[field]);
    }
  }
  return 0;
}

// ─── Obtener Mu máximo en una zona ───────────────────────────────────────────
export function getZoneExtremes(
  envelope: EnvelopePoint[],
  fromStation: number,
  toStation: number
): { maxM3: number; minM3: number; maxV2: number; stationMaxM3: number; stationMinM3: number } {
  const zone = envelope.filter(
    p => p.stationGlobal >= fromStation - 1e-6 && p.stationGlobal <= toStation + 1e-6
  );
  if (zone.length === 0) return { maxM3: 0, minM3: 0, maxV2: 0, stationMaxM3: 0, stationMinM3: 0 };

  let maxM3 = -Infinity, minM3 = Infinity, maxV2 = 0;
  let stationMaxM3 = 0, stationMinM3 = 0;

  for (const p of zone) {
    if (p.maxM3 > maxM3) { maxM3 = p.maxM3; stationMaxM3 = p.stationGlobal; }
    if (p.minM3 < minM3) { minM3 = p.minM3; stationMinM3 = p.stationGlobal; }
    const absV = Math.max(Math.abs(p.maxV2), Math.abs(p.minV2));
    if (absV > maxV2) maxV2 = absV;
  }

  return {
    maxM3: maxM3 === -Infinity ? 0 : maxM3,
    minM3: minM3 === Infinity  ? 0 : minM3,
    maxV2,
    stationMaxM3,
    stationMinM3,
  };
}
