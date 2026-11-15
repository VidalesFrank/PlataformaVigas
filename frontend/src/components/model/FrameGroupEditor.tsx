/**
 * Editor de agrupación manual de frames en vigas
 *
 *  · Vista en planta a escala proporcional al edificio real
 *  · Secciones extruidas (rectángulos con el ancho real de la sección)
 *  · Zoom (rueda), pan (Alt+arrastre)
 *  · Clic = seleccionar | Ctrl+Clic = toggle | Hover = sugerencia de continuos
 *  · Crear grupo desde selección
 *  · Editar grupo existente: entrar en modo edición → clic añade/quita frames
 *  · Panel SVG sticky (no se pierde al scrollear)
 */

import { useState, useRef, useEffect } from 'react';
import type { FrameElementData, CustomBeamGroup } from '../../types/index.js';

// ─── Tipos ───────────────────────────────────────────────────────────────────
interface Props {
  frames:         FrameElementData[];
  story:          string;
  customGroups:   CustomBeamGroup[];
  sections:       { name: string; depth: number; width: number }[];
  onAddGroup:     (g: CustomBeamGroup) => void;
  onRemoveGroup:  (id: string) => void;
  onUpdateGroup:  (id: string, ch: Partial<CustomBeamGroup>) => void;
}

interface ViewBox { x: number; y: number; w: number; h: number }

const NEAR = (a: {x:number;y:number}, b: {x:number;y:number}, tol=0.05) =>
  Math.abs(a.x-b.x) < tol && Math.abs(a.y-b.y) < tol;

// ─── Ángulo entre dos vectores ───────────────────────────────────────────────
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

// ─── Frames continuos (BFS: comparten joint + ángulo < 45°) ──────────────────
function findContinuousFrames(seed: FrameElementData, allFrames: FrameElementData[]): number[] {
  const MAX_ANGLE = 45;
  const result = new Set<number>([seed.uniqueName]);
  const queue  = [seed];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const f of allFrames) {
      if (result.has(f.uniqueName)) continue;
      const sharesJoint = NEAR(current.endCoord,   f.startCoord) ||
                          NEAR(current.endCoord,   f.endCoord)   ||
                          NEAR(current.startCoord, f.startCoord) ||
                          NEAR(current.startCoord, f.endCoord);
      if (!sharesJoint) continue;
      if (angleBetween(current, f) <= MAX_ANGLE) {
        result.add(f.uniqueName);
        queue.push(f);
      }
    }
  }
  return [...result];
}

// ─── Colores por grupo ────────────────────────────────────────────────────────
const GROUP_COLORS = [
  '#2563EB','#059669','#9333EA','#EA580C','#0891B2',
  '#DC2626','#065F46','#7C3AED','#D97706','#0E7490',
];

// ─── Ancho visual mínimo (frames muy pequeños aún deben verse) ──────────────
const MIN_WIDTH_PX = 3;   // en pixels del viewBox

