import { useCallback, useEffect, useRef, useState } from "react";

const CATEGORY_ACCENT_BARS = [
  "var(--color-accent-500)",
  "var(--color-emerald-600)",
  "var(--color-amber-600)",
  "var(--color-sky-600)",
  "var(--color-purple-600)",
  "var(--color-rose-600)",
];

const ANIMATION_DURATION_MS = 450;

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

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
 * theme-native HTML/SVG node cards, 450ms rAF emerge/retract branch animations,
 * per-branch hide/restore controls, and on-demand progressive branch disclosure.
 */
function ExpandableMapCanvas({
  visibleNodes = [],
  visibleLinks = [],
  bounds = { width: 800, height: 600, minX: 48, minY: 48, maxX: 400, maxY: 300 },
  selectedNodeId = null,
  activePathIds = new Set(),
  fitTrigger = 0,
  hiddenCount = 0,
  onSelectNode,
  onToggleExpand,
  onHideBranch,
  onRestoreChildren,
  onRestoreAll,
}) {
  const containerRef = useRef(null);
  const [transform, setTransform] = useState({ x: 24, y: 24, zoom: 1 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });

  const parentLookupRef = useRef(new Map());
  const renderedMapRef = useRef(new Map());
  const prevLinksRef = useRef([]);
  const prevRootSignatureRef = useRef(null);
  const rafRef = useRef(null);

  const [renderNodes, setRenderNodes] = useState(() =>
    visibleNodes.map((n) => ({
      ...n,
      curX: n.x,
      curY: n.y,
      curScale: 1,
      curOpacity: 1,
      isExiting: false,
    }))
  );
  const [renderLinks, setRenderLinks] = useState(() =>
    visibleLinks.map((l) => ({ ...l, opacity: 1, isExiting: false }))
  );

  const cancelActiveAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelActiveAnimation();
    };
  }, [cancelActiveAnimation]);

  // Smooth 450ms cubic ease-out requestAnimationFrame interpolation for expand/emerge
  // and collapse/hide retract transitions (works reliably across Firefox & Chromium).
  useEffect(() => {
    cancelActiveAnimation();

    for (const link of visibleLinks) {
      parentLookupRef.current.set(link.targetId, link.sourceId);
    }

    const currRoot = visibleNodes.find((n) => n.id === "__root__") || null;
    const currRootSignature = currRoot
      ? `${currRoot.label}::${currRoot.summary || ""}::${(currRoot.documentIds || []).join(",")}`
      : null;
    const isGraphSwap =
      prevRootSignatureRef.current !== null &&
      currRootSignature !== prevRootSignatureRef.current;
    prevRootSignatureRef.current = currRootSignature;

    const prevMap = renderedMapRef.current;
    const targetNodeMap = new Map(visibleNodes.map((n) => [n.id, n]));
    const visibleLinkIds = new Set(visibleLinks.map((l) => l.id));

    const snapImmediately =
      shouldSkipAnimation() ||
      prevMap.size === 0 ||
      isGraphSwap ||
      visibleNodes.length === 0;

    if (snapImmediately) {
      const snappedNodes = visibleNodes.map((n) => ({
        ...n,
        curX: n.x,
        curY: n.y,
        curScale: 1,
        curOpacity: 1,
        isExiting: false,
      }));
      renderedMapRef.current = new Map(snappedNodes.map((n) => [n.id, n]));
      prevLinksRef.current = visibleLinks;
      setRenderNodes(snappedNodes);
      setRenderLinks(visibleLinks.map((l) => ({ ...l, opacity: 1, isExiting: false })));
      return;
    }

    function findParentCurrentPosition(nodeId) {
      let cursor = parentLookupRef.current.get(nodeId);
      const seen = new Set([nodeId]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        if (prevMap.has(cursor)) {
          const p = prevMap.get(cursor);
          return { x: p.curX, y: p.curY };
        }
        if (targetNodeMap.has(cursor)) {
          const t = targetNodeMap.get(cursor);
          return { x: t.x, y: t.y };
        }
        cursor = parentLookupRef.current.get(cursor);
      }
      return null;
    }

    function findNearestVisibleTargetAncestor(nodeId) {
      let cursor = parentLookupRef.current.get(nodeId);
      const seen = new Set([nodeId]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        if (targetNodeMap.has(cursor)) {
          return targetNodeMap.get(cursor);
        }
        cursor = parentLookupRef.current.get(cursor);
      }
      return targetNodeMap.get("__root__") || null;
    }

    const specs = [];
    const specsById = new Map();
    let hasMovement = false;

    for (const node of visibleNodes) {
      const prev = prevMap.get(node.id);
      if (prev) {
        const moved =
          Math.abs(prev.curX - node.x) > 0.25 ||
          Math.abs(prev.curY - node.y) > 0.25 ||
          Math.abs(prev.curScale - 1) > 0.005 ||
          Math.abs(prev.curOpacity - 1) > 0.005;
        if (moved) hasMovement = true;
        const spec = {
          node,
          startX: prev.curX,
          startY: prev.curY,
          startScale: prev.curScale,
          startOpacity: prev.curOpacity,
          targetX: node.x,
          targetY: node.y,
          targetScale: 1,
          targetOpacity: 1,
          isExiting: false,
        };
        specs.push(spec);
        specsById.set(node.id, spec);
      } else {
        hasMovement = true;
        const anchor = findParentCurrentPosition(node.id);
        const spec = {
          node,
          startX: anchor ? anchor.x : node.x,
          startY: anchor ? anchor.y : node.y,
          startScale: 0.72,
          startOpacity: 0,
          targetX: node.x,
          targetY: node.y,
          targetScale: 1,
          targetOpacity: 1,
          isExiting: false,
        };
        specs.push(spec);
        specsById.set(node.id, spec);
      }
    }

    for (const [prevId, prevNode] of prevMap.entries()) {
      if (targetNodeMap.has(prevId) || prevNode.curOpacity <= 0.01) continue;
      const anchor = findNearestVisibleTargetAncestor(prevId);
      if (!anchor) continue;
      hasMovement = true;
      const spec = {
        node: prevNode,
        startX: prevNode.curX,
        startY: prevNode.curY,
        startScale: prevNode.curScale,
        startOpacity: prevNode.curOpacity,
        targetX: anchor.x,
        targetY: anchor.y,
        targetScale: 0.72,
        targetOpacity: 0,
        isExiting: true,
      };
      specs.push(spec);
      specsById.set(prevId, spec);
    }

    const linkSpecs = [];
    for (const link of visibleLinks) {
      linkSpecs.push({ ...link, isExiting: false });
    }
    for (const prevLink of prevLinksRef.current) {
      if (visibleLinkIds.has(prevLink.id)) continue;
      if (specsById.has(prevLink.sourceId) && specsById.has(prevLink.targetId)) {
        linkSpecs.push({ ...prevLink, isExiting: true });
      }
    }
    prevLinksRef.current = visibleLinks;

    if (!hasMovement) {
      const steadyNodes = specs
        .filter((s) => !s.isExiting)
        .map((s) => ({
          ...s.node,
          curX: s.targetX,
          curY: s.targetY,
          curScale: 1,
          curOpacity: 1,
          isExiting: false,
        }));
      renderedMapRef.current = new Map(steadyNodes.map((n) => [n.id, n]));
      setRenderNodes(steadyNodes);
      setRenderLinks(visibleLinks.map((l) => ({ ...l, opacity: 1, isExiting: false })));
      return;
    }

    let startTime = null;

    const step = (timestamp) => {
      if (startTime === null) {
        startTime = timestamp;
      }
      const rawT = Math.min(1, (timestamp - startTime) / ANIMATION_DURATION_MS);
      const ease = easeOutCubic(rawT);
      const isDone = rawT >= 1;

      const frameNodes = [];
      const frameMap = new Map();

      for (const spec of specs) {
        if (isDone && spec.isExiting) continue;
        const curX = spec.startX + (spec.targetX - spec.startX) * ease;
        const curY = spec.startY + (spec.targetY - spec.startY) * ease;
        const curScale = spec.startScale + (spec.targetScale - spec.startScale) * ease;
        const curOpacity = spec.startOpacity + (spec.targetOpacity - spec.startOpacity) * ease;

        const entry = {
          ...spec.node,
          curX,
          curY,
          curScale,
          curOpacity,
          isExiting: spec.isExiting,
        };
        frameNodes.push(entry);
        frameMap.set(entry.id, entry);
      }

      const frameLinks = [];
      for (const link of linkSpecs) {
        if (isDone && link.isExiting) continue;
        const src = frameMap.get(link.sourceId);
        const tgt = frameMap.get(link.targetId);
        if (!src || !tgt) continue;
        frameLinks.push({
          ...link,
          x1: src.curX + src.width,
          y1: src.curY + src.height / 2,
          x2: tgt.curX,
          y2: tgt.curY + tgt.height / 2,
          opacity: Math.min(src.curOpacity, tgt.curOpacity),
        });
      }

      renderedMapRef.current = frameMap;
      setRenderNodes(frameNodes);
      setRenderLinks(frameLinks);

      if (!isDone) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      cancelActiveAnimation();
    };
  }, [visibleNodes, visibleLinks, cancelActiveAnimation]);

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

  function handleRestoreChildrenClick(event, node) {
    event.stopPropagation();
    onRestoreChildren?.(node.id);
  }

  function handleHideBranchClick(event, node) {
    event.stopPropagation();
    onHideBranch?.(node.id);
  }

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
          {/* Smooth rAF-interpolated cubic Bézier connectors */}
          <g className="concept-links-layer">
            {renderLinks.map((link) => {
              const mx = (link.x1 + link.x2) / 2;
              const pathD = `M ${link.x1} ${link.y1} C ${mx} ${link.y1}, ${mx} ${link.y2}, ${link.x2} ${link.y2}`;
              const isHighlighted =
                !link.isExiting &&
                (selectedNodeId === link.targetId ||
                  selectedNodeId === link.sourceId ||
                  (activePathIds?.has(link.sourceId) && activePathIds?.has(link.targetId)));
              const baseOpacity = isHighlighted ? 0.95 : 0.78;
              const linkOpacity = Math.max(0, Math.min(1, (link.opacity ?? 1) * baseOpacity));

              return (
                <path
                  key={link.id}
                  d={pathD}
                  fill="none"
                  stroke={isHighlighted ? "var(--color-accent-500)" : "var(--color-slate-300)"}
                  strokeWidth={isHighlighted ? 2.4 : 1.6}
                  strokeOpacity={linkOpacity}
                  style={{ pointerEvents: link.isExiting ? "none" : undefined }}
                />
              );
            })}
          </g>

          {/* Interactive theme-native node pills */}
          <g className="concept-nodes-layer">
            {renderNodes.map((node) => {
              const isExiting = Boolean(node.isExiting);
              const isSelected = !isExiting && selectedNodeId === node.id;
              const isOnActivePath = !isExiting && activePathIds?.has(node.id);
              const isRoot = node.kind === "root";
              const isCategory = node.kind === "category";
              const isMultiDoc = Array.isArray(node.documentIds) && node.documentIds.length > 1;
              const categoryBar = isCategory ? getCategoryAccentBar(node.category) : null;
              const curX = node.curX ?? node.x;
              const curY = node.curY ?? node.y;
              const curScale = node.curScale ?? 1;
              const curOpacity = node.curOpacity ?? 1;
              const hiddenChildCount = node.hiddenChildCount || 0;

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
                  x={curX - 4}
                  y={curY - 4}
                  width={node.width + 8}
                  height={node.height + 8}
                  style={{
                    overflow: "visible",
                    pointerEvents: isExiting ? "none" : undefined,
                  }}
                >
                  <div
                    className="h-full w-full p-1"
                    style={{
                      opacity: curOpacity,
                      transform: `scale(${curScale})`,
                      transformOrigin: "left center",
                    }}
                  >
                    <div
                      data-map-node="true"
                      role="button"
                      tabIndex={isExiting ? -1 : 0}
                      aria-label={`${node.label}${node.hasChildren ? (node.isExpanded ? ", expanded" : `, collapsed, ${node.childCount} sub-items`) : ""}`}
                      aria-pressed={isSelected}
                      aria-expanded={node.hasChildren ? node.isExpanded : undefined}
                      onClick={(event) => {
                        if (!isExiting) handleNodeClick(event, node);
                      }}
                      onKeyDown={(event) => {
                        if (isExiting) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          handleNodeClick(event, node);
                        }
                      }}
                      className={`group relative flex h-full w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${cardClasses}`}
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

                      {/* Hidden children restore pill */}
                      {!isExiting && hiddenChildCount > 0 && (
                        <button
                          type="button"
                          onClick={(event) => handleRestoreChildrenClick(event, node)}
                          onKeyDown={(event) => event.stopPropagation()}
                          title="Restore hidden child branches"
                          aria-label={`Restore ${hiddenChildCount} hidden branches under ${node.label}`}
                          className="inline-flex shrink-0 items-center justify-center rounded-full border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        >
                          +{hiddenChildCount} hidden
                        </button>
                      )}

                      {/* Expand / collapse pill */}
                      {node.hasChildren && (
                        <button
                          type="button"
                          onClick={(event) => handleToggleBadgeClick(event, node)}
                          onKeyDown={(event) => event.stopPropagation()}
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

                      {/* Non-root hide branch button */}
                      {!isExiting && !isRoot && (
                        <button
                          type="button"
                          onClick={(event) => handleHideBranchClick(event, node)}
                          onKeyDown={(event) => event.stopPropagation()}
                          title="Hide this branch"
                          aria-label={`Hide branch ${node.label}`}
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 transition-opacity hover:bg-slate-200/70 hover:text-slate-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                            isSelected
                              ? "opacity-100"
                              : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
                          }`}
                        >
                          <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
                            <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                          </svg>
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

      {/* Top-right floating zoom & branch-restore controls */}
      <div className="absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-slate-200/80 bg-surface/95 p-1 shadow-sm backdrop-blur-xs">
        {hiddenCount > 0 && onRestoreAll && (
          <>
            <button
              type="button"
              onClick={onRestoreAll}
              title="Restore all hidden branches"
              className="rounded-lg bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              Show all ({hiddenCount} hidden)
            </button>
            <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
          </>
        )}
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
