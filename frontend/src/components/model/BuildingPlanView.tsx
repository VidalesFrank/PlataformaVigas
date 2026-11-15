/**
 * Vista en planta 2D del edificio
 *  · Selección / renombrado de vigas (clic / doble-clic)
 *  · Asignación de etiquetas de ejes — el eje que se está etiquetando
 *    se resalta en AZUL tanto en el SVG como en la tabla
 *  · Agregar ejes personalizados (coordenada X o Y)
 *  · Eliminar ejes (auto-detectados → ocultar localmente; manuales → borrar)
 */
import { useState, useRef, useEffect } from 'react';
import type { BeamGroupSummary } from '../../types/index.js';

interface ViewBox { x: number; y: number; w: number; h: number }

interface Props {
  beamGroups:    BeamGroupSummary[];
  selectedIds:   string[];
  beamNames:     Record<string, string>;
  axisLabelsX:   Record<string, string>;   // "X.XX" → etiqueta (eje vertical)
  axisLabelsY:   Record<string, string>;   // "Y.XX" → etiqueta (eje horizontal)
  onToggle:      (id: string) => void;
  onRename:      (id: string, name: string) => void;
  onAxisLabelX:  (coord: number, label: string) => void;
  onAxisLabelY:  (coord: number, label: string) => void;
  onRemoveAxisX: (coord: number) => void;  // elimina eje manual del store
  onRemoveAxisY: (coord: number) => void;
}

const R2  = (v: number) => Math.round(v * 100) / 100;
const KEY = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

