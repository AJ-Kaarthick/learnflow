import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildExpandableConceptTree,
  computeExpandableTreeLayout,
  computeGraphLayout,
  countHiddenDirectChildren,
  expandableTreeToMarkdown,
  filterGraphByCategory,
  getAncestorIds,
  getCitationsForNode,
  getConnectedEdgesAndNeighbors,
  getGraphCategories,
  hideBranchNode,
  isGraphStale,
  restoreHiddenChildren,
} from "./visualizeState.js";

test("computeGraphLayout handles empty and single node cases", () => {
  assert.deepEqual(computeGraphLayout([]), []);

  const single = computeGraphLayout([{ id: "n1", label: "Solo" }], [], 800, 600);
  assert.equal(single.length, 1);
  assert.equal(single[0].x, 400);
  assert.equal(single[0].y, 300);
  assert.equal(single[0].radius, 24);
});

test("computeGraphLayout computes coordinates within canvas bounds for multi-node graph", () => {
  const nodes = [
    { id: "n1", label: "Node 1", importance: 2.0 },
    { id: "n2", label: "Node 2", importance: 1.0 },
    { id: "n3", label: "Node 3", importance: 0.5 },
  ];
  const edges = [
    { id: "e1", source: "n1", target: "n2", label: "leads to" },
  ];

  const layout = computeGraphLayout(nodes, edges, 800, 600, 30);
  assert.equal(layout.length, 3);

  layout.forEach((node) => {
    assert(node.x >= 60 && node.x <= 740, `Node ${node.id} x out of bounds: ${node.x}`);
    assert(node.y >= 60 && node.y <= 540, `Node ${node.id} y out of bounds: ${node.y}`);
    assert(typeof node.radius === "number" && node.radius > 0);
  });

  // Check importance scaling
  const n1 = layout.find((n) => n.id === "n1");
  const n2 = layout.find((n) => n.id === "n2");
  const n3 = layout.find((n) => n.id === "n3");
  assert(n1.radius > n2.radius);
  assert(n2.radius > n3.radius);
});

test("getGraphCategories extracts sorted unique categories", () => {
  const nodes = [
    { id: "1", category: "Theory" },
    { id: "2", category: "Architecture" },
    { id: "3", category: "Theory" },
    { id: "4", category: "   " },
    { id: "5" },
  ];

  const categories = getGraphCategories(nodes);
  assert.deepEqual(categories, ["Architecture", "Theory"]);
});

test("filterGraphByCategory filters nodes and isolates disconnected edges", () => {
  const nodes = [
    { id: "n1", category: "Theory" },
    { id: "n2", category: "Theory" },
    { id: "n3", category: "Practice" },
  ];
  const edges = [
    { id: "e1", source: "n1", target: "n2" },
    { id: "e2", source: "n1", target: "n3" },
  ];

  // All categories
  const allResult = filterGraphByCategory(nodes, edges, "all");
  assert.equal(allResult.filteredNodes.length, 3);
  assert.equal(allResult.filteredEdges.length, 2);

  // Filter Theory
  const theoryResult = filterGraphByCategory(nodes, edges, "Theory");
  assert.equal(theoryResult.filteredNodes.length, 2);
  assert.equal(theoryResult.filteredEdges.length, 1);
  assert.equal(theoryResult.filteredEdges[0].id, "e1");
});

test("getConnectedEdgesAndNeighbors returns incident edges and adjacent node IDs", () => {
  const edges = [
    { id: "e1", source: "A", target: "B" },
    { id: "e2", source: "C", target: "A" },
    { id: "e3", source: "D", target: "E" },
  ];

  const { connectedEdges, neighborNodeIds } = getConnectedEdgesAndNeighbors("A", edges);
  assert.equal(connectedEdges.length, 2);
  assert.equal(neighborNodeIds.has("B"), true);
  assert.equal(neighborNodeIds.has("C"), true);
  assert.equal(neighborNodeIds.has("D"), false);
});

test("getCitationsForNode filters citations by node_id", () => {
  const citations = [
    { node_id: "A", chunk_id: "c1", content: "Quote 1" },
    { node_id: "B", chunk_id: "c2", content: "Quote 2" },
    { node_id: "A", chunk_id: "c3", content: "Quote 3" },
  ];

  const aCitations = getCitationsForNode("A", citations);
  assert.equal(aCitations.length, 2);
  assert.equal(aCitations[0].chunk_id, "c1");
  assert.equal(aCitations[1].chunk_id, "c3");

  assert.deepEqual(getCitationsForNode("Z", citations), []);
});