// ══════════════════════════════════════════════════════════════════════════════
export function FrameGroupEditor({
  frames, story, customGroups, sections,
  onAddGroup, onRemoveGroup, onUpdateGroup,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [vb, setVb]                 = useState<ViewBox | null>(null);
  const [selected, setSelected]     = useState<Set<number>>(new Set());
  const [hovered, setHovered]       = useState<number | null>(null);
  const [groupName, setGroupName]   = useState('');
  const [editingId, setEditingId]   = useState<string | null>(null);    // renombrando
  const [editingGroup, setEditingGroup] = useState<string | null>(null);// editando composición
  const [showColumns, setShowColumns]   = useState(false);
  const [showSuggest, setShowSuggest]   = useState(true);
  const [suggested, setSuggested]       = useState<number[]>([]);
  const isPanning = useRef(false);
  const panStart  = useRef({ x: 0, y: 0, vbx: 0, vby: 0 });

  // Mapa sectionName → {width, depth}
  const sectionMap = new Map(sections.map(s => [s.name, { width: s.width, depth: s.depth }]));

  // Frames del piso (filtrando columnas si showColumns=false)
  const storyFrames = frames.filter(f =>
    f.story === story && (showColumns || f.designType === 'Beam')
  );

  // Bounding box
  const allPts = storyFrames.flatMap(f => [f.startCoord, f.endCoord]);
  const minX = allPts.length ? Math.min(...allPts.map(p => p.x)) : 0;
  const maxX = allPts.length ? Math.max(...allPts.map(p => p.x)) : 10;
  const minY = allPts.length ? Math.min(...allPts.map(p => p.y)) : 0;
  const maxY = allPts.length ? Math.max(...allPts.map(p => p.y)) : 10;
  const pad  = Math.max((maxX-minX), (maxY-minY)) * 0.08;

  // ViewBox base auto-fit (en metros reales)
  const fitVb: ViewBox = {
    x: minX - pad, y: minY - pad,
    w: (maxX - minX) + 2*pad,
    h: (maxY - minY) + 2*pad,
  };
  const currentVb = vb ?? fitVb;

  // Escala proporcional — ancho del viewBox fijo (fuentes consistentes),
  // alto en función del aspect ratio real del bbox actual
  const BASE_W = 1200;
  const scale = BASE_W / Math.max(currentVb.w, 0.01);
  const W = BASE_W;
  const H = currentVb.h * scale;
  const toSvgX = (x: number) => (x - currentVb.x) * scale;
  const toSvgY = (y: number) => H - (y - currentVb.y) * scale;

  // ── Mapas de pertenencia ──────────────────────────────────────────────────
  const frameToCustomGroup = new Map<number, string>();
  customGroups.forEach(g => g.frameIds.forEach(id => frameToCustomGroup.set(id, g.id)));

  const groupColorMap = new Map<string, string>();
  customGroups.forEach((g, i) => groupColorMap.set(g.id, GROUP_COLORS[i % GROUP_COLORS.length]));

  // Frames del grupo en edición (si lo hay)
  const editingGroupData = editingGroup ? customGroups.find(g => g.id === editingGroup) : null;
  const editingFrameSet = editingGroupData ? new Set(editingGroupData.frameIds) : new Set<number>();

  // ── Zoom (listener nativo con passive:false para bloquear scroll de la página) ─
  // React envuelve onWheel como passive por defecto, lo que hace que
  // e.preventDefault() no detenga el scroll. La solución es registrar
  // el listener manualmente en el DOM.
  const currentVbRef = useRef(currentVb);
  useEffect(() => { currentVbRef.current = currentVb; }, [currentVb]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const vb = currentVbRef.current;
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const rect = svg.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / rect.width  * vb.w + vb.x;
      const my = (1 - (e.clientY - rect.top) / rect.height) * vb.h + vb.y;
      setVb({
        x: mx - (mx - vb.x) * factor,
        y: my - (my - vb.y) * factor,
        w: vb.w * factor,
        h: vb.h * factor,
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  // ── Pan ───────────────────────────────────────────────────────────────────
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

    // En modo "editar grupo": add/remove del grupo directamente
    if (editingGroup && editingGroupData) {
      const newIds = editingGroupData.frameIds.includes(uniqueName)
        ? editingGroupData.frameIds.filter(id => id !== uniqueName)
        : [...editingGroupData.frameIds, uniqueName];
      onUpdateGroup(editingGroup, { frameIds: newIds });
      return;
    }

    // Modo normal: selección simple o multi (Ctrl)
    const next = new Set(selected);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      next.has(uniqueName) ? next.delete(uniqueName) : next.add(uniqueName);
    } else {
      if (next.size === 1 && next.has(uniqueName)) next.clear();
      else { next.clear(); next.add(uniqueName); }
    }
    setSelected(next);
  };

  const handleFrameHover = (uniqueName: number | null) => {
    setHovered(uniqueName);
    if (uniqueName && showSuggest && !editingGroup) {
      const seed = storyFrames.find(f => f.uniqueName === uniqueName);
      if (seed) setSuggested(findContinuousFrames(seed, storyFrames));
    } else {
      setSuggested([]);
    }
  };

  const selectContinuous = () => {
    if (suggested.length > 0) setSelected(new Set(suggested));
  };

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

  const selectGroup = (groupId: string) => {
    if (editingGroup) return; // en edición, no permitir selección paralela
    const g = customGroups.find(g => g.id === groupId);
    if (g) setSelected(new Set(g.frameIds));
  };

  const startEditing = (groupId: string) => {
    setEditingGroup(groupId);
    setSelected(new Set());
    setSuggested([]);
  };
  const stopEditing = () => {
    setEditingGroup(null);
  };

  const selectedFrames = storyFrames.filter(f => selected.has(f.uniqueName));
  const hasOverlap = selectedFrames.some(f => frameToCustomGroup.has(f.uniqueName));

  // ── Calcular los 4 vértices del rectángulo extruido de un frame ──────────
  function frameRectPoints(f: FrameElementData): string {
    const dx = f.endCoord.x - f.startCoord.x;
    const dy = f.endCoord.y - f.startCoord.y;
    const L = Math.hypot(dx, dy);
    if (L < 0.01) return '';
    const sec = sectionMap.get(f.sectionName);
    // Ancho real en metros; mínimo visual = MIN_WIDTH_PX / scale (convierte a metros)
    let w = sec?.width ?? 0.30;
    const minW = MIN_WIDTH_PX / scale;
    if (w < minW) w = minW;
    const hw = w / 2;
    const px = -dy / L, py = dx / L;
    const p1 = { x: f.startCoord.x + px * hw, y: f.startCoord.y + py * hw };
    const p2 = { x: f.endCoord.x   + px * hw, y: f.endCoord.y   + py * hw };
    const p3 = { x: f.endCoord.x   - px * hw, y: f.endCoord.y   - py * hw };
    const p4 = { x: f.startCoord.x - px * hw, y: f.startCoord.y - py * hw };
    return `${toSvgX(p1.x)},${toSvgY(p1.y)} ${toSvgX(p2.x)},${toSvgY(p2.y)} ${toSvgX(p3.x)},${toSvgY(p3.y)} ${toSvgX(p4.x)},${toSvgY(p4.y)}`;
  }

  // ── Barra de modo edición (encabezado destacado) ─────────────────────────
  const editingBanner = editingGroup && editingGroupData ? (
    <div className="flex items-center gap-3 px-4 py-2.5 bg-gradient-to-r from-amber-400 to-orange-400 text-white rounded-lg shadow-md mb-2">
      <span className="text-lg">✎</span>
      <div className="flex-1">
        <p className="text-sm font-bold">Editando: {editingGroupData.name}</p>
        <p className="text-xs opacity-90">
          Clic en frames para añadir/quitar · {editingGroupData.frameIds.length} frame(s) en el grupo
        </p>
      </div>
      <button onClick={stopEditing}
        className="px-3 py-1.5 bg-white text-orange-600 rounded-md text-xs font-semibold hover:bg-amber-50 shadow-sm">
        ✓ Terminar edición
      </button>
    </div>
  ) : null;

  return (
    <div className="grid grid-cols-4 gap-3">

      {/* ── SVG del plano (3/4 del ancho) ─────────────────────────────────── */}
      <div className="col-span-3">
        {editingBanner}

        <div className="flex items-center gap-2 mb-2 text-xs text-brand-mid">
          <span className="font-semibold text-brand-dark">Selección de Frames — {story}</span>
          <span className="text-gray-300">·</span>
          <span>🖱 Rueda = zoom · Alt+Arrastre = pan · Clic = seleccionar · Ctrl+Clic = añadir</span>
          <button className="ml-auto btn-ghost text-xs px-2 py-1" onClick={() => setVb(null)}>
            ⌖ Ajustar vista
          </button>
        </div>

        <div className="border border-brand-border rounded-xl overflow-hidden bg-gradient-to-br from-slate-50 to-white shadow-sm"
             style={{ cursor: isPanning.current ? 'grabbing' : 'default' }}>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto block"
            style={{ maxHeight: '78vh', touchAction: 'none' }}
            preserveAspectRatio="xMidYMid meet"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onClick={() => { if (!isPanning.current && !editingGroup) setSelected(new Set()); }}
          >
            {/* Fondo cuadriculado sutil */}
            <defs>
              <pattern id="grid" width={50} height={50} patternUnits="userSpaceOnUse">
                <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#f1f5f9" strokeWidth={0.6} />
              </pattern>
            </defs>
            <rect x={0} y={0} width={W} height={H} fill="url(#grid)" />

            {/* Frames como polígonos extruidos */}
            {storyFrames.map(f => {
              const pts = frameRectPoints(f);
              if (!pts) return null;
              const isSelected  = selected.has(f.uniqueName);
              const isSuggested = suggested.includes(f.uniqueName) && !isSelected;
              const groupId     = frameToCustomGroup.get(f.uniqueName);
              const groupColor  = groupId ? groupColorMap.get(groupId) : undefined;
              const isHovered   = hovered === f.uniqueName;
              const inEditing   = editingGroup ? editingFrameSet.has(f.uniqueName) : false;

              // Prioridad de color:
              //   edición en curso: el grupo en edición destaca
              //   seleccionado: rojo
              //   hover: azul
              //   sugerido: ámbar
              //   grupo: color del grupo
              //   default: gris
              let fill = '#E2E8F0';
              let stroke = '#94A3B8';
              let sw = 1.2;
              let opacity = f.designType === 'Column' ? 0.35 : 0.85;

              if (groupColor) {
                fill = groupColor + '33';           // 20% opacity
                stroke = groupColor;
                sw = 1.8;
              }
              if (isSuggested)  { fill = '#FEF3C7'; stroke = '#F59E0B'; sw = 2; }
              if (isSelected)   { fill = '#FEE2E2'; stroke = '#DC2626'; sw = 2.5; }
              if (isHovered)    { sw = Math.max(sw, 2.5); opacity = 1; }
              if (editingGroup && inEditing) {
                fill = '#FEF3C7'; stroke = '#F59E0B'; sw = 2.8;
              }
              if (editingGroup && !inEditing && isHovered) {
                fill = '#DCFCE7'; stroke = '#16A34A'; sw = 2.5;
              }

              const centerX = (f.startCoord.x + f.endCoord.x) / 2;
              const centerY = (f.startCoord.y + f.endCoord.y) / 2;

              return (
                <g key={f.uniqueName}
                   onClick={e => handleFrameClick(f.uniqueName, e)}
                   onMouseEnter={() => handleFrameHover(f.uniqueName)}
                   onMouseLeave={() => handleFrameHover(null)}
                   style={{ cursor: 'pointer' }}>
                  <polygon points={pts}
                    fill={fill} stroke={stroke} strokeWidth={sw}
                    opacity={opacity} strokeLinejoin="round" />
                  {isHovered && (
                    <text x={toSvgX(centerX)} y={toSvgY(centerY) - 12}
                      textAnchor="middle" fontSize={14} fill={stroke}
                      fontFamily="monospace" fontWeight="bold"
                      style={{ pointerEvents: 'none' }}>
                      {f.label} · {f.sectionName.split('_(')[0].replace('01_V_','').replace('01_C_','')}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodos (joints) */}
            {[...new Map(
              storyFrames.flatMap(f => [
                [`${f.startCoord.x},${f.startCoord.y}`, f.startCoord],
                [`${f.endCoord.x},${f.endCoord.y}`,     f.endCoord],
              ])
            ).values()].map((pt, i) => (
              <circle key={i}
                cx={toSvgX(pt.x)} cy={toSvgY(pt.y)} r={3.5}
                fill="white" stroke="#475569" strokeWidth={1.3}
                style={{ pointerEvents: 'none' }}
              />
            ))}
          </svg>
        </div>

        {/* Controles bajo el SVG */}
        <div className="flex items-center gap-3 mt-2 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showColumns}
              onChange={e => setShowColumns(e.target.checked)} className="rounded" />
            <span className="text-brand-mid">Ver columnas</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={showSuggest} disabled={!!editingGroup}
              onChange={e => setShowSuggest(e.target.checked)} className="rounded" />
            <span className={editingGroup ? 'text-gray-400' : 'text-brand-mid'}>
              Sugerir continuos (hover)
            </span>
          </label>
          {suggested.length > 0 && !editingGroup && (
            <button className="ml-auto btn-secondary text-xs py-1 px-3"
              onClick={selectContinuous}>
              ⚡ Seleccionar {suggested.length} frames continuos
            </button>
          )}
        </div>
      </div>

      {/* ── Panel lateral sticky (1/4 del ancho) ──────────────────────────── */}
      <div className="space-y-3 sticky top-4 self-start">

        {/* Selección actual — oculto en modo edición */}
        {!editingGroup && (
          <div className="card">
            <div className="card-header">
              <p className="text-xs font-semibold text-brand-dark">
                Selección actual <span className="text-brand-mid font-normal">({selected.size} frames)</span>
              </p>
            </div>
            <div className="card-body space-y-2">
              {selected.size === 0 ? (
                <p className="text-xs text-brand-mid italic">
                  Haz clic en frames para seleccionarlos.<br/>
                  <span className="text-[11px]">Ctrl+Clic para agregar a la selección.</span>
                </p>
              ) : (
                <>
                  <div className="text-xs text-brand-mid space-y-0.5 max-h-28 overflow-y-auto border border-gray-100 rounded p-1.5 bg-gray-50">
                    {[...selected].map(id => {
                      const f = storyFrames.find(f => f.uniqueName === id);
                      return f ? (
                        <div key={id} className="flex justify-between">
                          <span className="font-mono">{f.label}</span>
                          <span className="text-gray-400">{f.sectionName.split('_(')[0].replace('01_V_','').replace('01_C_','')}</span>
                        </div>
                      ) : null;
                    })}
                  </div>
                  {hasOverlap && (
                    <p className="text-xs text-amber-700 bg-amber-50 rounded-md px-2 py-1 border border-amber-200">
                      ⚠ Algunos frames ya pertenecen a otro grupo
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
        )}

        {/* Grupos personalizados */}
        <div className="card">
          <div className="card-header">
            <p className="text-xs font-semibold text-brand-dark">
              Grupos personalizados <span className="text-brand-mid font-normal">({customGroups.filter(g => g.story === story).length})</span>
            </p>
          </div>
          <div className="card-body space-y-1 max-h-[55vh] overflow-y-auto">
            {customGroups.filter(g => g.story === story).length === 0 ? (
              <p className="text-xs text-brand-mid italic">Aún no hay grupos en este piso</p>
            ) : (
              customGroups.filter(g => g.story === story).map((g, gi) => {
                const color = GROUP_COLORS[gi % GROUP_COLORS.length];
                const isEditing = editingGroup === g.id;
                return (
                  <div key={g.id}
                    className={`rounded-lg transition-all ${isEditing
                      ? 'bg-amber-50 ring-2 ring-amber-300'
                      : 'hover:bg-brand-light'}`}>
                    <div className="flex items-center gap-2 p-1.5">
                      <div className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ background: color }} />
                      {editingId === g.id ? (
                        <input className="input text-xs flex-1 h-7 py-0"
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
                        <span className="text-xs font-medium flex-1 cursor-pointer"
                          onClick={() => !editingGroup && selectGroup(g.id)}
                          onDoubleClick={e => { e.stopPropagation(); setEditingId(g.id); }}
                          title="Clic = seleccionar sus frames · Doble clic = renombrar">
                          {g.name}
                        </span>
                      )}
                      <span className="text-[10px] text-brand-mid font-mono">{g.frameIds.length}fr</span>
                    </div>
                    <div className="flex gap-1 px-1.5 pb-1.5">
                      {isEditing ? (
                        <button
                          className="flex-1 text-xs py-1 rounded-md bg-amber-500 hover:bg-amber-600 text-white font-semibold"
                          onClick={stopEditing}>
                          ✓ Terminar
                        </button>
                      ) : (
                        <button
                          className="flex-1 text-xs py-1 rounded-md border border-brand-border hover:bg-amber-50 hover:border-amber-300 text-brand-dark"
                          disabled={!!editingGroup}
                          onClick={() => startEditing(g.id)}
                          title="Editar composición (añadir/quitar frames)">
                          ✎ Editar
                        </button>
                      )}
                      <button
                        className="text-xs py-1 px-2 rounded-md text-red-500 hover:bg-red-50 border border-transparent hover:border-red-200"
                        disabled={isEditing}
                        onClick={e => { e.stopPropagation(); onRemoveGroup(g.id); }}
                        title="Eliminar grupo">
                        ×
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Leyenda */}
        <div className="card p-3 text-xs space-y-1">
          <p className="font-semibold text-brand-dark mb-1.5">Leyenda</p>
          {[
            { color: '#E2E8F0', stroke: '#94A3B8', label: 'Sin grupo' },
            { color: '#FEF3C7', stroke: '#F59E0B', label: 'Continuos sugeridos' },
            { color: '#FEE2E2', stroke: '#DC2626', label: 'Seleccionados' },
            { color: GROUP_COLORS[0] + '33', stroke: GROUP_COLORS[0], label: 'Grupo personalizado' },
            { color: '#DCFCE7', stroke: '#16A34A', label: 'Hover en edición = añadir' },
          ].map(({ color, stroke, label }) => (
            <div key={label} className="flex items-center gap-2">
              <div className="w-6 h-3 rounded-sm border" style={{ background: color, borderColor: stroke }} />
              <span className="text-brand-mid">{label}</span>
            </div>
          ))}
          <p className="text-brand-mid mt-1.5 text-[11px] italic border-t border-gray-100 pt-1.5">
            Doble clic en nombre → renombrar grupo
          </p>
        </div>
      </div>
    </div>
  );
}
