import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  createConversation,
  getConversation,
  listConversations,
  replaceConversationDocuments,
} from "../api/conversations.js";
import { listDocuments } from "../api/documents.js";
import { ROUTES, routeHref } from "../router/useHashRoute.js";
import { orderHydratedDocuments } from "../utils/conversationDocuments.js";
import { resolveActiveConversationId } from "../utils/conversationSelection.js";
import {
  mergeCopilotRequestDocuments,
  resolveCopilotDocumentIds,
} from "../utils/copilotState.js";
import { toDocumentChip } from "../utils/documentChip.js";
import { hydrateDocumentIds } from "../utils/documentHydration.js";
import {
  loadActiveConversationId,
  loadSelectedStudyDocumentIds,
  saveActiveConversationId,
} from "../utils/persistence.js";
import ChatPanel from "./ChatPanel.jsx";
import FlowMascot from "./FlowMascot.jsx";

function areIdSetsEqual(listA = [], listB = []) {
  const setA = new Set(listA);
  const setB = new Set(listB);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

/**
 * CopilotDrawer — side-mounted Flow Copilot panel accessible on non-Chat routes.
 * Lazy-loads conversations & documents only when opened, keeps server-backed
 * conversation state in sync with ChatPage, and reuses <ChatPanel /> directly.
 */
function CopilotDrawer({
  isOpen,
  route,
  pendingRequest = null,
  onConsumePendingRequest,
  onClose,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [availableDocuments, setAvailableDocuments] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [attachedDocuments, setAttachedDocuments] = useState([]);
  const [draftPrompt, setDraftPrompt] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isUpdatingDocs, setIsUpdatingDocs] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [docsActionError, setDocsActionError] = useState(null);

  const loadGenRef = useRef(0);
  const handlingRequestIdRef = useRef(null);

  const hydrateDocsForConversation = useCallback(async (docSummaries, docsLibrary) => {
    if (!Array.isArray(docSummaries) || docSummaries.length === 0) {
      return [];
    }
    const byId = new Map((docsLibrary || []).map((doc) => [doc.id, doc]));
    const missingIds = docSummaries.map((s) => s.id).filter((id) => !byId.has(id));
    let fetchedMissing = [];
    if (missingIds.length > 0) {
      fetchedMissing = await hydrateDocumentIds(missingIds);
    }
    const combined = [...(docsLibrary || []), ...fetchedMissing];
    return orderHydratedDocuments(docSummaries, combined).map(toDocumentChip);
  }, []);

  const loadCopilotState = useCallback(async () => {
    const myGen = ++loadGenRef.current;
    setLoading(true);
    setError(null);
    setDocsActionError(null);

    try {
      const [docsResult, convListResult] = await Promise.all([
        listDocuments({ sort: "recently_opened" }),
        listConversations(),
      ]);

      if (loadGenRef.current !== myGen) return;

      const docs = Array.isArray(docsResult) ? docsResult : [];
      const convs = Array.isArray(convListResult) ? convListResult : [];
      setAvailableDocuments(docs);

      const persistedConvId = loadActiveConversationId();
      const resolvedConvId = resolveActiveConversationId(convs, persistedConvId);
      const studyIds = loadSelectedStudyDocumentIds();

      let activeDetail = null;

      if (resolvedConvId) {
        try {
          activeDetail = await getConversation(resolvedConvId);
        } catch {
          activeDetail = null;
        }
      }

      if (loadGenRef.current !== myGen) return;

      if (!activeDetail) {
        const initialDocIds = resolveCopilotDocumentIds({
          route,
          studyDocumentIds: studyIds,
          availableDocuments: docs,
        });
        activeDetail = await createConversation(initialDocIds);
        if (loadGenRef.current !== myGen) return;
      } else {
        const existingDocIds = (activeDetail.documents || []).map((d) => d.id);
        const existingMessages = activeDetail.messages || [];
        // Fresh/empty conversation adopts current Study/library default smoothly
        if (existingDocIds.length === 0 && existingMessages.length === 0) {
          const initialDocIds = resolveCopilotDocumentIds({
            route,
            studyDocumentIds: studyIds,
            availableDocuments: docs,
          });
          if (initialDocIds.length > 0) {
            activeDetail = await replaceConversationDocuments(activeDetail.id, initialDocIds);
            if (loadGenRef.current !== myGen) return;
          }
        }
      }

      const hydrated = await hydrateDocsForConversation(activeDetail.documents || [], docs);
      if (loadGenRef.current !== myGen) return;

      saveActiveConversationId(activeDetail.id);
      setConversation(activeDetail);
      setAttachedDocuments(hydrated);
    } catch (err) {
      if (loadGenRef.current !== myGen) return;
      setError(err?.message || "Could not open Flow Copilot.");
    } finally {
      if (loadGenRef.current === myGen) {
        setLoading(false);
      }
    }
  }, [route, hydrateDocsForConversation]);

  // Lazy-load only when opened; cancel in-flight work cleanly when closed
  useEffect(() => {
    if (!isOpen) {
      loadGenRef.current += 1;
      setPickerOpen(false);
      return;
    }
    loadCopilotState();
  }, [isOpen, loadCopilotState]);

  // Apply incoming contextual "Ask Copilot" draft + merge document context once ready
  useEffect(() => {
    if (!isOpen || !pendingRequest || loading || !conversation?.id) return;
    if (handlingRequestIdRef.current === pendingRequest.id) return;
    handlingRequestIdRef.current = pendingRequest.id;

    let cancelled = false;

    async function applyPendingRequest() {
      const currentIds = attachedDocuments.map((d) => d.id);
      const nextIds = mergeCopilotRequestDocuments({
        currentDocIds: currentIds,
        requestDocIds: pendingRequest.documentIds || [],
        availableDocuments,
        isEmptyConversation: (conversation.messages || []).length === 0,
      });

      if (nextIds) {
        try {
          const updated = await replaceConversationDocuments(conversation.id, nextIds);
          const hydrated = await hydrateDocsForConversation(
            updated.documents || [],
            availableDocuments
          );
          if (!cancelled) {
            setConversation((prev) =>
              prev ? { ...prev, documents: updated.documents } : prev
            );
            setAttachedDocuments(hydrated);
          }
        } catch (err) {
          if (!cancelled) {
            setDocsActionError(
              err?.message || "Could not attach requested documents; keeping current selection."
            );
          }
        }
      }

      if (!cancelled) {
        setDraftPrompt({
          id: pendingRequest.id,
          text: pendingRequest.prompt,
          sourceLabel: pendingRequest.sourceLabel || "",
        });
        onConsumePendingRequest?.(pendingRequest.id);
      }
    }

    applyPendingRequest();

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    pendingRequest,
    loading,
    conversation,
    attachedDocuments,
    availableDocuments,
    hydrateDocsForConversation,
    onConsumePendingRequest,
  ]);

  // Escape key closes drawer when open
  useEffect(() => {
    if (!isOpen) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose?.();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const readyDocuments = useMemo(
    () =>
      (availableDocuments || []).filter(
        (doc) => doc && doc.status === "ready" && (doc.character_count ?? 0) > 0
      ),
    [availableDocuments]
  );

  const studySyncIds = useMemo(() => {
    if (route !== ROUTES.STUDY || !isOpen) return [];
    return resolveCopilotDocumentIds({
      route: ROUTES.STUDY,
      studyDocumentIds: loadSelectedStudyDocumentIds(),
      availableDocuments,
    });
  }, [route, isOpen, availableDocuments]);

  const showStudySyncPill =
    route === ROUTES.STUDY &&
    studySyncIds.length > 0 &&
    !areIdSetsEqual(
      studySyncIds,
      attachedDocuments.map((d) => d.id)
    );

  async function handleReplaceDocuments(nextIds) {
    if (!conversation?.id || isUpdatingDocs) return;
    const normalized = Array.from(new Set((nextIds || []).filter((id) => id != null))).slice(0, 10);

    setIsUpdatingDocs(true);
    setDocsActionError(null);
    const previousDocs = attachedDocuments;

    try {
      const updated = await replaceConversationDocuments(conversation.id, normalized);
      const hydrated = await hydrateDocsForConversation(updated.documents || [], availableDocuments);
      setConversation((prev) => (prev ? { ...prev, documents: updated.documents } : prev));
      setAttachedDocuments(hydrated);
    } catch (err) {
      setAttachedDocuments(previousDocs);
      setDocsActionError(err?.message || "Could not update attached documents.");
    } finally {
      setIsUpdatingDocs(false);
    }
  }

  function handleToggleDocumentId(docId) {
    const currentIds = attachedDocuments.map((d) => d.id);
    const exists = currentIds.includes(docId);
    const nextIds = exists ? currentIds.filter((id) => id !== docId) : [...currentIds, docId];
    handleReplaceDocuments(nextIds);
  }

  async function handleNewConversation() {
    if (isCreating) return;
    setIsCreating(true);
    setError(null);
    setDocsActionError(null);

    try {
      const nextDocIds = resolveCopilotDocumentIds({
        route,
        studyDocumentIds: loadSelectedStudyDocumentIds(),
        conversationDocumentIds: attachedDocuments.map((d) => d.id),
        availableDocuments,
      });
      const created = await createConversation(nextDocIds);
      const hydrated = await hydrateDocsForConversation(created.documents || [], availableDocuments);
      saveActiveConversationId(created.id);
      setConversation(created);
      setAttachedDocuments(hydrated);
      setDraftPrompt(null);
      setPickerOpen(false);
    } catch (err) {
      setDocsActionError(err?.message || "Could not start a new conversation.");
    } finally {
      setIsCreating(false);
    }
  }

  function handleMessageSent(sentConversationId, response) {
    setDraftPrompt(null);
    setConversation((prev) => {
      if (!prev || prev.id !== sentConversationId || !response) return prev;
      return {
        ...prev,
        messages: [...(prev.messages || []), response.user_message, response.assistant_message],
        title: response.generated_title || prev.title,
      };
    });
  }

  if (!isOpen) return null;

  const drawerMarkup = (
    <>
      {/* Subtle scrim on mobile/tablet only; desktop stays non-blocking alongside content */}
      <div
        aria-hidden="true"
        onClick={() => onClose?.()}
        className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] lg:hidden"
      />

      <aside
        role="complementary"
        aria-label="Flow Copilot"
        className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[430px] flex-col border-l border-slate-200/80 bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <FlowMascot mood="welcome" size="xs" />
            <h2 className="lf-display truncate text-sm font-bold text-slate-900">
              Flow Copilot
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleNewConversation}
              disabled={loading || isCreating}
              className="rounded-lg border border-slate-200/80 bg-surface-subtle/60 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-40"
            >
              {isCreating ? "Creating..." : "New"}
            </button>

            <a
              href={routeHref(ROUTES.CHAT)}
              onClick={() => {
                if (conversation?.id) {
                  saveActiveConversationId(conversation.id);
                }
                onClose?.();
              }}
              className="rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1 text-xs font-semibold text-accent-700 transition-colors hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              Open in full Chat
            </a>

            <button
              type="button"
              onClick={() => onClose?.()}
              aria-label="Close Flow Copilot"
              className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-surface-subtle hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-4.5 w-4.5" aria-hidden="true">
                <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
              </svg>
            </button>
          </div>
        </div>

        {/* Compact Context Bar */}
        <div className="shrink-0 border-b border-slate-200/70 bg-surface-subtle/40 px-4 py-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {attachedDocuments.map((doc) => (
              <span
                key={doc.id}
                className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-accent-50 py-0.5 pl-2.5 pr-1.5 text-[11px] font-medium text-accent-800 border border-accent-200/70"
                title={doc.original_filename}
              >
                <span className="truncate">{doc.original_filename}</span>
                <button
                  type="button"
                  disabled={isUpdatingDocs}
                  onClick={() =>
                    handleReplaceDocuments(
                      attachedDocuments.filter((d) => d.id !== doc.id).map((d) => d.id)
                    )
                  }
                  aria-label={`Remove ${doc.original_filename} from Copilot`}
                  className="shrink-0 rounded-full text-accent-500 hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-40"
                >
                  &times;
                </button>
              </span>
            ))}

            <button
              type="button"
              onClick={() => setPickerOpen((prev) => !prev)}
              disabled={loading || !conversation}
              aria-expanded={pickerOpen}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-slate-300 bg-surface px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-accent-400 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-40"
            >
              <span>+ Docs</span>
            </button>

            {showStudySyncPill && (
              <button
                type="button"
                disabled={isUpdatingDocs}
                onClick={() => handleReplaceDocuments(studySyncIds)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent-300 bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700 transition-colors hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-40"
              >
                Sync with Study docs
              </button>
            )}
          </div>

          {docsActionError && (
            <p className="text-[11px] text-red-600" role="alert">
              {docsActionError}
            </p>
          )}

          {/* Inline Document Checklist Picker */}
          {pickerOpen && (
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-slate-200/80 bg-surface p-2 shadow-xs">
              {readyDocuments.length === 0 ? (
                <p className="px-2 py-1.5 text-xs text-slate-500">
                  No ready readable documents in your library yet.
                </p>
              ) : (
                readyDocuments.map((doc) => {
                  const isChecked = attachedDocuments.some((d) => d.id === doc.id);
                  return (
                    <label
                      key={doc.id}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-slate-700 transition-colors hover:bg-surface-subtle"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isUpdatingDocs}
                        onChange={() => handleToggleDocumentId(doc.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-accent-600 focus:ring-accent-500"
                      />
                      <span className="min-w-0 flex-1 truncate">{doc.original_filename}</span>
                    </label>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Main Body */}
        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-accent-600 border-t-transparent" />
            <p className="text-xs font-medium text-slate-500">Opening Flow Copilot...</p>
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm font-semibold text-slate-800">Couldn&apos;t load Copilot</p>
            <p className="max-w-xs text-xs text-slate-500">{error}</p>
            <button
              type="button"
              onClick={loadCopilotState}
              className="rounded-lg bg-accent-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-700"
            >
              Retry
            </button>
          </div>
        ) : !conversation || attachedDocuments.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <FlowMascot mood="idle" size="md" />
            <p className="lf-display mt-2 text-sm font-semibold text-slate-800">
              Select a document to chat
            </p>
            <p className="max-w-xs text-xs text-slate-500">
              Attach one or more ready documents above to ask grounded questions alongside your workspace.
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="mt-2 rounded-lg bg-accent-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              Select documents
            </button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4">
            {draftPrompt?.sourceLabel && (
              <div className="mb-2 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-accent-200/80 bg-accent-50 px-3 py-1.5 text-[11px] text-accent-800">
                <span className="truncate font-medium">
                  Context loaded from {draftPrompt.sourceLabel} — press Enter to ask
                </span>
                <button
                  type="button"
                  onClick={() => setDraftPrompt(null)}
                  aria-label="Dismiss context banner"
                  className="shrink-0 rounded p-0.5 text-accent-600 transition-colors hover:bg-accent-100 hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                    <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                  </svg>
                </button>
              </div>
            )}
            <ChatPanel
              key={conversation.id}
              conversationId={conversation.id}
              initialMessages={conversation.messages}
              documents={attachedDocuments}
              externalDraft={draftPrompt}
              onMessageSent={handleMessageSent}
            />
          </div>
        )}
      </aside>
    </>
  );

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(drawerMarkup, document.body);
}

export default CopilotDrawer;
