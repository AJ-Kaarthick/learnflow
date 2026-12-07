import { useCallback, useEffect, useRef, useState } from "react";

const CATEGORY_ACCENT_BARS = [
  "var(--color-accent-500)",
  "var(--color-emerald-600)",
  "var(--color-amber-600)",
  "var(--color-sky-600)",
  "var(--color-purple-600)",
  "var(--color-rose-600)",
];

const COLLAPSE_DURATION_MS = 220;

function getCategoryAccentBar(category) {
  if (!category) return CATEGORY_ACCENT_BARS[0];
  let hash = 0;
  for (let i = 0; i < category.length; i += 1) {
    hash = category.charCodeAt(i) + ((hash << 5) - hash);
  }
  return CATEGORY_ACCENT_BARS[Math.abs(hash) % CATEGORY_ACCENT_BARS.length];
}

function shouldSkipAnimation() {
  if (
    typeof document !== "undefined" &&
    document.documentElement?.getAttribute("data-motion") === "disabled"
  ) {
    return true;
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return false;
}

/**
 * ExpandableMapCanvas — NotebookLM-style left-to-right expandable concept map viewport.
 * Supports wheel zoom, canvas drag-to-pan, auto-fit, cubic Bézier connectors,
 * theme-native HTML/SVG node cards, smooth collapse-into-parent transitions,
 * and on-demand progressive branch disclosure.
 */
function ExpandableMapCanvas({
  visibleNodes = [],
  visibleLinks = [],
  bounds = { width: 800, height: 600, minX: 48, minY: 48, maxX: 400, maxY: 300 },
  selectedNodeId = null,
  activePathIds = new Set(),
  fitTrigger = 0,
  onSelectNode,
  onToggleExpand,
}) {
  const containerRef = useRef(null);
  const [transform, setTransform] = useState({ x: 24, y: 24, zoom: 1 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });

  const prevSnapshotRef = useRef({ nodes: [], links: [] });
  const parentLookupRef = useRef(new Map());
  const exitTimerRef = useRef(null);
  const raf1Ref = useRef(null);
  const raf2Ref = useRef(null);
  const [exiting, setExiting] = useState({ nodes: [], links: [], active: false });

  const clearExitTimers = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (raf1Ref.current !== null) {
      window.cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = null;
    }
    if (raf2Ref.current !== null) {
      window.cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearExitTimers();
    };
  }, [clearExitTimers]);

  // Detect collapsed nodes/links and animate them toward their nearest visible ancestor
  useEffect(() => {
    const prevNodes = prevSnapshotRef.current.nodes;
    const prevLinks = prevSnapshotRef.current.links;

    for (const link of prevLinks) {
      parentLookupRef.current.set(link.targetId, link.sourceId);
    }
    for (const link of visibleLinks) {
      parentLookupRef.current.set(link.targetId, link.sourceId);
    }

    prevSnapshotRef.current = { nodes: visibleNodes, links: visibleLinks };

    const currNodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
    const currLinkSet = new Set(visibleLinks.map((l) => l.id));

    const removedNodes = prevNodes.filter((n) => !currNodeMap.has(n.id));
    const removedLinks = prevLinks.filter((l) => !currLinkSet.has(l.id));

    if (removedNodes.length === 0 && removedLinks.length === 0) {
      setExiting((prev) => {
        if (prev.nodes.length === 0 && prev.links.length === 0) return prev;
        const remainingNodes = prev.nodes.filter((n) => !currNodeMap.has(n.id));
        const remainingLinks = prev.links.filter((l) => !currLinkSet.has(l.id));
        if (remainingNodes.length === 0 && remainingLinks.length === 0) {
          clearExitTimers();
          return { nodes: [], links: [], active: false };
        }
        return { ...prev, nodes: remainingNodes, links: remainingLinks };
      });
      return;
    }

    clearExitTimers();

    if (shouldSkipAnimation() || removedNodes.length === 0 || !currNodeMap.has("__root__")) {
      setExiting({ nodes: [], links: [], active: false });
      return;
    }

    function findVisibleAncestor(nodeId) {
      let cursor = parentLookupRef.current.get(nodeId);
      const seen = new Set([nodeId]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        if (currNodeMap.has(cursor)) {
          return currNodeMap.get(cursor);
        }
        cursor = parentLookupRef.current.get(cursor);
      }
      return null;
    }

    const exitingNodes = [];
    for (const exNode of removedNodes) {
      const anchor = findVisibleAncestor(exNode.id);
      if (!anchor) continue;
      exitingNodes.push({
        ...exNode,
        anchorX: anchor.x,
        anchorY: anchor.y,
      });
    }

    const exitingLinks = [];
    for (const exLink of removedLinks) {
      const anchor = currNodeMap.get(exLink.sourceId) || findVisibleAncestor(exLink.targetId);
      if (!anchor) continue;
      exitingLinks.push({
        ...exLink,
        anchorX: anchor.x,
        anchorY: anchor.y,
      });
    }

    if (exitingNodes.length === 0 && exitingLinks.length === 0) {
      setExiting({ nodes: [], links: [], active: false });
      return;
    }

    setExiting({ nodes: exitingNodes, links: exitingLinks, active: false });

    raf1Ref.current = window.requestAnimationFrame(() => {
      raf2Ref.current = window.requestAnimationFrame(() => {
        setExiting((prev) => ({ ...prev, active: true }));
      });
    });

    exitTimerRef.current = window.setTimeout(() => {
      setExiting({ nodes: [], links: [], active: false });
      exitTimerRef.current = null;
    }, COLLAPSE_DURATION_MS + 20);
  }, [visibleNodes, visibleLinks, clearExitTimers]);

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    const cw = el?.clientWidth || 760;
    const ch = el?.clientHeight || 540;
    const spanW = Math.max(bounds?.width || 800, 260);
    const spanH = Math.max(bounds?.height || 600, 180);
    const minX = Number.isFinite(bounds?.minX) ? bounds.minX : 48;
    const minY = Number.isFinite(bounds?.minY) ? bounds.minY : 48;

    const scale = Math.min(1.05, Math.max(0.45, Math.min(cw / spanW, ch / spanH) * 0.92));
    const offsetX = Math.round((cw - spanW * scale) / 2 - (minX - 48) * scale);
    const offsetY = Math.round((ch - spanH * scale) / 2 - (minY - 48) * scale);

    setTransform({
      x: offsetX,
      y: offsetY,
      zoom: Number(scale.toFixed(3)),
    });
  }, [bounds?.width, bounds?.height, bounds?.minX, bounds?.minY]);

  useEffect(() => {
    fitToView();
    // Only auto-recenter when caller explicitly bumps fitTrigger (new graph, Expand All, Collapse)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitTrigger]);

  function handleMouseDown(event) {
    if (event.button !== 0) return;
    if (event.target.closest("[data-map-node='true']")) return;
    setIsDragging(true);
    dragStartRef.current = {
      x: event.clientX - transform.x,
      y: event.clientY - transform.y,
    };
  }

  function handleMouseMove(event) {
    if (!isDragging) return;
    setTransform((prev) => ({
      ...prev,
      x: event.clientX - dragStartRef.current.x,
      y: event.clientY - dragStartRef.current.y,
    }));
  }

  function handleMouseUp() {
    setIsDragging(false);
  }

  function handleWheel(event) {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    setTransform((prev) => {
      const nextZoom = Math.min(1.85, Math.max(0.45, Number((prev.zoom + delta).toFixed(3))));
      if (nextZoom === prev.zoom) return prev;

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { ...prev, zoom: nextZoom };

      const cursorX = event.clientX - rect.left;
      const cursorY = event.clientY - rect.top;
      const ratio = nextZoom / prev.zoom;

      return {
        x: cursorX - (cursorX - prev.x) * ratio,
        y: cursorY - (cursorY - prev.y) * ratio,
        zoom: nextZoom,
      };
    });
  }

  function handleZoomIn() {
    setTransform((prev) => ({
      ...prev,
      zoom: Math.min(1.85, Number((prev.zoom + 0.15).toFixed(3))),
    }));
  }

  function handleZoomOut() {
    setTransform((prev) => ({
      ...prev,
      zoom: Math.max(0.45, Number((prev.zoom - 0.15).toFixed(3))),
    }));
  }

  function handleNodeClick(event, node) {
    event.stopPropagation();
    const isAlreadySelected = selectedNodeId === node.id;
    onSelectNode?.(node);

    if (node.hasChildren) {
      // Drill down immediately on collapsed branch, or collapse if already selected & expanded
      if (!node.isExpanded || isAlreadySelected) {
        onToggleExpand?.(node.id);
      }
    }
  }

  function handleToggleBadgeClick(event, node) {
    event.stopPropagation();
    onSelectNode?.(node);
    onToggleExpand?.(node.id);
  }

  const visibleNodeIdSet = new Set(visibleNodes.map((n) => n.id));
  const visibleLinkIdSet = new Set(visibleLinks.map((l) => l.id));
  const exitingLinksToRender = exiting.links.filter((l) => !visibleLinkIdSet.has(l.id));
  const exitingNodesToRender = exiting.nodes.filter((n) => !visibleNodeIdSet.has(n.id));

  const canvasSvgWidth = Math.max((bounds?.maxX || 800) + 48, 1200);
  const canvasSvgHeight = Math.max((bounds?.maxY || 600) + 48, 900);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Interactive concept map canvas"
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onWheel={handleWheel}
      className={`relative flex-1 h-full w-full min-h-[540px] select-none overflow-hidden rounded-2xl border border-slate-200/80 bg-canvas/70 ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {/* Infinite pan-and-zoom SVG canvas */}
      <svg
        width="100%"
        height="100%"
        className="block h-full w-full"
        onClick={(event) => {
          if (event.target.id === "concept-map-backdrop") {
            onSelectNode?.(null);
          }
        }}
      >
        <defs>
          <pattern
            id="concept-map-dot-grid"
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
            className="text-slate-400/25"
          >
            <circle cx="2" cy="2" r="1.1" fill="currentColor" />
          </pattern>
        </defs>

        <rect
          id="concept-map-backdrop"
          x="-5000"
          y="-5000"
          width="10000"
          height="10000"
          fill="url(#concept-map-dot-grid)"
        />

        <g transform={`translate(${transform.x}, ${transform.y}) scale(${transform.zoom})`}>
          {/* Smooth cubic Bézier connectors */}
          <g className="concept-links-layer">
            {exitingLinksToRender.map((link) => {
              const mx = (link.x1 + link.x2) / 2;
              const pathD = `M ${link.x1} ${link.y1} C ${mx} ${link.y1}, ${mx} ${link.y2}, ${link.x2} ${link.y2}`;
              return (
                <path
                  key={`exit-${link.id}`}
                  d={pathD}
                  fill="none"
                  stroke="var(--color-slate-300)"
                  strokeWidth={1.6}
                  style={{
                    opacity: exiting.active ? 0 : 0.72,
                    transition: `opacity ${COLLAPSE_DURATION_MS - 30}ms ease-out`,
                    pointerEvents: "none",
                  }}
                />
              );
            })}

            {visibleLinks.map((link) => {
              const mx = (link.x1 + link.x2) / 2;
              const pathD = `M ${link.x1} ${link.y1} C ${mx} ${link.y1}, ${mx} ${link.y2}, ${link.x2} ${link.y2}`;
              const isHighlighted =
                selectedNodeId === link.targetId ||
                selectedNodeId === link.sourceId ||
                (activePathIds?.has(link.sourceId) && activePathIds?.has(link.targetId));

              return (
                <path
                  key={link.id}
                  d={pathD}
                  fill="none"
                  stroke={isHighlighted ? "var(--color-accent-500)" : "var(--color-slate-300)"}
                  strokeWidth={isHighlighted ? 2.4 : 1.6}
                  strokeOpacity={isHighlighted ? 0.95 : 0.78}
                  className="transition-colors duration-150"
                />
              );
            })}
          </g>

          {/* Interactive theme-native node pills */}
          <g className="concept-nodes-layer">
            {/* Collapsing nodes smoothly glide back into their parent anchor */}
            {exitingNodesToRender.map((exNode) => {
              const dx = exiting.active ? exNode.anchorX - exNode.x : 0;
              const dy = exiting.active ? exNode.anchorY - exNode.y : 0;
              const isCategory = exNode.kind === "category";
              const categoryBar = isCategory ? getCategoryAccentBar(exNode.category) : null;

              return (
                <g
                  key={`exit-${exNode.id}`}
                  style={{
                    transform: `translate(${dx}px, ${dy}px)`,
                    opacity: exiting.active ? 0 : 1,
                    transition: `transform ${COLLAPSE_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${COLLAPSE_DURATION_MS - 30}ms ease-out`,
                    pointerEvents: "none",
                  }}
                >
                  <foreignObject
                    x={exNode.x - 4}
                    y={exNode.y - 4}
                    width={exNode.width + 8}
                    height={exNode.height + 8}
                    style={{ overflow: "visible" }}
                  >
                    <div className="h-full w-full p-1">
                      <div
                        className="flex h-full w-full items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-surface px-3 text-left text-slate-900 shadow-xs transition-transform duration-200"
                        style={{
                          transform: exiting.active ? "scale(0.84)" : "scale(1)",
                        }}
                      >
                        {isCategory && (
                          <span
                            aria-hidden="true"
                            className="h-6 w-1 shrink-0 rounded-full"
                            style={{ backgroundColor: categoryBar }}
                          />
                        )}
                        <span
                          className={`line-clamp-2 text-xs leading-snug ${
                            isCategory ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {exNode.label}
                        </span>
                      </div>
                    </div>
                  </foreignObject>
                </g>
              );
            })}

            {visibleNodes.map((node) => {
              const isSelected = selectedNodeId === node.id;
              const isOnActivePath = activePathIds?.has(node.id);
              const isRoot = node.kind === "root";
              const isCategory = node.kind === "category";
              const isMultiDoc = Array.isArray(node.documentIds) && node.documentIds.length > 1;
              const categoryBar = isCategory ? getCategoryAccentBar(node.category) : null;

              let cardClasses =
                "border-slate-200/90 bg-surface text-slate-900 hover:border-accent-300 hover:bg-surface-elevated shadow-xs";

              if (isRoot) {
                cardClasses = isSelected
                  ? "border-accent-600 bg-accent-100 text-accent-900 ring-2 ring-accent-500/35 shadow-sm"
                  : "border-accent-400/70 bg-accent-50 text-accent-900 hover:border-accent-500 shadow-xs";
              } else if (isSelected) {
                cardClasses =
                  "border-accent-500 bg-surface-elevated text-slate-900 ring-2 ring-accent-500/35 shadow-sm";
              } else if (isOnActivePath) {
                cardClasses =
                  "border-accent-300 bg-surface-elevated text-slate-900 shadow-xs";
              }

              return (
                <foreignObject
                  key={node.id}
                  x={node.x - 4}
                  y={node.y - 4}
                  width={node.width + 8}
                  height={node.height + 8}
                  style={{ overflow: "visible" }}
                >
                  <div className="h-full w-full p-1">
                    <div
                      data-map-node="true"
                      role="button"
                      tabIndex={0}
                      aria-label={`${node.label}${node.hasChildren ? (node.isExpanded ? ", expanded" : `, collapsed, ${node.childCount} sub-items`) : ""}`}
                      aria-pressed={isSelected}
                      aria-expanded={node.hasChildren ? node.isExpanded : undefined}
                      onClick={(event) => handleNodeClick(event, node)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          handleNodeClick(event, node);
                        }
                      }}
                      className={`group relative flex h-full w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${cardClasses}`}
                    >
                      {/* Category left color accent stripe */}
                      {isCategory && (
                        <span
                          aria-hidden="true"
                          className="h-6 w-1 shrink-0 rounded-full"
                          style={{ backgroundColor: categoryBar }}
                        />
                      )}

                      {/* Root spark dot */}
                      {isRoot && (
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent-600 ring-4 ring-accent-200/70"
                        />
                      )}

                      {/* Label & multi-doc dot */}
                      <div className="min-w-0 flex-1 flex items-center gap-1.5">
                        <span
                          className={`line-clamp-2 text-xs leading-snug ${
                            isRoot || isCategory ? "font-semibold" : "font-medium"
                          }`}
                          title={node.label}
                        >
                          {node.label}
                        </span>
                        {!isRoot && !isCategory && isMultiDoc && (
                          <span
                            title="Spans multiple documents"
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-500"
                          />
                        )}
                      </div>

                      {/* Expand / collapse pill */}
                      {node.hasChildren && (
                        <button
                          type="button"
                          onClick={(event) => handleToggleBadgeClick(event, node)}
                          aria-label={
                            node.isExpanded
                              ? `Collapse ${node.label}`
                              : `Expand ${node.label} (${node.childCount})`
                          }
                          className={`inline-flex shrink-0 items-center justify-center rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                            node.isExpanded
                              ? "border-slate-300/80 bg-surface-subtle text-slate-600 hover:bg-slate-200/70"
                              : "border-accent-300 bg-accent-50 text-accent-700 hover:bg-accent-100"
                          }`}
                        >
                          {node.isExpanded ? "−" : `+ ${node.childCount}`}
                        </button>
                      )}
                    </div>
                  </div>
                </foreignObject>
              );
            })}
          </g>

          {/* Invisible sizing box inside transformed layer for reference clarity */}
          <rect
            x="0"
            y="0"
            width={canvasSvgWidth}
            height={canvasSvgHeight}
            fill="none"
            pointerEvents="none"
          />
        </g>
      </svg>

      {/* Top-right floating zoom controls */}
      <div className="absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-slate-200/80 bg-surface/95 p-1 shadow-sm backdrop-blur-xs">
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom In"
          aria-label="Zoom In"
          className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M10 5a1 1 0 011 1v3h3a1 1 0 110 2h-3v3a1 1 0 11-2 0v-3H6a1 1 0 110-2h3V6a1 1 0 011-1z"
              clipRule="evenodd"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom Out"
          aria-label="Zoom Out"
          className="rounded-lg p-1.5 text-slate-600 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M5 10a1 1 0 011-1h8a1 1 0 110 2H6a1 1 0 01-1-1z"
              clipRule="evenodd"
            />
          </svg>
        </button>
        <button
          type="button"
          onClick={fitToView}
          title="Fit to Screen"
          aria-label="Fit to Screen"
          className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          Fit
        </button>
      </div>

      {/* Bottom Legend Bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-xl border border-slate-200/80 bg-surface/90 px-3 py-1.5 text-[11px] text-slate-500 shadow-xs backdrop-blur-xs sm:flex">
        <span>Click any branch to expand · Click a node to inspect · Drag to pan · Scroll to zoom</span>
      </div>
    </div>
  );
}

export default ExpandableMapCanvas;