export function BuildingPlanView({
  beamGroups, selectedIds, beamNames,
  axisLabelsX, axisLabelsY,
  onToggle, onRename, onAxisLabelX, onAxisLabelY,
  onRemoveAxisX, onRemoveAxisY,
}: Props) {

  // ── Estado ────────────────────────────────────────────────────────────────
  const [hovered,      setHovered]     = useState<string | null>(null);
  const [renaming,     setRenaming]    = useState<string | null>(null);
  const [renameVal,    setRenameVal]   = useState('');
  const [editingAxisX, setEditAxisX]   = useState<number | null>(null);
  const [editingAxisY, setEditAxisY]   = useState<number | null>(null);
  const [hovAxX,       setHovAxX]      = useState<string | null>(null);  // key hovered en tabla
  const [hovAxY,       setHovAxY]      = useState<string | null>(null);
  const [hiddenX,      setHiddenX]     = useState<Set<string>>(new Set());
  const [hiddenY,      setHiddenY]     = useState<Set<string>>(new Set());
  const [addingAxis,   setAddingAxis]  = useState<'X' | 'Y' | null>(null);
  const [addInput,     setAddInput]    = useState('');

  // ── Zoom / Pan ────────────────────────────────────────────────────────────
  const svgRef = useRef<SVGSVGElement>(null);
  const [customVb, setCustomVb] = useState<ViewBox | null>(null);  // null = auto-fit
  const isPanning = useRef(false);
  const panStart  = useRef({ x: 0, y: 0, vbx: 0, vby: 0 });

  if (!beamGroups.length) return null;

  // ── Coordenadas desde vigas ───────────────────────────────────────────────
  const allX = beamGroups.flatMap(g => [g.startCoord.x, g.endCoord.x]);
  const allY = beamGroups.flatMap(g => [g.startCoord.y, g.endCoord.y]);
  const beamAxesX = [...new Set(allX.map(R2))].sort((a, b) => a - b);
  const beamAxesY = [...new Set(allY.map(R2))].sort((a, b) => a - b);
  const beamKX    = new Set(beamAxesX.map(KEY));
  const beamKY    = new Set(beamAxesY.map(KEY));

  // ── Ejes manuales (claves en axisLabels que no son de vigas) ─────────────
  const extraX = Object.keys(axisLabelsX).filter(k => !beamKX.has(k))
    .map(k => parseFloat(k)).filter(v => !isNaN(v)).sort((a, b) => a - b);
  const extraY = Object.keys(axisLabelsY).filter(k => !beamKY.has(k))
    .map(k => parseFloat(k)).filter(v => !isNaN(v)).sort((a, b) => a - b);

  // ── Todos los ejes y los visibles ────────────────────────────────────────
  const allAxX = [...new Set([...beamAxesX, ...extraX])].sort((a, b) => a - b);
  const allAxY = [...new Set([...beamAxesY, ...extraY])].sort((a, b) => a - b);
  const visX   = allAxX.filter(v => !hiddenX.has(KEY(v)));
  const visY   = allAxY.filter(v => !hiddenY.has(KEY(v)));

  // ── Bounding box (incluye ejes extra) ────────────────────────────────────
  const coordsX = [...allX, ...extraX];
  const coordsY = [...allY, ...extraY];
  const minX = Math.min(...coordsX), maxX = Math.max(...coordsX);
  const minY = Math.min(...coordsY), maxY = Math.max(...coordsY);

  // ── Escala proporcional: viewBox con aspect ratio real del edificio ──────
  // Auto-fit por defecto; si el usuario hizo zoom/pan se usa customVb.
  const M = 1.5;                          // margen en metros
  const realW = (maxX - minX) + 2 * M;
  const realH = (maxY - minY) + 2 * M;
  const BASE_W = 1000;
  const fitScale = BASE_W / Math.max(realW, 0.1);
  const W = BASE_W;
  const H = realH * fitScale;

  const vb: ViewBox = customVb ?? { x: 0, y: 0, w: W, h: H };
  // Convertir metros (mundo real) → unidades del viewBox (preservando la escala uniforme)
  const toSvg = (x: number, y: number) => ({
    sx: (x - minX + M) * fitScale,
    sy: H - (y - minY + M) * fitScale,
  });

  // ── Eje activo en SVG (editando > hover > nada) ───────────────────────────
  const activeKX = editingAxisX !== null ? KEY(editingAxisX) : hovAxX;
  const activeKY = editingAxisY !== null ? KEY(editingAxisY) : hovAxY;

  // ── Colores por sección ───────────────────────────────────────────────────
  const palette = ['#1D4ED8','#059669','#DC2626','#9333EA','#EA580C','#0891B2'];
  const secColors: Record<string, string> = {};
  [...new Set(beamGroups.map(g => g.sectionName))].forEach((s, i) => {
    secColors[s] = palette[i % palette.length];
  });
  const selSet = new Set(selectedIds);

  // ── Handlers ─────────────────────────────────────────────────────────────
  function hideAxis(val: number, ax: 'X' | 'Y') {
    const k = KEY(val);
    if (ax === 'X') {
      if (!beamKX.has(k)) onRemoveAxisX(val);           // manual → borrar del store
      else setHiddenX(p => new Set([...p, k]));          // auto   → ocultar local
    } else {
      if (!beamKY.has(k)) onRemoveAxisY(val);
      else setHiddenY(p => new Set([...p, k]));
    }
  }

  function commitAdd() {
    const v = parseFloat(addInput.replace(',', '.'));
    if (!isNaN(v)) {
      if (addingAxis === 'X') onAxisLabelX(v, '');
      else                    onAxisLabelY(v, '');
    }
    setAddingAxis(null); setAddInput('');
  }

  // ── Zoom con rueda (listener nativo passive:false para bloquear scroll) ──
  const vbRef = useRef(vb);
  useEffect(() => { vbRef.current = vb; }, [vb]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = vbRef.current;
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / rect.width  * cur.w + cur.x;
      const my = (e.clientY - rect.top)  / rect.height * cur.h + cur.y;
      setCustomVb({
        x: mx - (mx - cur.x) * factor,
        y: my - (my - cur.y) * factor,
        w: cur.w * factor,
        h: cur.h * factor,
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  function handleMouseDown(e: React.MouseEvent) {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      isPanning.current = true;
      panStart.current = { x: e.clientX, y: e.clientY, vbx: vb.x, vby: vb.y };
      e.preventDefault();
    }
  }
  function handleMouseMove(e: React.MouseEvent) {
    if (!isPanning.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dx = (e.clientX - panStart.current.x) / rect.width  * vb.w;
    const dy = (e.clientY - panStart.current.y) / rect.height * vb.h;
    setCustomVb({ ...vb, x: panStart.current.vbx - dx, y: panStart.current.vby - dy });
  }
  function handleMouseUp() { isPanning.current = false; }

  return (
    <div className="space-y-3">

      {/* ── Barra de ayuda zoom/pan ─────────────────────────────────────── */}
      <div className="flex items-center gap-2 text-xs text-brand-mid">
        <span>🖱 Rueda = zoom · Alt+Arrastre = pan</span>
        {customVb && (
          <button className="ml-auto btn-ghost text-xs px-2 py-1"
            onClick={() => setCustomVb(null)}>
            ⌖ Ajustar vista
          </button>
        )}
      </div>

      {/* ── SVG ─────────────────────────────────────────────────────────── */}
      <div className="relative bg-gradient-to-br from-slate-50 to-white border border-brand-border rounded-xl overflow-hidden shadow-sm"
           style={{ cursor: isPanning.current ? 'grabbing' : 'default' }}>
        <svg
          ref={svgRef}
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
          className="w-full h-auto block"
          style={{ maxHeight: '75vh', touchAction: 'none' }}
          preserveAspectRatio="xMidYMid meet"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >

          {/* Ejes X — líneas verticales */}
          {visX.map(xVal => {
            const k = KEY(xVal);
            const { sx } = toSvg(xVal, minY);
            const active = k === activeKX;
            const lbl = axisLabelsX[k] || `X${R2(xVal)}`;
            return (
              <g key={`ax-${k}`}>
                <line x1={sx} y1={0} x2={sx} y2={H}
                  stroke={active ? '#3B82F6' : '#E2E8F0'}
                  strokeWidth={active ? 2 : 0.7}
                  strokeDasharray={active ? undefined : '6 5'} />
                {active && <rect x={sx-30} y={0} width={60} height={28} fill="#DBEAFE" opacity={0.9} />}
                <text x={sx} y={20} textAnchor="middle" fontFamily="serif"
                  fontSize={active ? 18 : 14}
                  fill={active ? '#1D4ED8' : '#64748B'}
                  fontWeight={active ? 'bold' : 'normal'}
                  style={{ pointerEvents: 'none' }}>
                  {lbl}
                </text>
                {active && <rect x={sx-30} y={H-28} width={60} height={28} fill="#DBEAFE" opacity={0.9} />}
                <text x={sx} y={H-8} textAnchor="middle" fontFamily="serif"
                  fontSize={active ? 18 : 14}
                  fill={active ? '#1D4ED8' : '#64748B'}
                  fontWeight={active ? 'bold' : 'normal'}
                  style={{ pointerEvents: 'none' }}>
                  {lbl}
                </text>
              </g>
            );
          })}

          {/* Ejes Y — líneas horizontales */}
          {visY.map(yVal => {
            const k = KEY(yVal);
            const { sy } = toSvg(minX, yVal);
            const active = k === activeKY;
            const lbl = axisLabelsY[k] || `Y${R2(yVal)}`;
            return (
              <g key={`ay-${k}`}>
                <line x1={0} y1={sy} x2={W} y2={sy}
                  stroke={active ? '#3B82F6' : '#E2E8F0'}
                  strokeWidth={active ? 2 : 0.7}
                  strokeDasharray={active ? undefined : '6 5'} />
                {active && <rect x={0} y={sy-14} width={54} height={28} fill="#DBEAFE" opacity={0.9} />}
                <text x={8} y={sy + 6} fontFamily="serif"
                  fontSize={active ? 18 : 14}
                  fill={active ? '#1D4ED8' : '#64748B'}
                  fontWeight={active ? 'bold' : 'normal'}
                  style={{ pointerEvents: 'none' }}>
                  {lbl}
                </text>
              </g>
            );
          })}

          {/* Vigas */}
          {beamGroups.map(g => {
            const { sx: x1, sy: y1 } = toSvg(g.startCoord.x, g.startCoord.y);
            const { sx: x2, sy: y2 } = toSvg(g.endCoord.x,   g.endCoord.y);
            const isSel = selSet.has(g.id);
            const isHov = hovered === g.id;
            const col   = secColors[g.sectionName] ?? '#374151';
            const name  = beamNames[g.id] ?? g.id.split('_').slice(0,2).join('-');
            const mx = (x1+x2)/2, my = (y1+y2)/2;
            return (
              <g key={g.id} style={{ cursor: 'pointer' }}
                onClick={() => onToggle(g.id)}
                onDoubleClick={() => { setRenaming(g.id); setRenameVal(name); }}
                onMouseEnter={() => setHovered(g.id)}
                onMouseLeave={() => setHovered(null)}>
                <line x1={x1} y1={y1} x2={x2} y2={y2}
                  stroke={isSel ? col : '#94A3B8'}
                  strokeWidth={isSel ? 6 : isHov ? 5 : 3}
                  opacity={isSel ? 1 : 0.55} strokeLinecap="round" />
                {(isHov || isSel) && (
                  <text x={mx} y={my-10} textAnchor="middle" fontSize={14}
                    fill={col} fontFamily="Times New Roman, serif" fontWeight="bold"
                    style={{ pointerEvents: 'none' }}>
                    {name}
                  </text>
                )}
              </g>
            );
          })}

          {/* Nodos */}
          {visX.flatMap(xVal => visY.map(yVal => {
            const { sx, sy } = toSvg(xVal, yVal);
            const has = beamGroups.some(g =>
              (R2(g.startCoord.x)===R2(xVal) && R2(g.startCoord.y)===R2(yVal)) ||
              (R2(g.endCoord.x)===R2(xVal)   && R2(g.endCoord.y)===R2(yVal)));
            return has
              ? <circle key={`n-${xVal}-${yVal}`} cx={sx} cy={sy} r={6}
                  fill="white" stroke="#475569" strokeWidth={2} />
              : null;
          }))}
        </svg>

        {/* Tooltip viga */}
        {hovered && (
          <div className="absolute top-2 right-2 bg-white border border-brand-border rounded-lg px-3 py-2 text-xs shadow-lg">
            <p className="font-bold text-brand-dark">
              {beamNames[hovered] ?? hovered.split('_').slice(0,2).join('-')}
            </p>
            <p className="text-brand-mid">{beamGroups.find(g=>g.id===hovered)?.sectionName?.split('_(')[0]}</p>
            <p className="text-brand-mid">L = {beamGroups.find(g=>g.id===hovered)?.totalLength.toFixed(2)} m</p>
            <p className="text-xs text-blue-600 mt-1">Doble clic para renombrar</p>
          </div>
        )}

        {/* Modal renombrar */}
        {renaming && (
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
            <div className="bg-white rounded-xl shadow-xl p-5 w-72 space-y-3">
              <p className="font-semibold text-brand-dark text-sm">Renombrar viga</p>
              <p className="text-xs text-brand-mid font-mono">{renaming}</p>
              <input type="text" value={renameVal} autoFocus
                onChange={e => setRenameVal(e.target.value)}
                onKeyDown={e => {
                  if (e.key==='Enter')  { onRename(renaming, renameVal); setRenaming(null); }
                  if (e.key==='Escape') setRenaming(null);
                }}
                className="input text-sm" placeholder="Nombre de la viga (ej: V-A)" />
              <div className="flex gap-2 justify-end">
                <button className="btn-secondary text-xs" onClick={() => setRenaming(null)}>Cancelar</button>
                <button className="btn-primary text-xs"
                  onClick={() => { onRename(renaming, renameVal); setRenaming(null); }}>Guardar</button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Leyenda */}
      <div className="flex flex-wrap gap-2 text-xs items-center">
        {Object.entries(secColors).map(([sec, col]) => (
          <span key={sec} className="flex items-center gap-1">
            <span className="inline-block w-4 h-1.5 rounded" style={{ background: col }} />
            <span className="text-brand-mid">{sec.split('_(')[0]}</span>
          </span>
        ))}
        <span className="ml-2 text-brand-mid">· Clic = seleccionar · Doble clic = renombrar</span>
        <span className="flex items-center gap-1 ml-2 text-purple-600">
          <span className="text-sm">✦</span>
          <span>= eje manual</span>
        </span>
      </div>

      {/* ── Paneles de ejes ─────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3">

        {/* Ejes X */}
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <p className="text-xs font-semibold text-brand-dark">Ejes X — líneas verticales</p>
            <button className="text-xs text-brand-accent hover:text-blue-700 font-medium"
              onClick={() => { setAddingAxis('X'); setAddInput(''); }}>
              + Añadir eje
            </button>
          </div>
          <div className="card-body space-y-1">

            {/* Input agregar eje X */}
            {addingAxis === 'X' && (
              <div className="flex items-center gap-2 p-2 bg-blue-50 rounded-lg mb-1">
                <span className="text-xs text-brand-mid whitespace-nowrap">Abcisa X (m):</span>
                <input type="number" step="0.01" autoFocus
                  value={addInput} onChange={e => setAddInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key==='Enter')  commitAdd();
                    if (e.key==='Escape') { setAddingAxis(null); setAddInput(''); }
                  }}
                  className="input text-xs h-7 w-24" placeholder="ej: 5.20" />
                <button className="btn-primary text-xs px-2 py-1 h-7" onClick={commitAdd}>OK</button>
                <button className="btn-secondary text-xs px-2 py-1 h-7"
                  onClick={() => setAddingAxis(null)}>✕</button>
              </div>
            )}

            {visX.map(xVal => {
              const k     = KEY(xVal);
              const isEd  = editingAxisX === xVal;
              const isAct = k === activeKX;
              const isExt = !beamKX.has(k);
              return (
                <div key={k}
                  className={`flex items-center gap-1.5 rounded px-1.5 py-1 transition-colors group ${isAct ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-brand-light'}`}
                  onMouseEnter={() => setHovAxX(k)}
                  onMouseLeave={() => setHovAxX(null)}>
                  {/* Indicador de eje activo */}
                  <span className={`w-1.5 h-5 rounded-full flex-shrink-0 transition-colors ${isAct ? 'bg-blue-500' : 'bg-transparent'}`} />
                  <span className={`text-xs font-mono w-14 flex-shrink-0 ${isExt ? 'text-purple-600' : 'text-brand-mid'}`}>
                    {xVal}m{isExt ? '✦' : ''}
                  </span>
                  {isEd ? (
                    <input type="text" autoFocus
                      defaultValue={axisLabelsX[k] ?? ''}
                      className="input text-xs h-7 flex-1 min-w-0"
                      placeholder="ej: A, B, 1, 2…"
                      onBlur={e => { onAxisLabelX(xVal, e.target.value); setEditAxisX(null); }}
                      onKeyDown={e => {
                        if (e.key==='Enter')  (e.target as HTMLInputElement).blur();
                        if (e.key==='Escape') setEditAxisX(null);
                      }} />
                  ) : (
                    <button
                      className={`flex-1 text-left text-xs px-2 py-1 rounded transition-colors min-w-0 truncate ${
                        isAct ? 'text-blue-800 font-semibold' : 'text-brand-dark'}`}
                      onClick={() => setEditAxisX(xVal)}>
                      {axisLabelsX[k]
                        ? <span className="font-bold">{axisLabelsX[k]}</span>
                        : <span className="text-brand-mid italic">clic para etiquetar…</span>}
                    </button>
                  )}
                  <button
                    className="text-brand-mid hover:text-red-500 text-xs w-5 h-5 flex items-center justify-center rounded hover:bg-red-50 transition-colors flex-shrink-0 opacity-0 group-hover:opacity-100"
                    title={isExt ? 'Eliminar eje manual' : 'Ocultar eje'}
                    onClick={() => hideAxis(xVal, 'X')}>
                    ✕
                  </button>
                </div>
              );
            })}

            {hiddenX.size > 0 && (
              <button className="text-xs text-brand-mid hover:text-brand-dark underline mt-1 ml-2"
                onClick={() => setHiddenX(new Set())}>
                Mostrar {hiddenX.size} eje(s) oculto(s)
              </button>
            )}
          </div>
        </div>

        {/* Ejes Y */}
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <p className="text-xs font-semibold text-brand-dark">Ejes Y — líneas horizontales</p>
            <button className="text-xs text-brand-accent hover:text-blue-700 font-medium"
              onClick={() => { setAddingAxis('Y'); setAddInput(''); }}>
              + Añadir eje
            </button>
          </div>
          <div className="card-body space-y-1">

            {addingAxis === 'Y' && (
              <div className="flex items-center gap-2 p-2 bg-blue-50 rounded-lg mb-1">
                <span className="text-xs text-brand-mid whitespace-nowrap">Ordenada Y (m):</span>
                <input type="number" step="0.01" autoFocus
                  value={addInput} onChange={e => setAddInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key==='Enter')  commitAdd();
                    if (e.key==='Escape') { setAddingAxis(null); setAddInput(''); }
                  }}
                  className="input text-xs h-7 w-24" placeholder="ej: 3.50" />
                <button className="btn-primary text-xs px-2 py-1 h-7" onClick={commitAdd}>OK</button>
                <button className="btn-secondary text-xs px-2 py-1 h-7"
                  onClick={() => setAddingAxis(null)}>✕</button>
              </div>
            )}

            {visY.map(yVal => {
              const k     = KEY(yVal);
              const isEd  = editingAxisY === yVal;
              const isAct = k === activeKY;
              const isExt = !beamKY.has(k);
              return (
                <div key={k}
                  className={`flex items-center gap-1.5 rounded px-1.5 py-1 transition-colors group ${isAct ? 'bg-blue-50 ring-1 ring-blue-200' : 'hover:bg-brand-light'}`}
                  onMouseEnter={() => setHovAxY(k)}
                  onMouseLeave={() => setHovAxY(null)}>
                  <span className={`w-1.5 h-5 rounded-full flex-shrink-0 transition-colors ${isAct ? 'bg-blue-500' : 'bg-transparent'}`} />
                  <span className={`text-xs font-mono w-14 flex-shrink-0 ${isExt ? 'text-purple-600' : 'text-brand-mid'}`}>
                    {yVal}m{isExt ? '✦' : ''}
                  </span>
                  {isEd ? (
                    <input type="text" autoFocus
                      defaultValue={axisLabelsY[k] ?? ''}
                      className="input text-xs h-7 flex-1 min-w-0"
                      placeholder="ej: 1, 2, A, B…"
                      onBlur={e => { onAxisLabelY(yVal, e.target.value); setEditAxisY(null); }}
                      onKeyDown={e => {
                        if (e.key==='Enter')  (e.target as HTMLInputElement).blur();
                        if (e.key==='Escape') setEditAxisY(null);
                      }} />
                  ) : (
                    <button
                      className={`flex-1 text-left text-xs px-2 py-1 rounded transition-colors min-w-0 truncate ${
                        isAct ? 'text-blue-800 font-semibold' : 'text-brand-dark'}`}
                      onClick={() => setEditAxisY(yVal)}>
                      {axisLabelsY[k]
                        ? <span className="font-bold">{axisLabelsY[k]}</span>
                        : <span className="text-brand-mid italic">clic para etiquetar…</span>}
                    </button>
                  )}
                  <button
                    className="text-brand-mid hover:text-red-500 text-xs w-5 h-5 flex items-center justify-center rounded hover:bg-red-50 transition-colors flex-shrink-0 opacity-0 group-hover:opacity-100"
                    title={isExt ? 'Eliminar eje manual' : 'Ocultar eje'}
                    onClick={() => hideAxis(yVal, 'Y')}>
                    ✕
                  </button>
                </div>
              );
            })}

            {hiddenY.size > 0 && (
              <button className="text-xs text-brand-mid hover:text-brand-dark underline mt-1 ml-2"
                onClick={() => setHiddenY(new Set())}>
                Mostrar {hiddenY.size} eje(s) oculto(s)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
