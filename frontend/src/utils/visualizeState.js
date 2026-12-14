/**
 * Pure state and layout utility functions for LearnFlow Visualize Mode.
 * Implements native, zero-dependency force relaxation layout and graph querying.
 */

/**
 * Computes deterministic 2D coordinates for concept nodes within a viewBox.
 * Uses an initial circular distribution followed by iterative force relaxation (repulsion + spring attraction + center gravity).
 *
 * @param {Array<{id: string, label: string, importance?: number}>} nodes
 * @param {Array<{id: string, source: string, target: string}>} edges
 * @param {number} width Canvas coordinate width (default 800)
 * @param {number} height Canvas coordinate height (default 600)
 * @param {number} iterations Relaxation iterations (default 50)
 * @returns {Array<{id: string, label: string, x: number, y: number, radius: number, importance: number}>}
 */
export function computeGraphLayout(nodes = [], edges = [], width = 800, height = 600, iterations = 50) {
  if (!nodes || nodes.length === 0) {
    return [];
  }

  const padding = 60;
  const centerX = width / 2;
  const centerY = height / 2;
  const count = nodes.length;

  // 1. Initial circular placement around center with deterministic radius
  const initRadius = Math.min(width, height) * 0.35;
  const layoutNodes = nodes.map((node, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    const importance = typeof node.importance === "number" ? Math.max(0.5, Math.min(3, node.importance)) : 1.0;
    const radius = 24 + (importance - 1.0) * 8; // 20px to 40px radius

    return {
      ...node,
      importance,
      radius,
      x: centerX + initRadius * Math.cos(angle),
      y: centerY + initRadius * Math.sin(angle),
      vx: 0,
      vy: 0,
    };
  });

  if (count === 1) {
    layoutNodes[0].x = centerX;
    layoutNodes[0].y = centerY;
    return layoutNodes;
  }

  // Build node lookup by ID
  const nodeMap = new Map();
  layoutNodes.forEach((n) => nodeMap.set(n.id, n));

  // Valid edges
  const validEdges = edges.filter(
    (e) => nodeMap.has(e.source) && nodeMap.has(e.target) && e.source !== e.target
  );

  // 2. Force relaxation iterations
  const idealEdgeLength = 160;
  const repulsionConstant = 18000;
  const springConstant = 0.04;
  const gravityConstant = 0.03;
  const damping = 0.85;

  for (let iter = 0; iter < iterations; iter++) {
    // A. Repulsion between all node pairs (Coulomb-like)
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const u = layoutNodes[i];
        const v = layoutNodes[j];
        const dx = v.x - u.x;
        const dy = v.y - u.y;
        const distSq = dx * dx + dy * dy || 1;
        const dist = Math.sqrt(distSq);

        const force = repulsionConstant / (distSq + 200);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;

        u.vx -= fx;
        u.vy -= fy;
        v.vx += fx;
        v.vy += fy;
      }
    }

    // B. Spring attraction along edges (Hooke's law)
    for (const edge of validEdges) {
      const u = nodeMap.get(edge.source);
      const v = nodeMap.get(edge.target);
      const dx = v.x - u.x;
      const dy = v.y - u.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const displacement = dist - idealEdgeLength;
      const force = displacement * springConstant;

      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;

      u.vx += fx;
      u.vy += fy;
      v.vx -= fx;
      v.vy -= fy;
    }

    // C. Center gravity and position integration
    for (const n of layoutNodes) {
      const toCenterX = centerX - n.x;
      const toCenterY = centerY - n.y;
      n.vx += toCenterX * gravityConstant;
      n.vy += toCenterY * gravityConstant;

      n.vx *= damping;
      n.vy *= damping;

      n.x += n.vx;
      n.y += n.vy;

      // Bound within canvas bounds with padding
      n.x = Math.max(padding + n.radius, Math.min(width - padding - n.radius, n.x));
      n.y = Math.max(padding + n.radius, Math.min(height - padding - n.radius, n.y));
    }
  }

  return layoutNodes.map(({ vx, vy, ...rest }) => ({
    ...rest,
    x: Math.round(rest.x * 10) / 10,
    y: Math.round(rest.y * 10) / 10,
  }));
}

