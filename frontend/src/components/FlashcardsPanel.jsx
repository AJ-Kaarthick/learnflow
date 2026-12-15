import { useEffect, useRef, useState } from "react";
import { generateFlashcards } from "../api/flashcards";
import { isGuestLimitError } from "../api/errors.js";
import GuestLimitNotice from "./GuestLimitNotice";
import { downloadTextFile } from "../utils/downloadFile";
import {
  flashcardsToAnkiTsv,
  flashcardsToCsv,
  flashcardsToMarkdown,
  sanitizeExportFilename,
} from "../utils/markdownExport";

const SECONDARY_BUTTON_CLASSES =
  "rounded-md border border-slate-300 bg-surface px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-40";

function flashcardsToText(flashcards) {
  return flashcards.map((card) => `Q: ${card.question}\nA: ${card.answer}`).join("\n\n");
}

function FlashcardsPanel({ documentId, documentTitle = "", initialFlashcards = [], onGenerated }) {
  const [status, setStatus] = useState("idle"); // idle | loading | error
  const [flashcards, setFlashcards] = useState(initialFlashcards);
  const [errorMessage, setErrorMessage] = useState("");
  // Kept alongside errorMessage (V3 Milestone 1 Phase 3) so a guest-
  // limit rejection can be told apart from any other generation error
  // and rendered as GuestLimitNotice instead of the plain red text.
  const [generationError, setGenerationError] = useState(null);
  const [flippedIds, setFlippedIds] = useState(new Set());
  const [copyState, setCopyState] = useState("idle"); // idle | copied
  const [exportState, setExportState] = useState("idle"); // idle | exported
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const exportMenuRef = useRef(null);

  useEffect(() => {
    if (!exportMenuOpen) return undefined;

    function handlePointerDown(event) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) {
        setExportMenuOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setExportMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [exportMenuOpen]);

  async function handleGenerate() {
    setStatus("loading");
    setErrorMessage("");
    setGenerationError(null);
    setExportMenuOpen(false);
    try {
      const cards = await generateFlashcards(documentId);
      setFlashcards(cards);
      // See SummaryPanel's onGenerated call for why this is needed:
      // keeps StudyPage's cachedContent (the single source of truth
      // panels remount from on tab switch) in sync with what was just
      // generated.
      onGenerated?.(cards);
      setStatus("idle");
    } catch (error) {
      setStatus("error");
      setErrorMessage(error.message);
      setGenerationError(error);
    }
  }

  function toggleFlip(cardId) {
    setFlippedIds((previous) => {
      const next = new Set(previous);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }

  async function handleCopy() {
    if (flashcards.length === 0) return;
    try {
      await navigator.clipboard.writeText(flashcardsToText(flashcards));
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      // Clipboard access can fail (permissions, insecure context); no
      // crash, just stays in its normal state.
    }
  }

  function buildExportStem() {
    if (!documentTitle) return "flashcards";
    const cleanTitle = documentTitle.replace(/\.[a-z][a-z0-9]{0,5}$/i, "");
    return cleanTitle ? `${cleanTitle}-flashcards` : "flashcards";
  }

  function triggerExportFeedback() {
    setExportMenuOpen(false);
    setExportState("exported");
    setTimeout(() => setExportState("idle"), 2000);
  }

  function handleExportAnki() {
    if (flashcards.length === 0) return;
    downloadTextFile(
      sanitizeExportFilename(buildExportStem(), "flashcards", "tsv"),
      flashcardsToAnkiTsv(flashcards, { documentTitle }),
      "text/tab-separated-values;charset=utf-8"
    );
    triggerExportFeedback();
  }

  function handleExportCsv() {
    if (flashcards.length === 0) return;
    downloadTextFile(
      sanitizeExportFilename(buildExportStem(), "flashcards", "csv"),
      flashcardsToCsv(flashcards),
      "text/csv;charset=utf-8"
    );
    triggerExportFeedback();
  }

  function handleExportMarkdown() {
    if (flashcards.length === 0) return;
    downloadTextFile(
      sanitizeExportFilename(buildExportStem(), "flashcards", "md"),
      flashcardsToMarkdown(flashcards),
      "text/markdown;charset=utf-8"
    );
    triggerExportFeedback();
  }

  const isLoading = status === "loading";

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-surface p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">Flashcards</h2>
        <div className="flex flex-wrap items-center gap-2">
          {flashcards.length > 0 && (
            <>
              <button onClick={handleCopy} disabled={isLoading} className={SECONDARY_BUTTON_CLASSES}>
                {copyState === "copied" ? "Copied!" : "Copy"}
              </button>
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((open) => !open)}
                  disabled={isLoading}
                  aria-haspopup="menu"
                  aria-expanded={exportMenuOpen}
                  className={`${SECONDARY_BUTTON_CLASSES} inline-flex items-center gap-1.5`}
                >
                  <span>{exportState === "exported" ? "Exported!" : "Export"}</span>
                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    className={`h-3.5 w-3.5 transition-transform ${exportMenuOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 8l4 4 4-4" />
                  </svg>
                </button>
                {exportMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Export flashcards formats"
                    className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-slate-200 bg-surface py-1 shadow-lg"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportAnki}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:bg-surface-subtle focus-visible:outline-none"
                    >
                      <span>Anki Deck (.tsv)</span>
                      <span className="font-mono text-[10px] text-slate-400">TSV</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportCsv}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:bg-surface-subtle focus-visible:outline-none"
                    >
                      <span>CSV (.csv)</span>
                      <span className="font-mono text-[10px] text-slate-400">CSV</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportMarkdown}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:bg-surface-subtle focus-visible:outline-none"
                    >
                      <span>Markdown (.md)</span>
                      <span className="font-mono text-[10px] text-slate-400">MD</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          <button
            onClick={handleGenerate}
            disabled={isLoading}
            className="inline-flex items-center gap-2 rounded-md bg-accent-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset disabled:opacity-40"
          >
            {isLoading && (
              <span
                className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden="true"
              />
            )}
            {isLoading ? "Generating..." : "Generate flashcards"}
          </button>
        </div>
      </div>

      {status === "idle" && flashcards.length === 0 && (
        <p className="text-sm text-slate-500">
          Create a set of flashcards to test yourself on this document's key concepts.
        </p>
      )}

      {status === "error" && isGuestLimitError(generationError) && <GuestLimitNotice error={generationError} />}
      {status === "error" && !isGuestLimitError(generationError) && (
        <p className="text-sm text-red-600">{errorMessage}</p>
      )}

      {flashcards.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {flashcards.map((card) => {
            const isFlipped = flippedIds.has(card.id);
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => toggleFlip(card.id)}
                disabled={isLoading}
                className={`text-left rounded-xl border p-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-40 ${
                  isFlipped
                    ? "border-accent-400/80 bg-accent-50/70"
                    : "border-slate-200/80 bg-surface-subtle/40 hover:border-accent-300 hover:bg-accent-50/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-medium uppercase tracking-wide text-accent-700">
                    {isFlipped ? "Answer" : "Question"}
                  </p>
                  <span className="text-[10px] text-slate-400">Tap to flip</span>
                </div>
                <p className="mt-1 text-sm text-slate-800">
                  {isFlipped ? card.answer : card.question}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default FlashcardsPanel;
