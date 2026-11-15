import { useState } from 'react';
import { useProjectStore } from '../../store/useProjectStore.js';

export function Step6Export() {
  const { designResults, config, axisLabelsX, axisLabelsY, setStep,
          beamNames, customBeamGroups } = useProjectStore();
  const [downloading, setDownloading] = useState<string>('');

  async function downloadPliego() {
    setDownloading('pliego');
    try {
      const nameMap: Record<string, string> = {
        ...beamNames,
        ...Object.fromEntries(customBeamGroups.map(g => [g.id, g.name])),
      };
      const res = await fetch('/api/design/export/dxf/pliego', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ axisLabelsX, axisLabelsY, beamNames: nameMap }),
      });
      if (!res.ok) throw new Error('Error generando DXF pliego');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'despiece_pliego.dwg'; a.click();
      URL.revokeObjectURL(url);
    } catch { alert('Error descargando DXF pliego'); }
    finally { setDownloading(''); }
  }

  async function downloadDXF() {
    setDownloading('dxf');
    try {
      // POST con las etiquetas de ejes asignadas en la plataforma
      // Construir mapa completo de nombres: auto-grupos renombrados + grupos manuales
      const nameMap: Record<string, string> = {
        ...beamNames,
        ...Object.fromEntries(customBeamGroups.map(g => [g.id, g.name])),
      };
      const res = await fetch('/api/design/export/dxf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          axisLabelsX,
          axisLabelsY,
          beamNames: nameMap,
        }),
      });
      if (!res.ok) throw new Error('Error generando DXF');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'despiece_vigas.dwg'; a.click();
      URL.revokeObjectURL(url);
    } catch { alert('Error descargando DXF'); }
    finally { setDownloading(''); }
  }

  async function downloadPDF() {
    setDownloading('pdf');
    try {
      const res = await fetch('/api/design/export/pdf');
      if (!res.ok) throw new Error('Error generando PDF');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'memoria_calculo_vigas.pdf'; a.click();
      URL.revokeObjectURL(url);
    } catch { alert('Error descargando PDF de memoria'); }
    finally { setDownloading(''); }
  }

  function downloadCSV() {
    setDownloading('csv');
    const headers = [
      'Piso', 'Dirección', 'Sección', 'L (m)',
      'Apoyo Izq Inf', 'Apoyo Izq Sup',
      'Centro Inf', 'Centro Sup',
      'Apoyo Der Inf', 'Apoyo Der Sup',
      'lo confinado (m)', 'Estribo confinado', 'Estribo central',
      'Mpr Izq (kN-m)', 'Mpr Der (kN-m)', 'Estado',
    ];

    const rows = designResults.map(r => {
      // Buscar zonas por etiqueta (ahora puede haber N zonas según los frames)
      const zIzq = r.flexureZones.find(z => z.label === 'Apoyo Izquierdo') ?? r.flexureZones[0];
      const zDer = r.flexureZones.find(z => z.label === 'Apoyo Derecho')   ?? r.flexureZones[r.flexureZones.length - 1];
      const vanos = r.flexureZones.filter(z => z.label.startsWith('Vano'));
      const zCen = vanos[Math.floor(vanos.length / 2)] ?? r.flexureZones[Math.floor(r.flexureZones.length / 2)];
      return [
        r.story, r.direction, r.section, r.totalLength.toFixed(2),
        `${zIzq.bot.count}#${zIzq.bot.barNumber}`,
        `${zIzq.top.count}#${zIzq.top.barNumber}`,
        `${zCen.bot.count}#${zCen.bot.barNumber}`,
        `${zCen.top.count}#${zCen.top.barNumber}`,
        `${zDer.bot.count}#${zDer.bot.barNumber}`,
        `${zDer.top.count}#${zDer.top.barNumber}`,
        r.shear.confinedLength.toFixed(2),
        `#${r.shear.zones[0].barNumber}@${r.shear.zones[0].spacing_cm}cm`,
        `#${r.shear.zones[1].barNumber}@${r.shear.zones[1].spacing_cm}cm`,
        r.Mpr_left.toFixed(1), r.Mpr_right.toFixed(1),
        r.ok ? 'OK' : 'Advertencias',
      ];
    });

    const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'despiece_vigas.csv';
    a.click();
    URL.revokeObjectURL(url);
    setDownloading('');
  }

  const okCount   = designResults.filter(r => r.ok).length;
  const warnCount = designResults.filter(r => !r.ok).length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-brand-dark">Exportar resultados</h2>
        <p className="text-sm text-brand-mid mt-1">
          Descargue los planos de despiece en AutoCAD y la tabla de armado en Excel.
        </p>
      </div>

      {/* Resumen */}
      <div className="card">
        <div className="card-body">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            <div>
              <div className="text-2xl font-bold text-brand-accent">{designResults.length}</div>
              <div className="text-xs text-brand-mid">vigas diseñadas</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-brand-ok">{okCount}</div>
              <div className="text-xs text-brand-mid">sin advertencias</div>
            </div>
            <div>
              <div className={`text-2xl font-bold ${warnCount > 0 ? 'text-brand-warn' : 'text-brand-ok'}`}>{warnCount}</div>
              <div className="text-xs text-brand-mid">con advertencias</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-brand-dark">{config.ductility}</div>
              <div className="text-xs text-brand-mid">nivel ductilidad</div>
            </div>
          </div>
        </div>
      </div>

      {/* Opciones de exportación */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center text-2xl">📐</div>
            <div>
              <h3 className="font-bold text-brand-dark">Planos AutoCAD (DXF)</h3>
              <p className="text-xs text-brand-mid">Compatible con AutoCAD, BricsCAD, LibreCAD</p>
            </div>
          </div>
          <p className="text-sm text-brand-mid">
            Genera el despiece completo de vigas con vista en elevación, cortes transversales,
            armado longitudinal, zonas de confinamiento y tabla de resumen.
          </p>
          <ul className="text-xs text-brand-mid space-y-1">
            <li>• Elevación con barras longitudinales y estribos</li>
            <li>• Cortes A-A (zona confinada) y B-B (zona central)</li>
            <li>• Cotas de longitudes de confinamiento</li>
            <li>• Tabla de resumen de armado</li>
          </ul>
          <button
            className="btn-primary w-full"
            onClick={downloadDXF}
            disabled={downloading === 'dxf'}
          >
            {downloading === 'dxf'
              ? <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Generando...
                </span>
              : '⬇ Descargar DXF'}
          </button>
        </div>

        {/* ─── Pliego por piso (DXF formato hoja) ─── */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-indigo-50 rounded-xl flex items-center justify-center text-2xl">📏</div>
            <div>
              <h3 className="font-bold text-brand-dark">Pliego por piso (DXF)</h3>
              <p className="text-xs text-brand-mid">Vigas organizadas en filas de 40 m — escala 1:50</p>
            </div>
          </div>
          <p className="text-sm text-brand-mid">
            Organiza todas las vigas piso a piso en filas de 40 m de ancho, con 1 m de
            separación horizontal y 4 m entre filas. Listo para imprimir en pliego a escala 1:50.
          </p>
          <ul className="text-xs text-brand-mid space-y-1">
            <li>• Agrupado automático por piso (Story)</li>
            <li>• Filas de 40 m: vigas lado a lado con 1 m de separación</li>
            <li>• 4 m de separación entre filas, 2.5 m extra entre pisos</li>
            <li>• Etiqueta de piso encima de cada grupo</li>
          </ul>
          <button
            className="btn-primary w-full bg-indigo-600 hover:bg-indigo-700"
            onClick={downloadPliego}
            disabled={downloading === 'pliego'}
          >
            {downloading === 'pliego'
              ? <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Generando pliego...
                </span>
              : '⬇ Descargar Pliego DXF'}
          </button>
        </div>

        {/* ─── Memoria de cálculo PDF ─── */}
        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-red-50 rounded-xl flex items-center justify-center text-2xl">📄</div>
            <div>
              <h3 className="font-bold text-brand-dark">Memoria de cálculo (PDF)</h3>
              <p className="text-xs text-brand-mid">
                Justificación NSR-10 completa: sección, flexión, cortante, refuerzo y cantidades
              </p>
            </div>
          </div>
          <ul className="text-xs text-brand-mid space-y-1">
            <li>• Verificación φMn ≥ Mu por zona (apoyo izq, centro, apoyo der)</li>
            <li>• Verificación φVn ≥ Vu por zona (confinada y central)</li>
            <li>• Layout de barras: corridas + bastones con longitudes</li>
            <li>• Cuadro de cantidades por calibre (#3, #4, #5, #6, #7, #8)</li>
            <li>• Estado OK / INSUFICIENTE con sugerencias de sección</li>
          </ul>
          <button
            className="btn-primary w-full bg-red-600 hover:bg-red-700"
            onClick={downloadPDF}
            disabled={downloading === 'pdf'}
          >
            {downloading === 'pdf'
              ? <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Generando PDF...
                </span>
              : '⬇ Descargar Memoria de Cálculo PDF'}
          </button>
        </div>

        <div className="card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-green-50 rounded-xl flex items-center justify-center text-2xl">📋</div>
            <div>
              <h3 className="font-bold text-brand-dark">Tabla de armado (CSV)</h3>
              <p className="text-xs text-brand-mid">Compatible con Excel, Google Sheets</p>
            </div>
          </div>
          <p className="text-sm text-brand-mid">
            Exporta la tabla resumen del armado de todas las vigas en formato CSV para
            integrarlo en memorias de cálculo o documentos de proyecto.
          </p>
          <ul className="text-xs text-brand-mid space-y-1">
            <li>• Refuerzo por zona (apoyo y centro)</li>
            <li>• Especificación de estribos por zona</li>
            <li>• Momentos probables Mpr</li>
            <li>• Estado de verificación NSR-10</li>
          </ul>
          <button
            className="btn-primary w-full bg-brand-ok hover:bg-green-600"
            onClick={downloadCSV}
            disabled={downloading === 'csv'}
          >
            {downloading === 'csv' ? 'Generando...' : '⬇ Descargar CSV'}
          </button>
        </div>
      </div>

      {/* Vista previa de la tabla */}
      <div className="card overflow-hidden">
        <div className="card-header">
          <h3 className="font-semibold text-brand-dark text-sm">Vista previa — Armado de vigas</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="table-header">
                <th className="px-3 py-2.5 text-left">Piso / Dir</th>
                <th className="px-3 py-2.5 text-right">L (m)</th>
                <th className="px-3 py-2.5 text-center">Apoyo Izq ↑↓</th>
                <th className="px-3 py-2.5 text-center">Centro ↑↓</th>
                <th className="px-3 py-2.5 text-center">Apoyo Der ↑↓</th>
                <th className="px-3 py-2.5 text-center">Estribo conf.</th>
                <th className="px-3 py-2.5 text-center">Estribo cent.</th>
                <th className="px-3 py-2.5 text-center">lo (m)</th>
              </tr>
            </thead>
            <tbody>
              {designResults.slice(0, 15).map((r, i) => (
                <tr key={r.beamGroupId} className={`border-t border-brand-border ${i % 2 === 0 ? 'bg-white' : 'bg-brand-light'}`}>
                  <td className="px-3 py-2 font-mono font-medium text-brand-dark">
                    {r.story}_{r.direction}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{r.totalLength.toFixed(2)}</td>
                  <td className="px-3 py-2 text-center font-mono">
                    {r.flexureZones[0].top.count}#{r.flexureZones[0].top.barNumber}↑ / {r.flexureZones[0].bot.count}#{r.flexureZones[0].bot.barNumber}↓
                  </td>
                  <td className="px-3 py-2 text-center font-mono">
                    {r.flexureZones[1].top.count}#{r.flexureZones[1].top.barNumber}↑ / {r.flexureZones[1].bot.count}#{r.flexureZones[1].bot.barNumber}↓
                  </td>
                  <td className="px-3 py-2 text-center font-mono">
                    {r.flexureZones[2].top.count}#{r.flexureZones[2].top.barNumber}↑ / {r.flexureZones[2].bot.count}#{r.flexureZones[2].bot.barNumber}↓
                  </td>
                  <td className="px-3 py-2 text-center font-mono font-bold text-brand-accent">
                    #{r.shear.zones[0].barNumber}@{r.shear.zones[0].spacing_cm}cm
                  </td>
                  <td className="px-3 py-2 text-center font-mono">
                    #{r.shear.zones[1].barNumber}@{r.shear.zones[1].spacing_cm}cm
                  </td>
                  <td className="px-3 py-2 text-center font-mono">{r.shear.confinedLength.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {designResults.length > 15 && (
            <div className="text-center py-3 text-xs text-brand-mid border-t border-brand-border">
              ... y {designResults.length - 15} vigas más en el archivo CSV
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-between">
        <button className="btn-secondary" onClick={() => setStep('design')}>← Volver al diseño</button>
        <button className="btn-ghost" onClick={() => setStep('import')}>
          Nuevo proyecto
        </button>
      </div>
    </div>
  );
}