/**
 * Returns a list of unique, sorted categories present across the graph nodes.
 */
export function getGraphCategories(nodes = []) {
  if (!nodes) return [];
  const set = new Set();
  nodes.forEach((n) => {
    if (n.category && typeof n.category === "string" && n.category.trim()) {
      set.add(n.category.trim());
    }
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Filters the graph nodes and edges by active category filter.
 * If activeCategory is null or "all", all nodes and edges are returned.
 */
export function filterGraphByCategory(nodes = [], edges = [], activeCategory = null) {
  if (!activeCategory || activeCategory === "all") {
    return { filteredNodes: nodes, filteredEdges: edges };
  }

  const filteredNodes = nodes.filter((n) => n.category === activeCategory);
  const nodeIds = new Set(filteredNodes.map((n) => n.id));
  const filteredEdges = edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target));

  return { filteredNodes, filteredEdges };
}

/**
 * Finds all connected edges and neighbor node IDs for a given focused node.
 */
export function getConnectedEdgesAndNeighbors(nodeId, edges = []) {
  if (!nodeId || !edges) {
    return { connectedEdges: [], neighborNodeIds: new Set() };
  }

  const connectedEdges = edges.filter((e) => e.source === nodeId || e.target === nodeId);
  const neighborNodeIds = new Set();

  connectedEdges.forEach((e) => {
    if (e.source === nodeId) {
      neighborNodeIds.add(e.target);
    } else {
      neighborNodeIds.add(e.source);
    }
  });

  return { connectedEdges, neighborNodeIds };
}

/**
 * Retrieves citations associated with a specific node.
 */
export function getCitationsForNode(nodeId, citations = []) {
  if (!nodeId || !citations) return [];
  return citations.filter((c) => c.node_id === nodeId);
}

/**
 * Checks if the current document selection differs from the documents represented in the graph.
 */
export function isGraphStale(currentDocIds = [], graphDocIds = []) {
  const currentSorted = [...(currentDocIds || [])].sort();
  const graphSorted = [...(graphDocIds || [])].sort();

  if (currentSorted.length !== graphSorted.length) {
    return true;
  }

  return currentSorted.some((id, idx) => id !== graphSorted[idx]);
}

function normalizeConceptTreeNode(node) {
  const category =
    typeof node.category === "string" && node.category.trim() ? node.category.trim() : "General";
  const importance =
    typeof node.importance === "number" && Number.isFinite(node.importance) ? node.importance : 1.0;

  return {
    id: node.id,
    kind: "concept",
    label: node.label || node.id,
    summary: node.summary || "",
    category,
    importance,
    documentIds: Array.isArray(node.document_ids) ? [...node.document_ids] : [],
    conceptNodeId: node.id,
    children: [],
  };
}

function buildCycleSafeHierarchy(groupConcepts, edges, maxDepth = 3) {
  if (!groupConcepts || groupConcepts.length === 0) {
    return [];
  }

  const sorted = [...groupConcepts].sort((a, b) => {
    const impDiff = (b.importance ?? 1) - (a.importance ?? 1);
    if (impDiff !== 0) return impDiff;
    const labelDiff = (a.label || "").localeCompare(b.label || "");
    if (labelDiff !== 0) return labelDiff;
    return String(a.id).localeCompare(String(b.id));
  });

  const nodeById = new Map(sorted.map((n) => [n.id, n]));
  const groupIds = new Set(sorted.map((n) => n.id));
  const childrenMap = new Map(sorted.map((n) => [n.id, []]));
  const incomingSources = new Map(sorted.map((n) => [n.id, []]));

  for (const edge of edges || []) {
    if (!edge || !groupIds.has(edge.source) || !groupIds.has(edge.target) || edge.source === edge.target) {
      continue;
    }
    const existingTargets = childrenMap.get(edge.source);
    if (!existingTargets.includes(edge.target)) {
      existingTargets.push(edge.target);
    }
    const existingSources = incomingSources.get(edge.target);
    if (!existingSources.includes(edge.source)) {
      existingSources.push(edge.source);
    }
  }

  // Sort outgoing neighbor lists deterministically by child importance desc, label asc
  for (const [, targets] of childrenMap.entries()) {
    targets.sort((idA, idB) => {
      const a = nodeById.get(idA);
      const b = nodeById.get(idB);
      const impDiff = (b.importance ?? 1) - (a.importance ?? 1);
      if (impDiff !== 0) return impDiff;
      return (a.label || "").localeCompare(b.label || "");
    });
  }

  const initialRoots = sorted.filter((node) => {
    const sources = incomingSources.get(node.id) || [];
    return !sources.some((srcId) => (nodeById.get(srcId)?.importance ?? 1) >= (node.importance ?? 1));
  });

  if (initialRoots.length === 0) {
    initialRoots.push(sorted[0]);
  }

  const visited = new Set();
  const topLevel = [];

  function expandFromRoot(seedNode) {
    if (visited.has(seedNode.id)) return;
    visited.add(seedNode.id);
    topLevel.push(seedNode);

    const queue = [{ node: seedNode, depth: 1 }];
    while (queue.length > 0) {
      const { node, depth } = queue.shift();
      if (depth >= maxDepth) {
        continue;
      }
      const neighborIds = childrenMap.get(node.id) || [];
      for (const targetId of neighborIds) {
        if (visited.has(targetId)) continue;
        visited.add(targetId);
        const childNode = nodeById.get(targetId);
        node.children.push(childNode);
        queue.push({ node: childNode, depth: depth + 1 });
      }
    }
  }

  for (const rootCandidate of initialRoots) {
    expandFromRoot(rootCandidate);
  }

  // Guarantee zero dropped concepts if cycles or depth limits left isolated subtrees unvisited
  for (const candidate of sorted) {
    if (!visited.has(candidate.id)) {
      expandFromRoot(candidate);
    }
  }

  return topLevel;
}

/**
 * Builds a deterministic, cycle-safe expandable tree from a VisualizeGraphResponse.
 */
export function buildExpandableConceptTree(graph) {
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return null;
  }

  const root = {
    id: "__root__",
    kind: "root",
    label: graph.title || "Concept Map",
    summary: graph.summary || "",
    category: null,
    importance: null,
    documentIds: Array.isArray(graph.document_ids) ? [...graph.document_ids] : [],
    conceptNodeId: null,
    children: [],
  };

  const namedCategories = getGraphCategories(graph.nodes);
  const edges = Array.isArray(graph.edges) ? graph.edges : [];
  const normalizedConcepts = graph.nodes.map(normalizeConceptTreeNode);

  if (namedCategories.length >= 2) {
    const grouped = new Map();
    for (const cat of namedCategories) {
      grouped.set(cat, []);
    }
    for (const concept of normalizedConcepts) {
      if (!grouped.has(concept.category)) {
        grouped.set(concept.category, []);
      }
      grouped.get(concept.category).push(concept);
    }

    for (const [catName, groupNodes] of grouped.entries()) {
      if (groupNodes.length === 0) continue;
      const docIdSet = new Set();
      for (const item of groupNodes) {
        for (const docId of item.documentIds) {
          docIdSet.add(docId);
        }
      }
      const categoryBranch = {
        id: `cat::${catName}`,
        kind: "category",
        label: catName,
        summary: `${groupNodes.length} ${groupNodes.length === 1 ? "concept" : "concepts"} in ${catName}.`,
        category: catName,
        importance: null,
        documentIds: Array.from(docIdSet),
        conceptNodeId: null,
        children: buildCycleSafeHierarchy(groupNodes, edges, 3),
      };
      root.children.push(categoryBranch);
    }
  } else {
    root.children = buildCycleSafeHierarchy(normalizedConcepts, edges, 3);
  }

  const nodeById = new Map();
  const parentById = new Map();
  let totalConceptCount = 0;

  function indexSubtree(node, parentId) {
    nodeById.set(node.id, node);
    parentById.set(node.id, parentId);
    if (node.kind === "concept") {
      totalConceptCount += 1;
    }
    for (const child of node.children || []) {
      indexSubtree(child, node.id);
    }
  }

  indexSubtree(root, null);

  return {
    root,
    nodeById,
    parentById,
    totalConceptCount,
  };
}

