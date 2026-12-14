import { useEffect, useMemo, useRef, useState } from "react";
import { generateVisualizeGraph, getCachedVisualizeGraph } from "../api/visualize.js";
import { isGuestLimitError } from "../api/errors.js";
import { downloadTextFile } from "../utils/downloadFile.js";
import GuestLimitNotice from "./GuestLimitNotice.jsx";
import FlowMascot from "./FlowMascot.jsx";
import ExpandableMapCanvas from "./ExpandableMapCanvas.jsx";
import ConceptNodeInspector from "./ConceptNodeInspector.jsx";
import {
  buildExpandableConceptTree,
  computeExpandableTreeLayout,
  expandableTreeToMarkdown,
  filterGraphByCategory,
  getAncestorIds,
  getConnectedEdgesAndNeighbors,
  getGraphCategories,
  hideBranchNode,
  isGraphStale,
  restoreHiddenChildren,
} from "../utils/visualizeState.js";

const VISUALIZE_DEPTHS = [
  { id: "overview", label: "Overview", desc: "Core high-level concepts (max 10)" },
  { id: "standard", label: "Standard", desc: "Balanced concept map (max 16)" },
  { id: "in-depth", label: "In-Depth", desc: "Detailed comprehensive map (max 22)" },
];

function VisualizePanel({
  selectedDocuments = [],
  session = {},
  onUpdateSession,
  isNoneReadable = false,
}) {
  const [activeDepth, setActiveDepth] = useState(session.depth || "standard");
  const [activeCategory, setActiveCategory] = useState("all");
  const [expandedIds, setExpandedIds] = useState(() => new Set(["__root__"]));
  const [hiddenIds, setHiddenIds] = useState(() => new Set());
  const [selectedNodeId, setSelectedNodeId] = useState("__root__");
  const [fitTrigger, setFitTrigger] = useState(0);
  const [exportState, setExportState] = useState("idle"); // idle | exported
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const exportTimerRef = useRef(null);
  const pendingTargetIdRef = useRef(null);
  const graph = session.graph || null;
  const fullDocumentIds = selectedDocuments.map((d) => d.id);
  const readableDocIds = useMemo(
    () =>
      selectedDocuments
        .filter((d) => d.status === "ready" && (d.character_count ?? 0) > 0)
        .map((d) => d.id),
    [selectedDocuments]
  );
  const readableDocKey = useMemo(() => [...readableDocIds].sort().join(","), [readableDocIds]);
  const graphMatchesCurrent = useMemo(() => {
    if (!graph || !readableDocKey) return false;
    const graphDepth = graph.grounding_metadata?.depth || "standard";
    if (graphDepth !== activeDepth) return false;
    const contribIds = (graph.grounding_metadata?.contributing_documents || []).map((d) => d.id);
    const baseIds = contribIds.length > 0 ? contribIds : graph.grounding_metadata?.document_ids || [];
    const graphKey = [...baseIds].sort().join(",");
    return graphKey === readableDocKey;
  }, [graph, readableDocKey, activeDepth]);

  // Document name lookup
  const documentLookup = useMemo(() => {
    const map = {};
    selectedDocuments.forEach((doc) => {
      map[doc.id] = doc.original_filename;
    });
    return map;
  }, [selectedDocuments]);

  // Check if current document selection is stale relative to generated graph
  const isStale = useMemo(() => {
    if (!graph?.grounding_metadata?.document_ids) return false;
    return isGraphStale(fullDocumentIds, graph.grounding_metadata.document_ids);
  }, [fullDocumentIds, graph]);

  // Categories present across the full graph
  const categories = useMemo(() => {
    return getGraphCategories(graph?.nodes || []);
  }, [graph?.nodes]);

  // Filtered graph slice when category chip is active
  const filteredGraph = useMemo(() => {
    if (!graph) return null;
    if (!activeCategory || activeCategory === "all") return graph;
    const { filteredNodes, filteredEdges } = filterGraphByCategory(
      graph.nodes || [],
      graph.edges || [],
      activeCategory
    );
    return {
      ...graph,
      nodes: filteredNodes,
      edges: filteredEdges,
    };
  }, [graph, activeCategory]);

  // Build hierarchical expandable tree from current graph slice
  const treeData = useMemo(() => {
    return buildExpandableConceptTree(filteredGraph);
  }, [filteredGraph]);

  // Reset expansion/selection cleanly when the filtered tree identity changes (new graph or filter change)
  useEffect(() => {
    if (!treeData) return;

    const pendingId = pendingTargetIdRef.current;
    if (pendingId && treeData.nodeById.has(pendingId)) {
      pendingTargetIdRef.current = null;
      const ancestors = getAncestorIds(pendingId, treeData.parentById);
      setExpandedIds(new Set(["__root__", ...ancestors]));
      setSelectedNodeId(pendingId);
      setFitTrigger((prev) => prev + 1);
      return;
    }

    pendingTargetIdRef.current = null;
    setExpandedIds(new Set(["__root__"]));
    setSelectedNodeId("__root__");
    setFitTrigger((prev) => prev + 1);
  }, [treeData]);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  // Reset hidden branches whenever the underlying loaded graph changes
  useEffect(() => {
    setHiddenIds(new Set());
  }, [graph]);

  // Compute deterministic horizontal tidy layout for currently expanded & visible branches
  const { visibleNodes, visibleLinks, bounds } = useMemo(() => {
    if (!treeData?.root) {
      return {
        visibleNodes: [],
        visibleLinks: [],
        bounds: { width: 800, height: 600, minX: 0, minY: 0, maxX: 0, maxY: 0 },
      };
    }
    return computeExpandableTreeLayout(treeData.root, expandedIds, { hiddenIds });
  }, [treeData, expandedIds, hiddenIds]);

  // Active ancestor path for link/node emphasis on the canvas
  const activePathIds = useMemo(() => {
    if (!selectedNodeId || !treeData?.parentById) return new Set();
    const ancestors = getAncestorIds(selectedNodeId, treeData.parentById);
    return new Set([...ancestors, selectedNodeId]);
  }, [selectedNodeId, treeData]);

  // Currently selected node (tree node: root, category, or concept)
  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !treeData?.nodeById) return null;
    return treeData.nodeById.get(selectedNodeId) || null;
  }, [selectedNodeId, treeData]);

  // Connected edges for selected concept node (used by inspector's cross-links)
  const { connectedEdges } = useMemo(() => {
    if (!selectedNode || selectedNode.kind !== "concept" || !graph?.edges) {
      return { connectedEdges: [] };
    }
    const targetConceptId = selectedNode.conceptNodeId || selectedNode.id;
    return getConnectedEdgesAndNeighbors(targetConceptId, graph.edges);
  }, [selectedNode, graph?.edges]);

  // Lookup map of raw graph nodes for inspector cross-links
  const allConceptNodes = useMemo(() => graph?.nodes || [], [graph?.nodes]);

  useEffect(() => {
    if (isNoneReadable || fullDocumentIds.length === 0 || !readableDocKey || graphMatchesCurrent) {
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;

    getCachedVisualizeGraph({
      documentIds: fullDocumentIds,
      depth: activeDepth,
      signal: controller.signal,
    })
      .then((cached) => {
        if (cancelled || !cached) return;
        onUpdateSession?.({
          graph: cached,
          depth: activeDepth,
        });
        setActiveCategory("all");
        setExpandedIds(new Set(["__root__"]));
        setHiddenIds(new Set());
        setSelectedNodeId("__root__");
        setFitTrigger((prev) => prev + 1);
        setError(null);
      })
      .catch(() => {
        // Ignore 404 or abort on passive cache check
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [readableDocKey, activeDepth, isNoneReadable, graphMatchesCurrent]);

  const handleGenerateGraph = async (forceRefresh = false) => {
    if (isNoneReadable || fullDocumentIds.length === 0) return;

    setIsLoading(true);
    setError(null);

    try {
      const result = await generateVisualizeGraph({
        documentIds: fullDocumentIds,
        depth: activeDepth,
        forceRefresh: forceRefresh === true,
      });

      onUpdateSession?.({
        graph: result,
        depth: activeDepth,
      });

      setActiveCategory("all");
      setExpandedIds(new Set(["__root__"]));
      setHiddenIds(new Set());
      setSelectedNodeId("__root__");
      setFitTrigger((prev) => prev + 1);
    } catch (err) {
      setError(err);
    } finally {
      setIsLoading(false);
    }
  };

  function handleToggleExpand(nodeId) {
    if (!nodeId) return;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }

  function handleExpandAll() {
    if (!treeData?.nodeById) return;
    setExpandedIds(new Set(treeData.nodeById.keys()));
    setFitTrigger((prev) => prev + 1);
  }

  function handleCollapseAll() {
    setExpandedIds(new Set(["__root__"]));
    if (selectedNodeId && selectedNodeId !== "__root__") {
      // Keep selection on root or direct Level-1 child visible under __root__
      const firstLevelIds = new Set((treeData?.root?.children || []).map((c) => c.id));
      if (!firstLevelIds.has(selectedNodeId)) {
        setSelectedNodeId("__root__");
      }
    }
    setFitTrigger((prev) => prev + 1);
  }

  function handleHideBranch(nodeId) {
    if (!nodeId || nodeId === "__root__") return;
    if (selectedNodeId) {
      const selectedAncestors = treeData?.parentById
        ? getAncestorIds(selectedNodeId, treeData.parentById)
        : [];
      if (selectedNodeId === nodeId || selectedAncestors.includes(nodeId)) {
        const parentId = treeData?.parentById?.get(nodeId) || "__root__";
        setSelectedNodeId(parentId);
      }
    }
    setHiddenIds((prev) => hideBranchNode(prev, nodeId));
  }

  function handleRestoreChildren(parentId) {
    if (!parentId || !treeData?.root) return;
    setHiddenIds((prev) => restoreHiddenChildren(prev, treeData.root, parentId));
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(parentId);
      return next;
    });
  }

  function handleRestoreAllHidden() {
    setHiddenIds(new Set());
  }

  function handleExportMarkdown() {
    if (!treeData?.root) return;
    downloadTextFile("concept-map.md", expandableTreeToMarkdown(treeData.root));
    setExportState("exported");
    if (exportTimerRef.current !== null) {
      window.clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = window.setTimeout(() => {
      setExportState("idle");
    }, 2000);
  }

  function handleInspectorSelectNode(targetNode) {
    if (!targetNode?.id || !treeData?.parentById) return;
    const targetId = targetNode.id;

    // If user clicked a cross-category concept while filtered to another category, clear filter and focus after tree updates
    if (!treeData.nodeById.has(targetId) && activeCategory !== "all") {
      pendingTargetIdRef.current = targetId;
      setActiveCategory("all");
      return;
    }

    const ancestors = getAncestorIds(targetId, treeData.parentById);
    setHiddenIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      next.delete(targetId);
      for (const ancId of ancestors) {
        next.delete(ancId);
      }
      return next;
    });
    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const ancId of ancestors) {
        next.add(ancId);
      }
      if (targetNode.kind === "category" || targetNode.kind === "root") {
        next.add(targetId);
      }
      return next;
    });
    setSelectedNodeId(targetId);
  }

  return (
    <div className="flex h-full flex-col space-y-4">
      {/* Error & Quota Banner */}
      {error && isGuestLimitError(error) ? (
        <GuestLimitNotice error={error} />
      ) : error ? (
        <div
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
          role="alert"
        >
          <span>{error.message || "Concept map generation failed"}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-bold text-red-600 hover:text-red-800"
            aria-label="Dismiss error"
          >
            &times;
          </button>
        </div>
      ) : null}

      {/* Stale Document Selection Warning */}
      {graph && isStale && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 shadow-2xs"
          role="status"
        >
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                clipRule="evenodd"
              />
            </svg>
            <span>The selected study documents have changed since this concept map was generated.</span>
          </div>
          <button
            type="button"
            disabled={isLoading || isNoneReadable}
            onClick={() => handleGenerateGraph(false)}
            className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
          >
            Update Visualization
          </button>
        </div>
      )}

      {/* Initial Hero / Empty State */}
      {!graph && !isLoading && (
        <div className="rounded-2xl border border-slate-200/80 bg-surface p-6 shadow-xs sm:p-8">
          <div className="mx-auto max-w-xl space-y-4 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-200 bg-accent-50 text-accent-700">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-6 w-6" aria-hidden="true">
                <circle cx="5" cy="12" r="2.5" />
                <circle cx="13" cy="6.5" r="2" />
                <circle cx="13" cy="17.5" r="2" />
                <circle cx="20" cy="6.5" r="1.75" />
                <circle cx="20" cy="12" r="1.75" />
                <circle cx="20" cy="17.5" r="1.75" />
                <path d="M7.5 12H10m0 0c1.2 0 1-5.5 1-5.5m-1 5.5c1.2 0 1 5.5 1 5.5M15 6.5h3.25M15 17.5h3.25" strokeLinecap="round" />
              </svg>
            </div>

            <div>
              <h3 className="lf-display text-lg font-bold text-slate-900">
                Interactive Concept Map Studio
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Explore your study material as a click-to-expand concept tree. Drill into branches, trace relationships, and inspect grounded source excerpts side by side.
              </p>
            </div>

            {/* Depth Selector */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Map Depth:
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-surface-subtle p-0.5">
                {VISUALIZE_DEPTHS.map((depth) => (
                  <button
                    key={depth.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => setActiveDepth(depth.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      activeDepth === depth.id
                        ? "bg-surface text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {depth.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                disabled={isLoading || isNoneReadable}
                onClick={() => handleGenerateGraph(false)}
                className="inline-flex items-center gap-2 rounded-xl bg-accent-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Generate Concept Map
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading Skeleton with Flow Companion */}
      {isLoading && (
        <div className="flex min-h-[480px] flex-1 flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-surface p-8 shadow-xs">
          <FlowMascot mood="thinking" size="md" />
          <p className="lf-display mt-3 text-sm font-semibold text-slate-800">
            Synthesizing Concept Network...
          </p>
          <p className="mt-1 max-w-sm text-center text-xs text-slate-500">
            Building interactive concept branches, relationships, and grounded citations across your study material.
          </p>
        </div>
      )}

      {/* Active Expandable Concept Map View */}
      {graph && !isLoading && treeData && (
        <div className="flex min-h-[580px] flex-1 flex-col space-y-3">
          {/* Top Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-surface px-4 py-3 shadow-xs">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="lf-display truncate text-sm font-bold text-slate-900">
                  {graph.title || "Concept Map"}
                </h3>
                <span className="shrink-0 rounded-full border border-slate-200/80 bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                  {graph.nodes?.length || 0} concepts · {graph.edges?.length || 0} links
                </span>
              </div>
              {graph.summary && (
                <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">{graph.summary}</p>
              )}
            </div>

            {/* Depth, Tree & Export Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200/80 bg-surface-subtle p-0.5">
                {VISUALIZE_DEPTHS.map((depth) => (
                  <button
                    key={depth.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => setActiveDepth(depth.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      activeDepth === depth.id
                        ? "bg-surface text-slate-900 shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {depth.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-surface-subtle/60 p-0.5">
                <button
                  type="button"
                  onClick={handleExpandAll}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-surface hover:text-slate-900"
                >
                  Expand All
                </button>
                <button
                  type="button"
                  onClick={handleCollapseAll}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-surface hover:text-slate-900"
                >
                  Collapse
                </button>
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-surface hover:text-slate-900"
                >
                  {exportState === "exported" ? "Exported!" : "Export .md"}
                </button>
              </div>

              <button
                type="button"
                disabled={isLoading || isNoneReadable}
                onClick={() => handleGenerateGraph(true)}
                className="rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1.5 text-xs font-semibold text-accent-700 transition-colors hover:bg-accent-100 disabled:opacity-50"
              >
                Regenerate
              </button>
            </div>
          </div>

          {/* Category Filter Chips Bar */}
          {categories.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
              <span className="mr-1 shrink-0 text-[11px] font-medium text-slate-500">
                Branches:
              </span>
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                  activeCategory === "all"
                    ? "bg-accent-600 text-white"
                    : "border border-slate-200 bg-surface text-slate-700 hover:bg-surface-subtle"
                }`}
              >
                All ({allConceptNodes.length})
              </button>
              {categories.map((cat) => {
                const count = allConceptNodes.filter((n) => n.category === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium transition ${
                      activeCategory === cat
                        ? "bg-accent-600 text-white"
                        : "border border-slate-200 bg-surface text-slate-700 hover:bg-surface-subtle"
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>
          )}

          {/* Main 12-Column Split: Expandable Tree Canvas (8) and Synchronized Content Inspector (4) */}
          <div className="grid min-h-[540px] flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="flex h-full min-h-[540px] flex-col lg:col-span-8">
              <ExpandableMapCanvas
                visibleNodes={visibleNodes}
                visibleLinks={visibleLinks}
                bounds={bounds}
                selectedNodeId={selectedNodeId}
                activePathIds={activePathIds}
                fitTrigger={fitTrigger}
                hiddenCount={hiddenIds.size}
                onSelectNode={(node) => setSelectedNodeId(node ? node.id : null)}
                onToggleExpand={handleToggleExpand}
                onHideBranch={handleHideBranch}
                onRestoreChildren={handleRestoreChildren}
                onRestoreAll={handleRestoreAllHidden}
              />
            </div>

            <div className="flex h-full min-h-[540px] flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-surface shadow-xs lg:col-span-4">
              <ConceptNodeInspector
                selectedNode={selectedNode}
                connectedEdges={connectedEdges}
                allNodes={allConceptNodes}
                citations={graph.citations || []}
                documentLookup={documentLookup}
                onSelectNode={handleInspectorSelectNode}
                onClose={() => setSelectedNodeId(null)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default VisualizePanel;
