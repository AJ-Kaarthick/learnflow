import ExpandableText from "./ExpandableText.jsx";
import { buildConceptCopilotPrompt } from "../utils/copilotState.js";
import { emitAskCopilot } from "../utils/shortcutEvents.js";
import { getCitationsForNode } from "../utils/visualizeState.js";

function DocumentMiniIcon({ className = "h-3 w-3 shrink-0 text-slate-400" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
      <path
        d="M14.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-4.5-4.5Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14 3.5V8h4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function collectBranchConcepts(children = [], acc = []) {
  for (const child of children) {
    if (child.kind === "concept") {
      acc.push(child);
    }
    if (Array.isArray(child.children) && child.children.length > 0) {
      collectBranchConcepts(child.children, acc);
    }
  }
  return acc;
}

function SourceDocumentChips({ documentIds = [], documentLookup = {} }) {
  if (!Array.isArray(documentIds) || documentIds.length === 0) return null;

  return (
    <div className="mt-4">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Source Documents
      </h4>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {documentIds.map((docId) => {
          const docName = documentLookup[docId] || "Document";
          return (
            <span
              key={docId}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200/80 bg-surface-subtle/70 px-2 py-0.5 text-xs text-slate-600"
            >
              <DocumentMiniIcon />
              <span className="max-w-[180px] truncate">{docName}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

function ConceptNodeInspector({
  selectedNode,
  connectedEdges = [],
  allNodes = [],
  citations = [],
  documentLookup = {},
  onSelectNode,
  onClose,
}) {
  if (!selectedNode) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-slate-500">
        <svg
          className="mb-3 h-10 w-10 text-slate-300"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <p className="lf-display text-sm font-semibold text-slate-700">No Node Selected</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Click any branch or concept in the map to inspect its definition, relationships, and grounded excerpts.
        </p>
      </div>
    );
  }

  const kind = selectedNode.kind || "concept";
  const docIds = selectedNode.documentIds ?? selectedNode.document_ids ?? [];
  const conceptId = selectedNode.conceptNodeId || selectedNode.id;

  // Root map overview inspector
  if (kind === "root") {
    const branches = Array.isArray(selectedNode.children) ? selectedNode.children : [];
    const branchLabel = branches.some((b) => b.kind === "category")
      ? "Primary Branches"
      : "Top-Level Concepts";

    return (
      <div className="flex h-full flex-col overflow-y-auto bg-surface p-5">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-full border border-accent-200 bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700">
                Concept Map
              </span>
              <span className="inline-flex items-center rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-slate-600">
                {branches.length} {branches.length === 1 ? "branch" : "branches"}
              </span>
            </div>
            <h3 className="lf-display text-base font-bold leading-tight text-slate-900">
              {selectedNode.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-surface-subtle hover:text-slate-600"
            aria-label="Close inspector"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>

        <div className="mt-4">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Synthesis Overview
          </h4>
          <p className="mt-1 text-sm leading-relaxed text-slate-700">
            {selectedNode.summary || "Select a branch below or click any node in the map to drill down."}
          </p>
        </div>

        <SourceDocumentChips documentIds={docIds} documentLookup={documentLookup} />

        {branches.length > 0 && (
          <div className="mt-5 border-t border-slate-200/70 pt-4">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {branchLabel} ({branches.length})
            </h4>
            <div className="mt-2 flex flex-col gap-2">
              {branches.map((branch) => {
                const subCount = branch.children?.length || 0;
                return (
                  <button
                    key={branch.id}
                    type="button"
                    onClick={() => onSelectNode?.(branch)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-surface-subtle/50 px-3 py-2 text-left text-xs transition-colors hover:border-accent-300 hover:bg-accent-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    <span className="truncate font-semibold text-slate-800">{branch.label}</span>
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-accent-700 border border-slate-200/70">
                      {subCount > 0 ? `${subCount} →` : "Inspect →"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Category branch inspector
  if (kind === "category") {
    const branchConcepts = collectBranchConcepts(selectedNode.children || []);

    return (
      <div className="flex h-full flex-col overflow-y-auto bg-surface p-5">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-4">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-full border border-accent-200 bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700">
                Branch
              </span>
              <span className="inline-flex items-center rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-slate-600">
                {branchConcepts.length} {branchConcepts.length === 1 ? "concept" : "concepts"}
              </span>
            </div>
            <h3 className="lf-display text-base font-bold leading-tight text-slate-900">
              {selectedNode.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-surface-subtle hover:text-slate-600"
            aria-label="Close inspector"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-slate-600">
          {selectedNode.summary || `Concepts grouped under ${selectedNode.label}.`}
        </p>

        <SourceDocumentChips documentIds={docIds} documentLookup={documentLookup} />

        <div className="mt-5 border-t border-slate-200/70 pt-4">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Concepts in Branch ({branchConcepts.length})
          </h4>
          {branchConcepts.length === 0 ? (
            <p className="mt-1 text-xs italic text-slate-400">No concepts in this branch.</p>
          ) : (
            <div className="mt-2 space-y-2">
              {branchConcepts.map((concept) => (
                <button
                  key={concept.id}
                  type="button"
                  onClick={() => onSelectNode?.(concept)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-surface-subtle/50 px-3 py-2 text-left text-xs transition-colors hover:border-accent-300 hover:bg-accent-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800">{concept.label}</p>
                    {concept.summary && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{concept.summary}</p>
                    )}
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-accent-700">Inspect →</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Concept node inspector (default)
  const nodeMap = new Map((allNodes || []).map((n) => [n.id, n]));
  const nodeCitations = getCitationsForNode(conceptId, citations);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-surface p-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-4">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-full border border-accent-200 bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700">
              {selectedNode.category || "General"}
            </span>
            {typeof selectedNode.importance === "number" && (
              <span className="inline-flex items-center rounded-full bg-surface-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                Weight: {selectedNode.importance.toFixed(1)}x
              </span>
            )}
          </div>
          <h3 className="lf-display text-base font-bold leading-tight text-slate-900">
            {selectedNode.label}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-surface-subtle hover:text-slate-600"
          aria-label="Close inspector"
        >
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>

      {/* Summary / Definition */}
      <div className="mt-4">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Definition
        </h4>
        <p className="mt-1 text-sm leading-relaxed text-slate-700">
          {selectedNode.summary || "No definition provided."}
        </p>
      </div>

      {/* Ask Copilot action */}
      <div className="mt-3">
        <button
          type="button"
          onClick={() =>
            emitAskCopilot({
              prompt: buildConceptCopilotPrompt({
                label: selectedNode.label,
                summary: selectedNode.summary,
                citationExcerpt: nodeCitations[0]?.content || "",
              }),
              documentIds: docIds,
              sourceLabel: `Concept Map: ${selectedNode.label}`,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-xl border border-accent-300/70 bg-accent-50 px-3 py-2 text-xs font-semibold text-accent-700 transition-colors hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            className="h-3.5 w-3.5 shrink-0"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M10 3.25l1.35 3.65 3.65 1.35-3.65 1.35L10 13.25 8.65 9.6 5 8.25l3.65-1.35L10 3.25Z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.25 13.5v2.5m-1.25-1.25h2.5" />
          </svg>
          <span>Ask Copilot about this concept</span>
        </button>
      </div>

      {/* Contributing Documents */}
      <SourceDocumentChips documentIds={docIds} documentLookup={documentLookup} />

      {/* Connected Concepts */}
      <div className="mt-5 border-t border-slate-200/70 pt-4">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Connected Concepts ({connectedEdges.length})
        </h4>
        {connectedEdges.length === 0 ? (
          <p className="mt-1 text-xs italic text-slate-400">
            Isolated concept with no direct connections.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {connectedEdges.map((edge) => {
              const isOutgoing = edge.source === conceptId;
              const neighborId = isOutgoing ? edge.target : edge.source;
              const neighbor = nodeMap.get(neighborId);

              if (!neighbor) return null;

              return (
                <div
                  key={edge.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-surface-subtle/50 p-2.5 text-xs transition-colors hover:bg-surface-subtle"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 rounded-md bg-accent-100 px-1.5 py-0.5 text-[10px] font-medium text-accent-800">
                      {edge.label || "relates to"}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      {isOutgoing ? "→" : "←"}
                    </span>
                    <span className="truncate font-medium text-slate-800">{neighbor.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectNode?.(neighbor)}
                    className="shrink-0 text-xs font-semibold text-accent-700 hover:text-accent-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
                  >
                    Focus
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Grounded Source Citations */}
      <div className="mt-5 border-t border-slate-200/70 pt-4">
        <div className="flex items-center justify-between">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Grounded Excerpts ({nodeCitations.length})
          </h4>
        </div>
        {nodeCitations.length === 0 ? (
          <p className="mt-1 text-xs italic text-slate-400">
            No direct chunk citations extracted for this concept.
          </p>
        ) : (
          <div className="mt-2 space-y-3">
            {nodeCitations.map((citation, index) => {
              const relevance = citation.score ? `${Math.round(citation.score * 100)}% match` : null;
              return (
                <div
                  key={citation.chunk_id || index}
                  className="rounded-xl border border-slate-200/80 bg-surface-subtle/40 p-3 shadow-2xs"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 truncate text-[11px] font-medium text-slate-700">
                      <DocumentMiniIcon />
                      <span className="truncate">{citation.document_name || "Document"}</span>
                    </span>
                    {relevance && (
                      <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                        {relevance}
                      </span>
                    )}
                  </div>
                  <ExpandableText
                    text={citation.content}
                    textClassName="text-slate-600 text-xs italic leading-relaxed"
                    fadeFromClassName="from-surface"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default ConceptNodeInspector;