/**
 * Returns an ordered array of ancestor IDs from root down to direct parent of `nodeId`.
 */
export function getAncestorIds(nodeId, parentById) {
  if (!nodeId || !parentById) return [];

  const getParent = (id) =>
    parentById instanceof Map ? parentById.get(id) : parentById[id];

  const ancestors = [];
  const seen = new Set([nodeId]);
  let currentParent = getParent(nodeId);

  while (currentParent && !seen.has(currentParent)) {
    seen.add(currentParent);
    ancestors.unshift(currentParent);
    currentParent = getParent(currentParent);
  }

  return ancestors;
}

/**
 * Returns a new Set with `nodeId` marked hidden. Root ("__root__") cannot be hidden.
 */
export function hideBranchNode(hiddenIds, nodeId) {
  const next =
    hiddenIds instanceof Set
      ? new Set(hiddenIds)
      : new Set(Array.isArray(hiddenIds) ? hiddenIds : []);
  if (!nodeId || nodeId === "__root__") {
    return next;
  }
  next.add(nodeId);
  return next;
}

function findTreeNodeById(node, targetId) {
  if (!node || !targetId) return null;
  if (node.id === targetId) return node;
  for (const child of node.children || []) {
    const found = findTreeNodeById(child, targetId);
    if (found) return found;
  }
  return null;
}

