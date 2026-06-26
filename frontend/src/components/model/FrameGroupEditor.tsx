/**
 * Editor de agrupación manual de frames en vigas
 *
 * Permite al usuario:
 *  · Hacer zoom y navegar en el plano del edificio
 *  · Ver frames individuales (vigas y columnas)
 *  · Seleccionar múltiples frames (clic / clic+Ctrl / arrastre de selección)
 *  · Agruparlos como una "viga" con nombre personalizado
 *  · Editar y eliminar grupos existentes
 *  · Ver la continuidad sugerida (frames que comparten joint, ángulo < 45°)
 *
 * Regla de continuidad automática sugerida:
 *   Frame A y Frame B son continuos si:
 *     1. Comparten un joint (endCoord de A = startCoord de B, o viceversa)
 *     2. El ángulo entre ellos es < 45°
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import type { FrameElementData, CustomBeamGroup } from '../../types/index.js';

// ─── Tipos ───────────────────────────────────────────────────────────────────
interface Props {
  frames:         FrameElementData[];
  story:          string;
  customGroups:   CustomBeamGroup[];
  onAddGroup:     (g: CustomBeamGroup) => void;
  onRemoveGroup:  (id: string) => void;
  onUpdateGroup:  (id: string, ch: Partial<CustomBeamGroup>) => void;
}

interface ViewBox { x: number; y: number; w: number; h: number }

const ROUND2 = (v: number) => Math.round(v * 100) / 100;
const NEAR   = (a: {x:number;y:number}, b: {x:number;y:number}, tol=0.05) =>
  Math.abs(a.x-b.x) < tol && Math.abs(a.y-b.y) < tol;

// ─── Calcular ángulo entre dos vectores ──────────────────────────────────────
function angleBetween(
  a: { start: {x:number;y:number}; end: {x:number;y:number} },
  b: { start: {x:number;y:number}; end: {x:number;y:number} },
): number {
  const dxA = a.end.x - a.start.x, dyA = a.end.y - a.start.y;
  const dxB = b.end.x - b.start.x, dyB = b.end.y - b.start.y;
  const dot = dxA*dxB + dyA*dyB;
  const magA = Math.sqrt(dxA*dxA + dyA*dyA);
  const magB = Math.sqrt(dxB*dxB + dyB*dyB);
  if (magA < 1e-6 || magB < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, dot / (magA * magB)));
  return Math.acos(Math.abs(cos)) * 180 / Math.PI;
}

// ─── Encontrar frames continuos desde un frame semilla ───────────────────────
function findContinuousFrames(seed: FrameElementData, allFrames: FrameElementData[]): number[] {
  const MAX_ANGLE = 45;
  const result = new Set<number>([seed.uniqueName]);
  const queue  = [seed];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const f of allFrames) {
      if (result.has(f.uniqueName)) continue;
      // Verificar si comparten joint
      const sharesJoint = NEAR(current.endCoord, f.startCoord) ||
                          NEAR(current.endCoord, f.endCoord) ||
                          NEAR(current.startCoord, f.startCoord) ||
                          NEAR(current.startCoord, f.endCoord);
      if (!sharesJoint) continue;
      // Verificar ángulo
      const angle = angleBetween(current, f);
      if (angle <= MAX_ANGLE) {
        result.add(f.uniqueName);
        queue.push(f);
      }
    }
  }
  return [...result];
}

// ─── Colores por tipo de grupo ────────────────────────────────────────────────
const GROUP_COLORS = [
  '#1D4ED8','#059669','#9333EA','#EA580C','#0891B2',
  '#DC2626','#065F46','#7C3AED','#D97706','#0E7490',
];

// ══════════════════════════════════════════════════════════════════════════════
// COMPONENTE PRINCIPAL
// ══════════════════════════════════════════════════════════════════════════════
export function FrameGroupEditor({ frames, story, customGroups, onAddGroup, onRemoveGroup, onUpdateGroup }: Props) {
  const svgRef         = useRef<SVGSVGElement>(null);
  const [vb, setVb]    = useState<ViewBox | null>(null);   // null = auto-fit
  const [selected,     setSelected]    = useState<Set<number>>(new Set());
  const [hovered,      setHovered]     = useState<number | null>(null);
  const [groupName,    setGroupName]   = useState('');
  const [editingId,    setEditingId]   = useState<string | null>(null);
  const [showColumns,  setShowColumns] = useState(false);
  const [showSuggest,  setShowSuggest] = useState(true);
  const [suggested,    setSuggested]   = useState<number[]>([]);  // frames sugeridos desde hover
  const isPanning = useRef(false);
  const panStart  = useRef({ x: 0, y: 0, vbx: 0, vby: 0 });

  // Filtrar frames del piso seleccionado
  const storyFrames = frames.filter(f =>
    f.story === story && (showColumns || f.designType === 'Beam')
  );

  // Bounding box
  const allPts = storyFrames.flatMap(f => [f.startCoord, f.endCoord]);
  const minX = Math.min(...allPts.map(p => p.x));
  const maxX = Math.max(...allPts.map(p => p.x));
  const minY = Math.min(...allPts.map(p => p.y));
  const maxY = Math.max(...allPts.map(p => p.y));
  const pad  = Math.max((maxX-minX), (maxY-minY)) * 0.08;

  // ViewBox inicial (auto-fit)
  const fitVb: ViewBox = {
    x: minX - pad, y: minY - pad,
    w: (maxX - minX) + 2*pad,
    h: (maxY - minY) + 2*pad,
  };
  const currentVb = vb ?? fitVb;

  // Escalar SVG coords a pantalla
  const W = 800, H = 520;
  const toSvgX = (x: number) => ((x - currentVb.x) / currentVb.w) * W;
  const toSvgY = (y: number) => H - ((y - currentVb.y) / currentVb.h) * H;

  // ── Mapas de pertenencia ──────────────────────────────────────────────────
  const frameToCustomGroup = new Map<number, string>();
  customGroups.forEach(g => g.frameIds.forEach(id => frameToCustomGroup.set(id, g.id)));

  const groupColorMap = new Map<string, string>();
  customGroups.forEach((g, i) => groupColorMap.set(g.id, GROUP_COLORS[i % GROUP_COLORS.length]));

  // ── Zoom con rueda ────────────────────────────────────────────────────────
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.15 : 0.87;
    const rect = svgRef.current!.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width)  * currentVb.w + currentVb.x;
    const my = ((1 - (e.clientY - rect.top) / rect.height)) * currentVb.h + currentVb.y;
    setVb({
      x: mx - (mx - currentVb.x) * factor,
      y: my - (my - currentVb.y) * factor,
      w: currentVb.w * factor,
      h: currentVb.h * factor,
    });
  }, [currentVb]);

  // ── Pan con arrastre ──────────────────────────────────────────────────────
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      isPanning.current = true;
      panStart.current = { x: e.clientX, y: e.clientY, vbx: currentVb.x, vby: currentVb.y };
      e.preventDefault();
    }
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning.current) return;
    const rect = svgRef.current!.getBoundingClientRect();
    const dx = (e.clientX - panStart.current.x) / rect.width  * currentVb.w;
    const dy = (e.clientY - panStart.current.y) / rect.height * currentVb.h;
    setVb({ ...currentVb, x: panStart.current.vbx - dx, y: panStart.current.vby + dy });
  };
  const handleMouseUp = () => { isPanning.current = false; };

  // ── Clic en frame ─────────────────────────────────────────────────────────
  const handleFrameClick = (uniqueName: number, e: React.MouseEvent) => {
    if (isPanning.current) return;
    e.stopPropagation();
    const next = new Set(selected);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      // Ctrl+clic = toggle individual
      next.has(uniqueName) ? next.delete(uniqueName) : next.add(uniqueName);
    } else {
      // Clic simple = selección única (o deselección si ya estaba)
      if (next.size === 1 && next.has(uniqueName)) next.clear();
      else { next.clear(); next.add(uniqueName); }
    }
    setSelected(next);
  };

  // ── Hover: mostrar frames continuos sugeridos ─────────────────────────────
  const handleFrameHover = (uniqueName: number | null) => {
    setHovered(uniqueName);
    if (uniqueName && showSuggest) {
      const seed = storyFrames.find(f => f.uniqueName === uniqueName);
      if (seed) setSuggested(findContinuousFrames(seed, storyFrames));
    } else {
      setSuggested([]);
    }
  };

  // ── Seleccionar frames continuos desde el hovered ────────────────────────
  const selectContinuous = () => {
    if (suggested.length > 0) setSelected(new Set(suggested));
  };

  // ── Crear grupo desde selección ───────────────────────────────────────────
  const createGroup = () => {
    if (selected.size === 0) return;
    const selectedFrames = storyFrames.filter(f => selected.has(f.uniqueName));
    const mainSection = selectedFrames[0]?.sectionName ?? '';
    const newGroup: CustomBeamGroup = {
      id:          `custom-${Date.now()}`,
      name:        groupName.trim() || `V-${customGroups.length + 1}`,
      story,
      frameIds:    [...selected],
      sectionName: mainSection,
    };
    onAddGroup(newGroup);
    setSelected(new Set());
    setGroupName('');
  };

  // ── Seleccionar todos los frames de un grupo ──────────────────────────────
  const selectGroup = (groupId: string) => {
    const g = customGroups.find(g => g.id === groupId);
    if (g) setSelected(new Set(g.frameIds));
  };

  const selectedFrames = storyFrames.filter(f => selected.has(f.uniqueName));
  const hasOverlap = selectedFrames.some(f => frameToCustomGroup.has(f.uniqueName));

  return (
    <div className="grid grid-cols-3 gap-3">

      {/* ── SVG del plano ─────────────────────────────────────────────────── */}
      <div className="col-span-2">
        <div className="flex items-center gap-2 mb-2 text-xs text-brand-mid">
          <span className="font-medium text-brand-dark">Selección de Frames</span>
          <span>·</span>
          <span>🖱 Rueda = zoom · Alt+Arrastre = pan · Clic = seleccionar · Ctrl+Clic = añadir</span>
          <button className="ml-auto btn-ghost text-xs px-2 py-1" onClick={() => setVb(null)}>
            ⌖ Ajustar
          </button>
        </div>

        <div className="border border-brand-border rounded-xl overflow-hidden bg-gray-50"
             style={{ cursor: isPanning.current ? 'grabbing' : 'default' }}>
          <svg
            ref={svgRef}
            width={W} height={H}
            viewBox={`0 0 ${W} ${H}`}
            style={{ width: '100%', height: 'auto', display: 'block' }}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onClick={() => { if (!isPanning.current) setSelected(new Set()); }}
          >
            {/* Fondo */}
            <rect x={0} y={0} width={W} height={H} fill="#f9fafb" />

            {/* Frames individuales */}
            {storyFrames.map(f => {
              const x1 = toSvgX(f.startCoord.x), y1 = toSvgY(f.startCoord.y);
              const x2 = toSvgX(f.endCoord.x),   y2 = toSvgY(f.endCoord.y);
              const isSelected  = selected.has(f.uniqueName);
              const isSuggested = suggested.includes(f.uniqueName) && !isSelected;
              const groupId     = frameToCustomGroup.get(f.uniqueName);
              const groupColor  = groupId ? groupColorMap.get(groupId) : undefined;
              const isHovered   = hovered === f.uniqueName;

              let stroke = '#CBD5E1';     // default gris
              let sw     = 1.5;
              if (groupColor)   { stroke = groupColor; sw = 3; }
              if (isSuggested)  { stroke = '#F59E0B';  sw = 2; }
              if (isSelected)   { stroke = '#DC2626';  sw = 3.5; }
              if (isHovered && !isSelected) { stroke = '#3B82F6'; sw = 2.5; }

              return (
                <g key={f.uniqueName}>
                  {/* Hit area más grande para facilitar selección */}
                  <line x1={x1} y1={y1} x2={x2} y2={y2}
                    stroke="transparent" strokeWidth={12}
                    style={{ cursor: 'pointer' }}
                    onClick={e => handleFrameClick(f.uniqueName, e)}
                    onMouseEnter={() => handleFrameHover(f.uniqueName)}
                    onMouseLeave={() => handleFrameHover(null)}
                  />
                  {/* Línea visible */}
                  <line x1={x1} y1={y1} x2={x2} y2={y2}
                    stroke={stroke} strokeWidth={sw} strokeLinecap="round"
                    style={{ pointerEvents: 'none' }}
                    opacity={f.designType === 'Column' ? 0.4 : 1}
                  />
                  {/* Etiqueta en hover */}
                  {isHovered && (
                    <text x={(x1+x2)/2} y={(y1+y2)/2 - 6}
                      textAnchor="middle" fontSize={9} fill={stroke}
                      fontFamily="monospace" style={{ pointerEvents: 'none' }}>
                      {f.label} {f.sectionName.split('_(')[0].replace('01_V_','')}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodos (joints) */}
            {[...new Map(
              storyFrames.flatMap(f => [
                [`${f.startCoord.x},${f.startCoord.y}`, f.startCoord],
                [`${f.endCoord.x},${f.endCoord.y}`,   f.endCoord],
              ])
            ).values()].map((pt, i) => (
              <circle key={i}
                cx={toSvgX(pt.x)} cy={toSvgY(pt.y)} r={3}
                fill="white" stroke="#64748B" strokeWidth={1.5}
                style={{ pointerEvents: 'none' }}
              />
            ))}
          </svg>
        </div>

        {/* Controles bajo el SVG */}
        <div className="flex items-center gap-2 mt-2 text-xs">
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={showColumns}
              onChange={e => setShowColumns(e.target.checked)} className="rounded" />
            <span className="text-brand-mid">Ver columnas</span>
          </label>
          <label className="flex items-center gap-1 cursor-pointer ml-2">
            <input type="checkbox" checked={showSuggest}
              onChange={e => setShowSuggest(e.target.checked)} className="rounded" />
            <span className="text-brand-mid">Sugerir continuos (hover)</span>
          </label>
          {suggested.length > 0 && (
            <button className="ml-auto btn-secondary text-xs py-1"
              onClick={selectContinuous}>
              ⚡ Seleccionar {suggested.length} frames continuos
            </button>
          )}
        </div>
      </div>

      {/* ── Panel derecho ─────────────────────────────────────────────────── */}
      <div className="space-y-3">

        {/* Selección actual */}
        <div className="card">
          <div className="card-header">
            <p className="text-xs font-semibold text-brand-dark">
              Selección actual ({selected.size} frames)
            </p>
          </div>
          <div className="card-body space-y-2">
            {selected.size === 0 ? (
              <p className="text-xs text-brand-mid italic">
                Haz clic en frames para seleccionarlos.<br/>
                Ctrl+Clic para agregar a la selección.
              </p>
            ) : (
              <>
                <div className="text-xs text-brand-mid space-y-0.5 max-h-24 overflow-y-auto">
                  {[...selected].map(id => {
                    const f = storyFrames.find(f => f.uniqueName === id);
                    return f ? (
                      <div key={id} className="flex justify-between">
                        <span className="font-mono">{f.label}</span>
                        <span className="text-gray-400">{f.sectionName.split('_(')[0].replace('01_V_','')}</span>
                      </div>
                    ) : null;
                  })}
                </div>
                {hasOverlap && (
                  <p className="text-xs text-amber-600 bg-amber-50 rounded px-2 py-1">
                    ⚠ Algunos frames ya pertenecen a un grupo existente
                  </p>
                )}
                <input type="text" className="input text-xs"
                  placeholder="Nombre de la viga (ej: V-A)"
                  value={groupName}
                  onChange={e => setGroupName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && createGroup()}
                />
                <button className="btn-primary w-full text-xs py-1.5" onClick={createGroup}>
                  + Agrupar como viga
                </button>
                <button className="btn-ghost w-full text-xs py-1" onClick={() => setSelected(new Set())}>
                  Limpiar selección
                </button>
              </>
            )}
          </div>
        </div>

        {/* Grupos creados */}
        <div className="card">
          <div className="card-header">
            <p className="text-xs font-semibold text-brand-dark">
              Grupos personalizados ({customGroups.filter(g => g.story === story).length})
            </p>
          </div>
          <div className="card-body space-y-1.5 max-h-72 overflow-y-auto">
            {customGroups.filter(g => g.story === story).length === 0 ? (
              <p className="text-xs text-brand-mid italic">
                Aún no hay grupos en este piso
              </p>
            ) : (
              customGroups.filter(g => g.story === story).map((g, gi) => (
                <div key={g.id}
                  className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-brand-light cursor-pointer"
                  onClick={() => selectGroup(g.id)}
                >
                  <div className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ background: GROUP_COLORS[gi % GROUP_COLORS.length] }} />
                  {editingId === g.id ? (
                    <input className="input text-xs flex-1 h-6 py-0"
                      defaultValue={g.name}
                      onBlur={e => { onUpdateGroup(g.id, { name: e.target.value }); setEditingId(null); }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      autoFocus
                      onClick={e => e.stopPropagation()}
                    />
                  ) : (
                    <span className="text-xs font-medium flex-1"
                      onDoubleClick={e => { e.stopPropagation(); setEditingId(g.id); }}>
                      {g.name}
                    </span>
                  )}
                  <span className="text-xs text-brand-mid">{g.frameIds.length}fr</span>
                  <button className="text-brand-error text-xs hover:bg-red-50 rounded px-1"
                    onClick={e => { e.stopPropagation(); onRemoveGroup(g.id); }}
                    title="Eliminar grupo">×</button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Leyenda */}
        <div className="card p-3 text-xs space-y-1">
          <p className="font-semibold text-brand-dark mb-1">Leyenda</p>
          {[
            { color: '#CBD5E1', label: 'Frame sin grupo' },
            { color: '#F59E0B', label: 'Continuos sugeridos (hover)' },
            { color: '#DC2626', label: 'Seleccionados' },
            { color: '#1D4ED8', label: 'Grupo personalizado' },
          ].map(({ color, label }) => (
            <div key={label} className="flex items-center gap-2">
              <div className="w-5 h-0.5 rounded" style={{ background: color }} />
              <span className="text-brand-mid">{label}</span>
            </div>
          ))}
          <p className="text-brand-mid mt-1 text-xs italic">
            Doble clic en nombre → renombrar grupo
          </p>
        </div>
      </div>
    </div>
  );
}