test("isGraphStale accurately compares document id sets", () => {
  assert.equal(isGraphStale(["doc-1", "doc-2"], ["doc-2", "doc-1"]), false);
  assert.equal(isGraphStale(["doc-1"], ["doc-1", "doc-2"]), true);
  assert.equal(isGraphStale(["doc-1", "doc-3"], ["doc-1", "doc-2"]), true);
});

// ---------------------------------------------------------------------------
// Expandable Concept Map Tree & Tidy Layout Engine Tests (UI Redesign Phase 3)
// ---------------------------------------------------------------------------

test("buildExpandableConceptTree builds multi-category tree with every concept placed once and handles cycles safely", () => {
  assert.equal(buildExpandableConceptTree(null), null);
  assert.equal(buildExpandableConceptTree({ nodes: [] }), null);

  const graph = {
    title: "Distributed Systems Map",
    summary: "Consensus and replication mechanisms",
    document_ids: ["doc-1", "doc-2"],
    nodes: [
      { id: "c1", label: "Raft", category: "Consensus", importance: 2.2, summary: "Leader-based consensus", document_ids: ["doc-1"] },
      { id: "c2", label: "Leader Election", category: "Consensus", importance: 1.5, summary: "Electing leader", document_ids: ["doc-1"] },
      { id: "c3", label: "Log Replication", category: "Consensus", importance: 1.5, summary: "Replicating log", document_ids: ["doc-1", "doc-2"] },
      // Cycle inside Replication category (equal importance cycle)
      { id: "r1", label: "Primary Copy", category: "Replication", importance: 1.4, summary: "Primary", document_ids: ["doc-2"] },
      { id: "r2", label: "Follower Sync", category: "Replication", importance: 1.4, summary: "Sync", document_ids: ["doc-2"] },
    ],
    edges: [
      { id: "e1", source: "c1", target: "c2", label: "uses" },
      { id: "e2", source: "c1", target: "c3", label: "performs" },
      { id: "e3", source: "r1", target: "r2", label: "pushes to" },
      { id: "e4", source: "r2", target: "r1", label: "acks" },
      // Cross-category edge does not duplicate concept across category subtrees
      { id: "e5", source: "c3", target: "r1", label: "drives" },
    ],
  };

  const tree = buildExpandableConceptTree(graph);
  assert.ok(tree);
  assert.equal(tree.root.id, "__root__");
  assert.equal(tree.root.kind, "root");
  assert.equal(tree.root.label, "Distributed Systems Map");
  assert.equal(tree.totalConceptCount, 5);

  // Two Level-1 category branches sorted alphabetically
  assert.deepEqual(
    tree.root.children.map((c) => c.id),
    ["cat::Consensus", "cat::Replication"]
  );
  assert.equal(tree.root.children[0].kind, "category");

  // Raft is root inside Consensus with Leader Election & Log Replication as children
  const consensusConcepts = tree.root.children[0].children;
  assert.equal(consensusConcepts.length, 1);
  assert.equal(consensusConcepts[0].id, "c1");
  assert.deepEqual(
    consensusConcepts[0].children.map((n) => n.id),
    ["c2", "c3"]
  );

  // Cyclic Replication group still places both nodes cleanly without infinite loops
  const replicationConcepts = tree.root.children[1].children;
  assert.equal(replicationConcepts.length, 1);
  assert.equal(replicationConcepts[0].children.length, 1);

  // Collect every concept ID via DFS and verify exact unique placement
  const seenConcepts = [];
  function walk(node) {
    if (node.kind === "concept") seenConcepts.push(node.id);
    for (const child of node.children || []) walk(child);
  }
  walk(tree.root);
  assert.equal(seenConcepts.length, 5);
  assert.deepEqual(seenConcepts.sort(), ["c1", "c2", "c3", "r1", "r2"]);
});

test("buildExpandableConceptTree attaches concepts directly under root when fewer than 2 categories exist", () => {
  const graph = {
    title: "Single Category Notes",
    summary: "All core ideas",
    document_ids: ["doc-1"],
    nodes: [
      { id: "n1", label: "Cellular Respiration", category: "Biology", importance: 2.0 },
      { id: "n2", label: "Glycolysis", category: "Biology", importance: 1.2 },
    ],
    edges: [{ id: "e1", source: "n1", target: "n2", label: "begins with" }],
  };

  const tree = buildExpandableConceptTree(graph);
  assert.ok(tree);
  assert.equal(tree.root.children.length, 1);
  assert.equal(tree.root.children[0].kind, "concept");
  assert.equal(tree.root.children[0].id, "n1");
  assert.equal(tree.root.children[0].children[0].id, "n2");
});