/**
 * Returns a new Set with any hidden direct child (and hidden descendants of restored
 * direct children) under `parentId` restored so hidden sibling branches reappear cleanly.
 */
export function restoreHiddenChildren(hiddenIds, root, parentId) {
  const next =
    hiddenIds instanceof Set
      ? new Set(hiddenIds)
      : new Set(Array.isArray(hiddenIds) ? hiddenIds : []);
  if (!root || !parentId || next.size === 0) {
    return next;
  }

  const parentNode = findTreeNodeById(root, parentId);
  if (!parentNode || !Array.isArray(parentNode.children)) {
    return next;
  }

  function unhideSubtree(node) {
    next.delete(node.id);
    for (const descendant of node.children || []) {
      unhideSubtree(descendant);
    }
  }

  for (const child of parentNode.children) {
    if (next.has(child.id)) {
      unhideSubtree(child);
    }
  }

  return next;
}

/**
 * Counts how many direct children of `nodeId` are currently hidden.
 */
export function countHiddenDirectChildren(root, hiddenIds, nodeId) {
  if (!root || !nodeId) return 0;
  const hiddenSet =
    hiddenIds instanceof Set
      ? hiddenIds
      : new Set(Array.isArray(hiddenIds) ? hiddenIds : []);
  if (hiddenSet.size === 0) return 0;

  const parentNode = findTreeNodeById(root, nodeId);
  if (!parentNode || !Array.isArray(parentNode.children)) return 0;

  let count = 0;
  for (const child of parentNode.children) {
    if (hiddenSet.has(child.id)) {
      count += 1;
    }
  }
  return count;
}

/**
 * Computes a deterministic left-to-right tidy tree layout for visible (expanded) nodes.
 * Guarantees zero bounding-box overlap between any pair of visible nodes.
 */
