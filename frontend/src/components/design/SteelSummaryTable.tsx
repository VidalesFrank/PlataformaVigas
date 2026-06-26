/**
 * Cuadro de cantidades de acero por calibre
 * Discrimina: corridas, bastones y estribos — con longitudes y pesos
 */
import type { BeamDesignApiResult } from '../../types/index.js';
import {
  computeSteelSummary, suggestSection,
  type BarLineItem,
} from '../../utils/steelUtils.js';

// Colores por tipo de barra
function rowColor(tipo: string): string {
  if (tipo.includes('orrida'))   return 'bg-blue-50';
  if (tipo.includes('astón'))    return 'bg-green-50';
  if (tipo.includes('stribo'))   return 'bg-amber-50';
  return '';
}

interface Props {
  result: BeamDesignApiResult;
  showSuggestion?: boolean;
}

export function SteelSummaryTable({ result, showSuggestion = true }: Props) {
  const summary    = computeSteelSummary(result);
  const suggestion = showSuggestion ? suggestSection(result) : null;

  return (
    <div className="space-y-4">

      {/* ── Sugerencia de sección cuando la capacidad es insuficiente ────── */}
      {suggestion && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 space-y-1">
          <p className="text-xs font-bold text-amber-800 flex items-center gap-2">
            <span className="text-base">⚠</span> Sección insuficiente — sugerencia NSR-10
          </p>
          <p className="text-xs text-amber-700">
            <span className="font-mono font-semibold">Mu_max = {suggestion.maxMu} kN·m</span>
            {' '}excede la capacidad máxima de la sección{' '}
            <span className="font-mono font-semibold">
              {suggestion.currentB}×{suggestion.currentH} cm
            </span>
          </p>
          <p className="text-xs text-amber-800 font-medium">
            → {suggestion.text}
          </p>
          {suggestion.suggestH && (
            <div className="mt-1 flex gap-3 text-xs">
              <span className="px-2 py-0.5 bg-amber-200 text-amber-900 rounded font-mono font-bold">
                Opción A: {suggestion.currentB}×{suggestion.suggestH} cm
                {' '}(+{suggestion.suggestH - suggestion.currentH}cm al peralte)
              </span>
            </div>
          )}
          {suggestion.suggestB && (
            <div className="mt-1 flex gap-3 text-xs">
              <span className="px-2 py-0.5 bg-amber-200 text-amber-900 rounded font-mono font-bold">
                Opción B: {suggestion.suggestB}×{suggestion.currentH} cm
                {' '}(+{suggestion.suggestB - suggestion.currentB}cm a la base)
              </span>
            </div>
          )}
        </div>
      )}

      {/* ── Tabla de cantidades ──────────────────────────────────────────── */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-brand-dark text-white">
              <th className="px-3 py-2 text-left">Calibre</th>
              <th className="px-3 py-2 text-left">Descripción</th>
              <th className="px-3 py-2 text-right">Piezas</th>
              <th className="px-3 py-2 text-right">L. media (m)</th>
              <th className="px-3 py-2 text-right">L. total (m)</th>
              <th className="px-3 py-2 text-right">Peso (kg/m)</th>
              <th className="px-3 py-2 text-right font-bold">Total (kg)</th>
            </tr>
          </thead>
          <tbody>
            {/* Filas por calibre */}
            {[...summary.byBar.entries()]
              .sort(([a], [b]) => parseInt(a.slice(1)) - parseInt(b.slice(1)))
              .map(([barKey, items]) => (
                items.map((item: BarLineItem, i: number) => (
                  <tr key={`${barKey}-${i}`}
                      className={`border-b border-gray-200 ${rowColor(item.tipo)}`}>
                    <td className="px-3 py-1.5 font-mono font-bold text-brand-accent">
                      {i === 0 ? barKey : ''}
                    </td>
                    <td className="px-3 py-1.5 text-brand-dark">{item.tipo}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{item.piezas}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{item.longMedia.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right font-mono">{item.longTotal.toFixed(2)}</td>
                    <td className="px-3 py-1.5 text-right font-mono text-brand-mid">
                      {item.pesoPorMetro.toFixed(3)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-mono font-semibold text-brand-dark">
                      {item.totalKg.toFixed(1)}
                    </td>
                  </tr>
                ))
              ))}

            {/* Subtotales */}
            <tr className="bg-blue-100 border-t-2 border-blue-300 font-semibold">
              <td className="px-3 py-2 text-xs" colSpan={6}>
                Subtotal refuerzo longitudinal
              </td>
              <td className="px-3 py-2 text-right font-mono font-bold text-blue-800">
                {summary.totalLongKg.toFixed(1)} kg
              </td>
            </tr>
            <tr className="bg-amber-100 border-b border-amber-300 font-semibold">
              <td className="px-3 py-2 text-xs" colSpan={6}>
                Subtotal estribos
              </td>
              <td className="px-3 py-2 text-right font-mono font-bold text-amber-800">
                {summary.totalEstKg.toFixed(1)} kg
              </td>
            </tr>

            {/* Total general */}
            <tr className="bg-brand-dark text-white font-bold text-sm">
              <td className="px-3 py-2.5" colSpan={6}>
                TOTAL ACERO VIGA
              </td>
              <td className="px-3 py-2.5 text-right font-mono text-lg">
                {summary.totalKg.toFixed(1)} kg
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Leyenda de colores */}
      <div className="flex flex-wrap gap-3 text-xs text-brand-mid">
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-blue-100 border border-blue-200" />
          Corridas (barras en toda la longitud)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-green-100 border border-green-200" />
          Bastones (refuerzo adicional por zona)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-amber-100 border border-amber-200" />
          Estribos (#3 transversal)
        </span>
      </div>
    </div>
  );
}