test("getAncestorIds resolves full ancestor chain from root to direct parent", () => {
  const graph = {
    title: "Test Map",
    nodes: [
      { id: "a1", label: "Alpha", category: "CatA", importance: 2.0 },
      { id: "a2", label: "Beta", category: "CatA", importance: 1.0 },
      { id: "b1", label: "Gamma", category: "CatB", importance: 1.5 },
    ],
    edges: [{ id: "e1", source: "a1", target: "a2", label: "contains" }],
  };

  const tree = buildExpandableConceptTree(graph);
  assert.deepEqual(getAncestorIds("__root__", tree.parentById), []);
  assert.deepEqual(getAncestorIds("cat::CatA", tree.parentById), ["__root__"]);
  assert.deepEqual(getAncestorIds("a1", tree.parentById), ["__root__", "cat::CatA"]);
  assert.deepEqual(getAncestorIds("a2", tree.parentById), ["__root__", "cat::CatA", "a1"]);
  assert.deepEqual(getAncestorIds("missing", tree.parentById), []);
});

test("computeExpandableTreeLayout progressively discloses descendants with zero bounding-box overlap", () => {
  const graph = {
    title: "OS Architecture",
    nodes: [
      { id: "m1", label: "Virtual Memory", category: "Memory", importance: 2.0 },
      { id: "m2", label: "Page Table", category: "Memory", importance: 1.2 },
      { id: "m3", label: "TLB Cache", category: "Memory", importance: 1.0 },
      { id: "p1", label: "Process Scheduler", category: "Processes", importance: 2.0 },
      { id: "p2", label: "Context Switch", category: "Processes", importance: 1.1 },
    ],
    edges: [
      { id: "e1", source: "m1", target: "m2", label: "maps via" },
      { id: "e2", source: "m1", target: "m3", label: "accelerates" },
      { id: "e3", source: "p1", target: "p2", label: "triggers" },
    ],
  };

  const tree = buildExpandableConceptTree(graph);

  // Only root expanded -> root + 2 categories visible
  const collapsed = computeExpandableTreeLayout(tree.root, new Set(["__root__"]));
  assert.equal(collapsed.visibleNodes.length, 3);
  assert.equal(collapsed.visibleLinks.length, 2);

  // Expand all nodes -> root + 2 categories + 5 concepts = 8 visible nodes
  const allIds = new Set(tree.nodeById.keys());
  const expanded = computeExpandableTreeLayout(tree.root, allIds);
  assert.equal(expanded.visibleNodes.length, 8);
  assert.equal(expanded.visibleLinks.length, 7);

  // Assert strict zero overlap between any pair of visible node bounding boxes
  for (let i = 0; i < expanded.visibleNodes.length; i++) {
    for (let j = i + 1; j < expanded.visibleNodes.length; j++) {
      const a = expanded.visibleNodes[i];
      const b = expanded.visibleNodes[j];
      const horizontalOverlap = a.x < b.x + b.width && a.x + a.width > b.x;
      const verticalOverlap = a.y < b.y + b.height && a.y + a.height > b.y;
      assert.equal(
        horizontalOverlap && verticalOverlap,
        false,
        `Nodes ${a.id} and ${b.id} overlapped`
      );
    }
  }
});

test("expandableTreeToMarkdown emits readable indented Markdown outline", () => {
  const graph = {
    title: "Algorithms",
    nodes: [
      { id: "g1", label: "BFS", category: "Graphs", importance: 2.0 },
      { id: "s1", label: "Merge Sort", category: "Sorting", importance: 2.0 },
    ],
    edges: [],
  };

  const tree = buildExpandableConceptTree(graph);
  const md = expandableTreeToMarkdown(tree.root);
  assert.equal(
    md,
    [
      "# Algorithms",
      "- Graphs",
      "  - BFS",
      "- Sorting",
      "  - Merge Sort",
    ].join("\n")
  );
  assert.equal(expandableTreeToMarkdown(null), "");
});

