import { useEffect, useRef, useState } from "react";
import { createRevisionSession, getRevisionSession } from "../api/revision.js";
import RevisionActiveRunner from "../components/RevisionActiveRunner.jsx";
import RevisionHistoryView from "../components/RevisionHistoryView.jsx";
import RevisionResultsView from "../components/RevisionResultsView.jsx";
import RevisionSetup from "../components/RevisionSetup.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { hydrateDocumentIds } from "../utils/documentHydration.js";
import {
  consumePendingRevisionLaunch,
  getIdentityScope,
  validateHydratedDocumentsForLaunch,
} from "../utils/progressState.js";
import {
  consumePendingRevisionResume,
  createInitialSetupState,
  prepareRetakeSetup,
} from "../utils/revisionState.js";
import { createRevisionHandoffController } from "../utils/revisionHandoff.js";

/**
 * Top-level page for Revision Experience 2.0 (V3 Milestone 4 Phase 4).
 *
 * Coordinates:
 * 1. Revision Setup (New Session / Retake / Recommendation launch)
 * 2. Revision Session History
 * 3. Active Session Runner (New or Resumed)
 * 4. Completed Session Results Review
 */
function RevisionPage() {
  const { identity, status: authStatus } = useAuth();
  const [viewMode, setViewMode] = useState("launcher"); // "launcher" | "history" | "runner" | "results"
  const [activeSession, setActiveSession] = useState(null);
  const [reviewingSession, setReviewingSession] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [creationError, setCreationError] = useState(null);
  const [hydrationError, setHydrationError] = useState(null);
  const [isResuming, setIsResuming] = useState(false);
  const [resumeError, setResumeError] = useState(null);

  // Setup form state preserved at page level across launcher <-> history view switches
  const [setupState, setSetupState] = useState(() => createInitialSetupState());
  const [selectedDocuments, setSelectedDocuments] = useState([]);

  // StrictMode-safe lifecycle controller for pending Revision resume and launch handoffs
  const handoffControllerRef = useRef(null);
  if (!handoffControllerRef.current) {
    handoffControllerRef.current = createRevisionHandoffController({
      getRevisionSession,
      hydrateDocumentIds,
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        setIsResuming(true);
        setResumeError(null);
      },
      onResumeSuccess: (session) => {
        if (session && session.status === "in_progress") {
          handleResumeSession(session);
        } else if (session && session.status === "completed") {
          handleReviewSession(session);
        } else {
          setViewMode("history");
        }
      },
      onResumeError: (message) => {
        setResumeError(message || "Could not resume the revision session.");
        setViewMode("history");
      },
      onResumeEnd: () => {
        setIsResuming(false);
      },
      onLaunchApplySetup: (pendingLaunch) => {
        setViewMode("launcher");
        setHydrationError(null);
        setSetupState((prev) => ({
          ...prev,
          mode: pendingLaunch.mode || prev.mode,
          difficulty: pendingLaunch.difficulty || prev.difficulty,
          questionCount: pendingLaunch.question_count || prev.questionCount,
          questionType: pendingLaunch.question_type || prev.questionType,
          topicFocus: pendingLaunch.topic_focus || "",
        }));
      },
      onLaunchHydrateResult: (validation) => {
        if (validation.isValid) {
          setSelectedDocuments(validation.validDocs);
          setHydrationError(null);
        } else {
          // Strictly reject partial sets or missing/unready docs; zero silent drops
          setSelectedDocuments([]);
          setHydrationError(validation.reason || "One or more recommended documents are unavailable.");
        }
      },
      onLaunchHydrateError: (err) => {
        setSelectedDocuments([]);
        setHydrationError(err?.message || "Failed to load recommended documents.");
      },
    });
  }

  // Cleanup active handoffs on unmount (preserves unsettled tokens in controller for StrictMode remount)
  useEffect(() => {
    const controller = handoffControllerRef.current;
    return () => {
      controller.cleanup();
    };
  }, []);

  // Consume pending revision resume or launch when identity is verified
  useEffect(() => {
    if (authStatus === "loading" || !identity) {
      // Identity is temporarily unresolved: do not consume or discard prematurely!
      return;
    }

    const currentScope = getIdentityScope(identity);
    if (!currentScope) {
      return;
    }

    handoffControllerRef.current.sync({
      currentScope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => {
        const pendingLaunch = consumePendingRevisionLaunch(identity);
        return pendingLaunch;
      },
    });
  }, [identity, authStatus]);

  async function handleStartSession(payload) {
    setIsCreating(true);
    setCreationError(null);

    try {
      const session = await createRevisionSession(payload);
      setActiveSession(session);
      setViewMode("runner");
      // Reset setup state for subsequent new sessions
      setSetupState(createInitialSetupState());
      setSelectedDocuments([]);
    } catch (error) {
      setCreationError(error);
    } finally {
      setIsCreating(false);
    }
  }

  function handleResumeSession(sessionDetail) {
    // Resume in-progress session: restore persisted questions and attempts without regeneration
    setActiveSession(sessionDetail);
    setReviewingSession(null);
    setViewMode("runner");
  }

  function handleReviewSession(sessionDetail) {
    // Review completed session
    setReviewingSession(sessionDetail);
    setViewMode("results");
  }

  async function handleRetakeSession(sessionDetail) {
    // Retake creates a brand new session using the original configuration without mutating the completed session
    const setupConfig = prepareRetakeSetup(sessionDetail);
    setSetupState(setupConfig);

    // Hydrate existing documents; deleted documents will be automatically omitted
    if (Array.isArray(sessionDetail.document_ids) && sessionDetail.document_ids.length > 0) {
      const docs = await hydrateDocumentIds(sessionDetail.document_ids);
      setSelectedDocuments(docs);
    } else {
      setSelectedDocuments([]);
    }

    setActiveSession(null);
    setReviewingSession(null);
    setViewMode("launcher");
  }

  function handleExitToHistory() {
    setActiveSession(null);
    setReviewingSession(null);
    setViewMode("history");
  }

  function handleExitToLauncher() {
    setActiveSession(null);
    setReviewingSession(null);
    setViewMode("launcher");
  }

  const showSubNav = viewMode === "launcher" || viewMode === "history";

  return (
    <main aria-label="Revision" className="min-w-0 flex-1 min-h-0 overflow-y-auto bg-slate-50/50 py-6">
      {/* Resuming loader indicator */}
      {isResuming ? (
        <div
          data-testid="revision-resuming-indicator"
          className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-16 flex flex-col items-center justify-center text-center"
          aria-live="polite"
        >
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-600 border-t-transparent" />
          <p className="mt-3 text-sm font-semibold text-slate-800">Resuming revision session...</p>
          <p className="mt-1 text-xs text-slate-400">Restoring your questions and answers</p>
        </div>
      ) : (
        <>
          {/* Resume error alert banner */}
          {resumeError && (
            <div
              role="alert"
              className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 mb-6"
            >
              <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 shadow-2xs">
                <span>{resumeError}</span>
                <button
                  type="button"
                  onClick={() => setResumeError(null)}
                  className="ml-2 font-semibold text-rose-700 hover:text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded px-1"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Sub-Navigation between New Session and History */}
          {showSubNav && (
            <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 mb-6">
              <div className="inline-flex rounded-lg border border-slate-200 bg-surface p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setViewMode("launcher")}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                    viewMode === "launcher"
                      ? "bg-accent-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  New Revision
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("history")}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                    viewMode === "history"
                      ? "bg-accent-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Session History
                </button>
              </div>
            </div>
          )}

          {/* View router */}
          {viewMode === "runner" && activeSession && (
            <RevisionActiveRunner
              session={activeSession}
              onExit={handleExitToHistory}
              onReview={(completedSession) => handleReviewSession(completedSession)}
            />
          )}

          {viewMode === "results" && reviewingSession && (
            <RevisionResultsView
              session={reviewingSession}
              onBackToHistory={handleExitToHistory}
              onRetake={(session) => handleRetakeSession(session)}
            />
          )}

          {viewMode === "history" && (
            <RevisionHistoryView
              onStartNewSession={handleExitToLauncher}
              onResumeSession={handleResumeSession}
              onReviewSession={handleReviewSession}
              onRetakeSession={handleRetakeSession}
            />
          )}

          {viewMode === "launcher" && (
            <RevisionSetup
              setupState={setupState}
              onSetupStateChange={setSetupState}
              selectedDocuments={selectedDocuments}
              onSelectedDocumentsChange={setSelectedDocuments}
              onStartSession={handleStartSession}
              isCreating={isCreating}
              creationError={creationError}
              hydrationError={hydrationError}
              onClearHydrationError={() => setHydrationError(null)}
            />
          )}
        </>
      )}
    </main>
  );
}

export default RevisionPage;