export function computeExpandableTreeLayout(root, expandedIds, options = {}) {
  const {
    nodeWidth = 220,
    nodeHeight = 48,
    horizontalGap = 90,
    verticalGap = 18,
    padding = 48,
    hiddenIds = new Set(),
  } = options;

  if (!root) {
    return {
      visibleNodes: [],
      visibleLinks: [],
      bounds: { width: 0, height: 0, minX: 0, minY: 0, maxX: 0, maxY: 0 },
    };
  }

  const expandedSet =
    expandedIds instanceof Set ? expandedIds : new Set(Array.isArray(expandedIds) ? expandedIds : []);
  const hiddenSet =
    hiddenIds instanceof Set ? hiddenIds : new Set(Array.isArray(hiddenIds) ? hiddenIds : []);

  function buildFullMirror(node, depth) {
    const rawChildren = Array.isArray(node.children) ? node.children : [];
    const fullChildren = rawChildren.map((child) => buildFullMirror(child, depth + 1));
    const visibleDirectCount = fullChildren.filter(
      (child) => !hiddenSet.has(child.source.id)
    ).length;
    const hiddenChildCount = fullChildren.length - visibleDirectCount;
    const hasChildren = visibleDirectCount > 0;
    const isExpanded = hasChildren && expandedSet.has(node.id);

    return {
      source: node,
      depth,
      hasChildren,
      childCount: visibleDirectCount,
      hiddenChildCount,
      isExpanded,
      fullChildren,
      x: 0,
      y: 0,
    };
  }

  const fullRoot = buildFullMirror(root, 0);
  let nextLeafY = padding;

  // Assign coordinates across the complete tree so expanding, collapsing, or hiding
  // any branch preserves fixed (x, y) anchor coordinates for root and all visible peers.
  function assignCoordinates(mNode) {
    mNode.x = padding + mNode.depth * (nodeWidth + horizontalGap);

    if (mNode.fullChildren.length === 0) {
      mNode.y = nextLeafY;
      nextLeafY += nodeHeight + verticalGap;
      return mNode.y;
    }

    const childYs = mNode.fullChildren.map((child) => assignCoordinates(child));
    mNode.y = (childYs[0] + childYs[childYs.length - 1]) / 2;
    return mNode.y;
  }

  assignCoordinates(fullRoot);

  const visibleNodes = [];
  const visibleLinks = [];

  function collectVisible(mNode) {
    if (mNode.source.id !== "__root__" && hiddenSet.has(mNode.source.id)) {
      return;
    }

    visibleNodes.push({
      ...mNode.source,
      x: Math.round(mNode.x * 10) / 10,
      y: Math.round(mNode.y * 10) / 10,
      width: nodeWidth,
      height: nodeHeight,
      depth: mNode.depth,
      hasChildren: mNode.hasChildren,
      childCount: mNode.childCount,
      hiddenChildCount: mNode.hiddenChildCount,
      isExpanded: mNode.isExpanded,
    });

    if (!mNode.isExpanded) {
      return;
    }

    for (const child of mNode.fullChildren) {
      if (hiddenSet.has(child.source.id)) {
        continue;
      }
      visibleLinks.push({
        id: `${mNode.source.id}->${child.source.id}`,
        sourceId: mNode.source.id,
        targetId: child.source.id,
        x1: Math.round((mNode.x + nodeWidth) * 10) / 10,
        y1: Math.round((mNode.y + nodeHeight / 2) * 10) / 10,
        x2: Math.round(child.x * 10) / 10,
        y2: Math.round((child.y + nodeHeight / 2) * 10) / 10,
        category: child.source.category || mNode.source.category || null,
      });
      collectVisible(child);
    }
  }

  collectVisible(fullRoot);

  const minX = Math.min(...visibleNodes.map((n) => n.x));
  const minY = Math.min(...visibleNodes.map((n) => n.y));
  const maxX = Math.max(...visibleNodes.map((n) => n.x + n.width));
  const maxY = Math.max(...visibleNodes.map((n) => n.y + n.height));

  return {
    visibleNodes,
    visibleLinks,
    bounds: {
      width: Math.round((maxX - minX + padding * 2) * 10) / 10,
      height: Math.round((maxY - minY + padding * 2) * 10) / 10,
      minX: Math.round(minX * 10) / 10,
      minY: Math.round(minY * 10) / 10,
      maxX: Math.round(maxX * 10) / 10,
      maxY: Math.round(maxY * 10) / 10,
    },
  };
}

/**
 * Converts an expandable concept tree to clean indented Markdown (# Root + bullets).
 */
export function expandableTreeToMarkdown(root) {
  if (!root) return "";

  const lines = [`# ${root.label || "Concept Map"}`];

  function appendChildren(children, depth) {
    for (const child of children || []) {
      lines.push(`${"  ".repeat(depth)}- ${child.label}`);
      appendChildren(child.children, depth + 1);
    }
  }

  appendChildren(root.children, 0);
  return lines.join("\n");
}