test("computeExpandableTreeLayout anchors root and sibling coordinates across expand/collapse transitions", () => {
  const graph = {
    title: "Anchor Stability Test",
    nodes: [
      { id: "a1", label: "Alpha 1", category: "Alpha", importance: 2.2 },
      { id: "a2", label: "Alpha 2", category: "Alpha", importance: 1.5 },
      { id: "a3", label: "Alpha 3", category: "Alpha", importance: 1.2 },
      { id: "a4", label: "Alpha 4", category: "Alpha", importance: 1.0 },
      { id: "b1", label: "Beta 1", category: "Beta", importance: 2.0 },
    ],
    edges: [
      { id: "e1", source: "a1", target: "a2" },
      { id: "e2", source: "a1", target: "a3" },
      { id: "e3", source: "a1", target: "a4" },
    ],
  };

  const tree = buildExpandableConceptTree(graph);

  // Expanded state: root + Alpha + Alpha's concept hierarchy + Beta
  const expanded = computeExpandableTreeLayout(
    tree.root,
    new Set(["__root__", "cat::Alpha", "a1"])
  );
  // Collapse Alpha branch back to only root expanded
  const collapsed = computeExpandableTreeLayout(tree.root, new Set(["__root__"]));

  const expandedRoot = expanded.visibleNodes.find((n) => n.id === "__root__");
  const collapsedRoot = collapsed.visibleNodes.find((n) => n.id === "__root__");
  assert.ok(expandedRoot);
  assert.ok(collapsedRoot);
  assert.equal(collapsedRoot.x, expandedRoot.x);
  assert.equal(collapsedRoot.y, expandedRoot.y);

  // Category siblings also retain exact anchor positions
  const expandedAlpha = expanded.visibleNodes.find((n) => n.id === "cat::Alpha");
  const collapsedAlpha = collapsed.visibleNodes.find((n) => n.id === "cat::Alpha");
  assert.equal(collapsedAlpha.x, expandedAlpha.x);
  assert.equal(collapsedAlpha.y, expandedAlpha.y);

  const expandedBeta = expanded.visibleNodes.find((n) => n.id === "cat::Beta");
  const collapsedBeta = collapsed.visibleNodes.find((n) => n.id === "cat::Beta");
  assert.equal(collapsedBeta.x, expandedBeta.x);
  assert.equal(collapsedBeta.y, expandedBeta.y);
});

test("hideBranchNode prevents hiding root and anchors remaining siblings in computeExpandableTreeLayout", () => {
  const graph = {
    title: "Branch Hiding",
    nodes: [
      { id: "a1", label: "Alpha 1", category: "Alpha", importance: 2.2 },
      { id: "a2", label: "Alpha 2", category: "Alpha", importance: 1.5 },
      { id: "a3", label: "Alpha 3", category: "Alpha", importance: 1.2 },
      { id: "b1", label: "Beta 1", category: "Beta", importance: 2.0 },
    ],
    edges: [
      { id: "e1", source: "a1", target: "a2" },
      { id: "e2", source: "a1", target: "a3" },
    ],
  };

  const tree = buildExpandableConceptTree(graph);
  const allExpanded = new Set(tree.nodeById.keys());
  const baseline = computeExpandableTreeLayout(tree.root, allExpanded);

  // Attempting to hide "__root__" is a no-op
  const afterRootAttempt = hideBranchNode(new Set(), "__root__");
  assert.equal(afterRootAttempt.has("__root__"), false);
  assert.equal(afterRootAttempt.size, 0);

  // Hide cat::Alpha -> removes cat::Alpha and its descendants while keeping __root__ and cat::Beta anchored
  const hidden = hideBranchNode(afterRootAttempt, "cat::Alpha");
  assert.equal(countHiddenDirectChildren(tree.root, hidden, "__root__"), 1);

  const afterHide = computeExpandableTreeLayout(tree.root, allExpanded, {
    hiddenIds: hidden,
  });

  const visibleIds = new Set(afterHide.visibleNodes.map((n) => n.id));
  assert.equal(visibleIds.has("__root__"), true);
  assert.equal(visibleIds.has("cat::Beta"), true);
  assert.equal(visibleIds.has("b1"), true);
  assert.equal(visibleIds.has("cat::Alpha"), false);
  assert.equal(visibleIds.has("a1"), false);
  assert.equal(visibleIds.has("a2"), false);

  // Root and remaining siblings retain identical coordinates
  const baseBeta = baseline.visibleNodes.find((n) => n.id === "cat::Beta");
  const hideBeta = afterHide.visibleNodes.find((n) => n.id === "cat::Beta");
  assert.equal(hideBeta.x, baseBeta.x);
  assert.equal(hideBeta.y, baseBeta.y);

  const rootAfterHide = afterHide.visibleNodes.find((n) => n.id === "__root__");
  assert.equal(rootAfterHide.hiddenChildCount, 1);

  // Restoring under "__root__" un-hides cat::Alpha cleanly
  const restored = restoreHiddenChildren(hidden, tree.root, "__root__");
  assert.equal(restored.size, 0);
  assert.equal(countHiddenDirectChildren(tree.root, restored, "__root__"), 0);
});
