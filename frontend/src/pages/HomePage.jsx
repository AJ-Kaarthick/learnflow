import { useEffect, useRef, useState } from "react";
import { listDocuments } from "../api/documents.js";
import {
  getProgressRecommendations,
  getProgressSummary,
  getProgressWeakTopics,
  getSpacedRepetitionSchedules,
} from "../api/progress.js";
import { getRevisionSession, listRevisionSessions } from "../api/revision.js";
import AuthPanel from "../components/AuthPanel.jsx";
import FlowMascot from "../components/FlowMascot.jsx";
import LearningPulseRibbon from "../components/LearningPulseRibbon.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { ROUTES, routeHref } from "../router/useHashRoute.js";
import {
  QUICK_ACTIONS,
  calculateOverdueReviewsCount,
  extractInProgressSession,
  formatActivityDate,
  formatGreetingTitle,
  formatInProgressSessionProgress,
  formatRecentDocumentDate,
  getCompanionState,
  getGreetingSubtitle,
  getRecommendationActionText,
  getRecommendationBadge,
  getTopRecommendations,
  getTopWeakTopics,
  isRequestCurrent,
  mergeRecentLearningActivity,
} from "../utils/homeState.js";
import { saveActiveDocumentId } from "../utils/persistence.js";
import {
  createLaunchPayloadFromRecommendation,
  createLaunchPayloadFromWeakTopic,
  formatStruggleIndex,
  formatUtcDate,
  getIdentityScope,
  savePendingRevisionLaunch,
} from "../utils/progressState.js";
import { savePendingRevisionResume } from "../utils/revisionState.js";

const RECENT_DOCUMENT_LIMIT = 6;
const DEFAULT_ACTIVITY_COUNT = 5;
const MAX_ACTIVITY_COUNT = 10;

function getDocumentExtension(filename) {
  if (!filename || typeof filename !== "string") return "DOC";
  const lastDot = filename.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === filename.length - 1) return "DOC";
  const ext = filename.slice(lastDot + 1).toUpperCase();
  if (ext === "PNG" || ext === "JPG" || ext === "JPEG" || ext === "WEBP") return "IMG";
  return ext.slice(0, 4);
}

function DocumentIcon({ className = "h-4 w-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
      <path
        d="M14.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-4.5-4.5Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14 3.5V8h4.5M8.5 12h7M8.5 15.5h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkleIcon({ className = "h-4 w-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
      <path
        d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CheckCircleIcon({ className = "h-4 w-4" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.2l2.3 2.3 4.7-4.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function WorkspaceActionIcon({ id }) {
  switch (id) {
    case "study":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H12v16H6.5A2.5 2.5 0 0 0 4 22V6.5Z" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M20 6.5A2.5 2.5 0 0 0 17.5 4H12v16h5.5a2.5 2.5 0 0 1 2.5 2V6.5Z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "revision":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
        </svg>
      );
    case "chat":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
          <path
            d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H10l-4.5 3.5V16A2.5 2.5 0 0 1 5 13.5v-7Z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "progress":
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4" aria-hidden="true">
          <path d="M4 19.5h16" strokeLinecap="round" />
          <path d="M7.5 16v-4.5M12 16V8.5M16.5 16v-6.5" strokeLinecap="round" />
        </svg>
      );
  }
}

function OnboardingStepIcon({ index }) {
  if (index === 0) {
    return <DocumentIcon className="h-4 w-4" />;
  }
  if (index === 1) {
    return <SparkleIcon className="h-4 w-4" />;
  }
  return <CheckCircleIcon className="h-4 w-4" />;
}

/**
 * LearnFlow Home Cockpit (UI Redesign Phase 2 / V3 Milestone 6).
 *
 * Asymmetric editorial cockpit featuring a scenic hero banner with dynamic Flow
 * companion guidance, inline quick-launch dock, compressed truthful empty states,
 * 12-column returning learner workspace, 2x2 Learning Pulse card, and timeline feed.
 */
function HomePage() {
  const { identity, isAuthenticated, status: authStatus } = useAuth();
  const currentScope = getIdentityScope(identity);
  const currentScopeRef = useRef(currentScope);
  currentScopeRef.current = currentScope;

  const recGenRef = useRef(0);
  const recAbortRef = useRef(null);
  const weakTopicsGenRef = useRef(0);
  const weakTopicsAbortRef = useRef(null);
  const pulseGenRef = useRef(0);
  const pulseAbortRef = useRef(null);

  const [authPanelOpen, setAuthPanelOpen] = useState(false);
  const [authPanelMode, setAuthPanelMode] = useState("signup");

  const [allDocuments, setAllDocuments] = useState([]);
  const [recentDocuments, setRecentDocuments] = useState([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState(null);

  const [allSessions, setAllSessions] = useState([]);
  const [inProgressSession, setInProgressSession] = useState(null);
  const [loadingSession, setLoadingSession] = useState(true);

  const [recommendations, setRecommendations] = useState([]);
  const [loadingRecommendations, setLoadingRecommendations] = useState(true);
  const [recommendationsError, setRecommendationsError] = useState(null);
  const [recommendationLaunchError, setRecommendationLaunchError] = useState(null);

  const [weakTopics, setWeakTopics] = useState([]);
  const [loadingWeakTopics, setLoadingWeakTopics] = useState(true);
  const [weakTopicsError, setWeakTopicsError] = useState(null);
  const [weakTopicLaunchError, setWeakTopicLaunchError] = useState(null);

  const [progressSummary, setProgressSummary] = useState(null);
  const [schedules, setSchedules] = useState(null);
  const [loadingPulse, setLoadingPulse] = useState(true);
  const [pulseError, setPulseError] = useState(null);

  const [activityExpanded, setActivityExpanded] = useState(false);

  // Load documents scoped to current identity
  useEffect(() => {
    let cancelled = false;
    setLoadingDocs(true);
    setDocsError(null);

    listDocuments({ sort: "recently_opened" })
      .then((documents) => {
        if (cancelled) return;
        const docs = documents || [];
        setAllDocuments(docs);
        setRecentDocuments(
          docs.filter((doc) => doc.last_opened_at).slice(0, RECENT_DOCUMENT_LIMIT)
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setDocsError(err?.message || "Could not load documents.");
        setAllDocuments([]);
        setRecentDocuments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDocs(false);
      });

    return () => {
      cancelled = true;
    };
  }, [identity, authStatus]);

  // Load revision sessions scoped to current identity
  useEffect(() => {
    if (authStatus === "loading") {
      return;
    }

    let cancelled = false;
    setLoadingSession(true);

    listRevisionSessions()
      .then(async (sessions) => {
        if (cancelled) return;
        setAllSessions(sessions || []);

        const candidate = extractInProgressSession(sessions);
        if (!candidate) {
          setInProgressSession(null);
          setLoadingSession(false);
          return;
        }

        // Set initial candidate with summary stats immediately
        setInProgressSession(candidate);
        setLoadingSession(false);

        // If candidate doesn't have answered questions count, fetch session detail
        if (candidate.answeredQuestions === null && candidate.id) {
          try {
            const detail = await getRevisionSession(candidate.id);
            if (!cancelled && detail) {
              const enriched = extractInProgressSession([detail]);
              if (enriched) {
                setInProgressSession(enriched);
              }
            }
          } catch {
            // Gracefully keep summary stats on detail fetch error
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAllSessions([]);
          setInProgressSession(null);
          setLoadingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [identity, authStatus]);

  // Load adaptive recommendations and weak topics scoped to current identity
  useEffect(() => {
    if (recAbortRef.current) recAbortRef.current.abort();
    if (weakTopicsAbortRef.current) weakTopicsAbortRef.current.abort();

    const nextRecGen = recGenRef.current + 1;
    recGenRef.current = nextRecGen;
    const nextWeakGen = weakTopicsGenRef.current + 1;
    weakTopicsGenRef.current = nextWeakGen;

    // Immediately isolate state across identities: clear previous data & errors
    setRecommendations([]);
    setRecommendationsError(null);
    setRecommendationLaunchError(null);
    setWeakTopics([]);
    setWeakTopicsError(null);
    setWeakTopicLaunchError(null);

    if (authStatus === "loading" || !currentScope) {
      setLoadingRecommendations(true);
      setLoadingWeakTopics(true);
      return;
    }

    setLoadingRecommendations(true);
    setLoadingWeakTopics(true);

    const recController = new AbortController();
    recAbortRef.current = recController;
    const weakController = new AbortController();
    weakTopicsAbortRef.current = weakController;

    const boundScope = currentScope;

    // 1. Fetch top recommendations
    getProgressRecommendations({ limit: 2, signal: recController.signal })
      .then((data) => {
        if (isRequestCurrent(nextRecGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setRecommendations(getTopRecommendations(data, 2));
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextRecGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setRecommendationsError(err?.message || "Could not load recommendations.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextRecGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setLoadingRecommendations(false);
        }
      });

    // 2. Fetch detected weak topics
    getProgressWeakTopics({ signal: weakController.signal })
      .then((data) => {
        if (isRequestCurrent(nextWeakGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setWeakTopics(getTopWeakTopics(data, 2));
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextWeakGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setWeakTopicsError(err?.message || "Could not load weak topics.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextWeakGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setLoadingWeakTopics(false);
        }
      });

    return () => {
      recController.abort();
      weakController.abort();
    };
  }, [currentScope, authStatus]);

  // Load learning pulse metrics (summary and spaced repetition schedules) scoped to current identity
  useEffect(() => {
    if (pulseAbortRef.current) pulseAbortRef.current.abort();

    const nextPulseGen = pulseGenRef.current + 1;
    pulseGenRef.current = nextPulseGen;

    // Immediately isolate state across identities: clear previous data & errors
    setProgressSummary(null);
    setSchedules(null);
    setPulseError(null);

    if (authStatus === "loading" || !currentScope) {
      setLoadingPulse(true);
      return;
    }

    setLoadingPulse(true);

    const pulseController = new AbortController();
    pulseAbortRef.current = pulseController;
    const boundScope = currentScope;

    Promise.all([
      getProgressSummary({ signal: pulseController.signal }),
      getSpacedRepetitionSchedules({ includeUnreviewedActive: true, signal: pulseController.signal }),
    ])
      .then(([summaryData, schedulesData]) => {
        if (isRequestCurrent(nextPulseGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setProgressSummary(summaryData);
          setSchedules(schedulesData);
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextPulseGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setPulseError(err?.message || "Could not load learning pulse.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextPulseGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setLoadingPulse(false);
        }
      });

    return () => {
      pulseController.abort();
    };
  }, [currentScope, authStatus]);

  function retryRecommendations() {
    if (authStatus === "loading" || !currentScope) {
      return;
    }
    if (recAbortRef.current) {
      recAbortRef.current.abort();
    }
    const nextGen = recGenRef.current + 1;
    recGenRef.current = nextGen;
    const boundScope = currentScope;

    setLoadingRecommendations(true);
    setRecommendationsError(null);
    setRecommendationLaunchError(null);

    const controller = new AbortController();
    recAbortRef.current = controller;

    getProgressRecommendations({ limit: 2, signal: controller.signal })
      .then((data) => {
        if (isRequestCurrent(nextGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setRecommendations(getTopRecommendations(data, 2));
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setRecommendationsError(err?.message || "Could not load recommendations.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextGen, boundScope, recGenRef.current, currentScopeRef.current)) {
          setLoadingRecommendations(false);
        }
      });
  }

  function retryWeakTopics() {
    if (authStatus === "loading" || !currentScope) {
      return;
    }
    if (weakTopicsAbortRef.current) {
      weakTopicsAbortRef.current.abort();
    }
    const nextGen = weakTopicsGenRef.current + 1;
    weakTopicsGenRef.current = nextGen;
    const boundScope = currentScope;

    setLoadingWeakTopics(true);
    setWeakTopicsError(null);
    setWeakTopicLaunchError(null);

    const controller = new AbortController();
    weakTopicsAbortRef.current = controller;

    getProgressWeakTopics({ signal: controller.signal })
      .then((data) => {
        if (isRequestCurrent(nextGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setWeakTopics(getTopWeakTopics(data, 2));
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setWeakTopicsError(err?.message || "Could not load weak topics.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextGen, boundScope, weakTopicsGenRef.current, currentScopeRef.current)) {
          setLoadingWeakTopics(false);
        }
      });
  }

  function retryPulse() {
    if (authStatus === "loading" || !currentScope) {
      return;
    }
    if (pulseAbortRef.current) {
      pulseAbortRef.current.abort();
    }
    const nextGen = pulseGenRef.current + 1;
    pulseGenRef.current = nextGen;
    const boundScope = currentScope;

    setLoadingPulse(true);
    setPulseError(null);

    const controller = new AbortController();
    pulseAbortRef.current = controller;

    Promise.all([
      getProgressSummary({ signal: controller.signal }),
      getSpacedRepetitionSchedules({ includeUnreviewedActive: true, signal: controller.signal }),
    ])
      .then(([summaryData, schedulesData]) => {
        if (isRequestCurrent(nextGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setProgressSummary(summaryData);
          setSchedules(schedulesData);
        }
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        if (isRequestCurrent(nextGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setPulseError(err?.message || "Could not load learning pulse.");
        }
      })
      .finally(() => {
        if (isRequestCurrent(nextGen, boundScope, pulseGenRef.current, currentScopeRef.current)) {
          setLoadingPulse(false);
        }
      });
  }

  function handleContinueStudying(doc) {
    if (doc?.id) {
      saveActiveDocumentId(doc.id);
    }
  }

  function handleResumeSession(sessionId) {
    savePendingRevisionResume(sessionId, identity);
  }

  function handleLaunchRecommendation(rec) {
    setRecommendationLaunchError(null);
    if (!rec || !rec.isActionable || rec.isArchived) {
      setRecommendationLaunchError(
        rec?.isArchived
          ? "This document is archived and cannot be launched."
          : "This recommendation is not currently available for revision."
      );
      return;
    }
    const payload = createLaunchPayloadFromRecommendation(rec);
    if (!payload) {
      setRecommendationLaunchError("Unable to prepare revision session from recommendation. Invalid configuration.");
      return;
    }
    const success = savePendingRevisionLaunch(payload, identity);
    if (success) {
      window.location.hash = routeHref(ROUTES.REVISION);
    } else {
      setRecommendationLaunchError("Could not save launch configuration. Please try again.");
    }
  }

  function handleLaunchWeakTopic(topic) {
    setWeakTopicLaunchError(null);
    if (!topic || !topic.isActionable || topic.isArchived || (!topic.documentId && !topic.document_id)) {
      setWeakTopicLaunchError(
        topic?.isArchived
          ? "This document is archived and cannot be launched."
          : "This weak topic is not currently available for revision."
      );
      return;
    }
    const payload = createLaunchPayloadFromWeakTopic({
      document_id: topic.documentId || topic.document_id,
      topic_display: topic.topicDisplay || topic.topic_display,
      topic_key: topic.topicKey || topic.topic_key,
    });
    if (!payload) {
      setWeakTopicLaunchError("Unable to prepare revision session from weak topic. Invalid configuration.");
      return;
    }
    const success = savePendingRevisionLaunch(payload, identity);
    if (success) {
      window.location.hash = routeHref(ROUTES.REVISION);
    } else {
      setWeakTopicLaunchError("Could not save launch configuration. Please try again.");
    }
  }

  const recentActivity = mergeRecentLearningActivity({
    documents: allDocuments,
    sessions: allSessions,
    limit: MAX_ACTIVITY_COUNT,
  });
  const visibleActivity = activityExpanded
    ? recentActivity
    : recentActivity.slice(0, DEFAULT_ACTIVITY_COUNT);

  const totalDocumentsCount = allDocuments.length;
  const isFirstRun = !loadingDocs && !docsError && totalDocumentsCount === 0;

  const overdueReviewsCount = calculateOverdueReviewsCount(schedules) ?? 0;
  const completedSessionsCount =
    typeof progressSummary?.total_completed_sessions === "number"
      ? progressSummary.total_completed_sessions
      : 0;
  const companion = getCompanionState({
    isFirstRun,
    inProgressSession,
    recommendationsCount: recommendations.length,
    overdueReviewsCount,
    completedSessionsCount,
  });

  const onboardingSteps = [
    {
      num: "01",
      title: "Upload a document",
      description: "Add lecture slides, PDF notes, research papers, or syllabus documents.",
    },
    {
      num: "02",
      title: "Study & generate",
      description: "Read with instant summaries, key terms, AI flashcards, and concept maps.",
    },
    {
      num: "03",
      title: "Test knowledge",
      description: "Practice with adaptive revision questions and track your mastery over time.",
    },
  ];

  return (
    <main aria-label="Home Dashboard" className="min-w-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Scenic Editorial Hero Banner + Flow Companion + Compact Quick-Launch Dock */}
        <header
          aria-label="Welcome"
          className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-surface shadow-sm"
        >
          {/* Subtle Scenic Topographic SVG Backdrop */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <svg
              viewBox="0 0 1200 340"
              preserveAspectRatio="xMidYMid slice"
              className="h-full w-full"
            >
              <defs>
                <radialGradient id="home-hero-glow" cx="84%" cy="18%" r="55%">
                  <stop offset="0%" stopColor="var(--color-accent-500)" stopOpacity="0.14" />
                  <stop offset="65%" stopColor="var(--color-accent-400)" stopOpacity="0.05" />
                  <stop offset="100%" stopColor="var(--color-accent-500)" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="1200" height="340" fill="url(#home-hero-glow)" />
              <path
                d="M0 250 C260 195 470 300 760 225 C955 175 1090 195 1200 155 L1200 340 L0 340 Z"
                fill="var(--color-accent-500)"
                fillOpacity="0.05"
              />
              <path
                d="M0 295 C300 245 580 325 890 255 C1040 220 1130 235 1200 205 L1200 340 L0 340 Z"
                fill="var(--color-accent-400)"
                fillOpacity="0.06"
              />
            </svg>
          </div>

          <div className="relative space-y-5 p-6 sm:p-7">
            {/* Hero Top Row */}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1.5 min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-200/80 bg-accent-50 px-2.5 py-0.5 text-[11px] font-semibold text-accent-700">
                  <SparkleIcon className="h-3 w-3" />
                  <span>Personal Study Cockpit</span>
                </span>
                <h1 className="lf-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  {formatGreetingTitle(identity)}
                </h1>
                <p className="text-sm text-slate-600 max-w-2xl">
                  {getGreetingSubtitle(identity)}
                </p>
              </div>

              {/* Dynamic Flow Companion Card */}
              <div className="flex max-w-md items-center gap-3.5 rounded-xl border border-slate-200/70 bg-surface-elevated/80 px-4 py-3 shadow-2xs backdrop-blur-xs">
                <FlowMascot mood={companion.mood} size="sm" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-accent-700">
                    {companion.eyebrow}
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600">
                    {companion.message}
                  </p>
                </div>
              </div>
            </div>

            {/* Inline Guest Strip (only when unauthenticated) */}
            {!isAuthenticated && authStatus !== "loading" && (
              <aside
                role="region"
                aria-label="Guest Session Information"
                className="flex flex-col gap-3 rounded-xl border border-accent-200/80 bg-accent-50/70 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-accent-900">
                    Exploring as a guest
                  </p>
                  <p className="text-xs text-accent-700">
                    Your uploaded documents, revision sessions, and progress are saved in this browser. Create a free account anytime to secure your learning history across devices.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthPanelMode("signup");
                      setAuthPanelOpen(true);
                    }}
                    className="rounded-lg bg-accent-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    Create Account
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthPanelMode("signin");
                      setAuthPanelOpen(true);
                    }}
                    className="rounded-lg border border-accent-300 bg-surface px-3 py-1.5 text-xs font-medium text-accent-700 transition-colors hover:bg-accent-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    Sign In
                  </button>
                </div>
              </aside>
            )}

            {/* Compact Quick-Launch Dock */}
            <section
              aria-label="Workspace Quick Actions"
              className="grid grid-cols-1 gap-2.5 border-t border-slate-200/60 pt-4 sm:grid-cols-2 lg:grid-cols-4"
            >
              {QUICK_ACTIONS.map((action) => (
                <a
                  key={action.id}
                  href={routeHref(action.route)}
                  aria-label={action.ariaLabel}
                  className="group flex items-center gap-3 rounded-xl border border-slate-200/75 bg-surface-subtle/40 px-3.5 py-2.5 transition-all hover:border-accent-300 hover:bg-surface-elevated hover:shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-200/70 bg-accent-50 text-accent-700 transition-colors group-hover:bg-accent-600 group-hover:text-white">
                    <WorkspaceActionIcon id={action.id} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-sm font-semibold text-slate-900 group-hover:text-accent-700">
                        {action.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium text-slate-500 border border-slate-200/70">
                        {action.badge}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-slate-500" title={action.description}>
                      {action.description}
                    </p>
                  </div>
                </a>
              ))}
            </section>
          </div>
        </header>

        {/* Guided Onboarding for First-Run Learner (0 documents) vs Asymmetric 12-Column Cockpit */}
        {isFirstRun ? (
          <section
            aria-label="First-Run Onboarding"
            data-testid="first-run-onboarding"
            className="rounded-2xl border border-slate-200/80 bg-surface p-6 shadow-sm sm:p-8 space-y-6"
          >
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-accent-200 bg-accent-100 px-3 py-1 text-xs font-semibold text-accent-800">
                <SparkleIcon className="h-3.5 w-3.5" />
                <span>Welcome Guide</span>
              </div>
              <h2 className="lf-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Get started with LearnFlow
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
                Follow these 3 simple steps to transform your lecture notes, textbooks, and study materials into AI-grounded interactive learning sessions.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {onboardingSteps.map((step, index) => (
                <div
                  key={step.num}
                  className="rounded-xl border border-slate-200/70 bg-surface-subtle/60 p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-accent-600 font-mono text-xs font-bold text-white">
                      {step.num}
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/80 bg-surface text-accent-700">
                      <OnboardingStepIcon index={index} />
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900">{step.title}</h3>
                    <p className="text-xs leading-relaxed text-slate-500">
                      {step.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <a
                href={routeHref(ROUTES.STUDY)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent-600 px-5 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                <span>Upload First Document</span>
                <span aria-hidden="true">→</span>
              </a>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span>Supports:</span>
                {["PDF", "DOCX", "PPTX", "Images / OCR"].map((fmt) => (
                  <span
                    key={fmt}
                    className="rounded-md border border-slate-200/80 bg-surface-subtle/70 px-2 py-0.5 text-slate-600"
                  >
                    {fmt}
                  </span>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Primary Workspace Column */}
            <div className="space-y-6 lg:col-span-8">
              {/* In-Progress Revision Spotlight */}
              {inProgressSession && (
                <section aria-label="In-Progress Revision" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
                      Continue revision
                    </h2>
                    <span className="text-xs font-medium text-amber-700">Active session</span>
                  </div>

                  <div
                    data-testid="in-progress-revision-card"
                    className="relative overflow-hidden rounded-2xl border border-amber-500/35 bg-surface p-5 shadow-sm transition-all hover:border-amber-500/60"
                  >
                    <div
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-1 bg-amber-500"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-amber-500/10 blur-2xl"
                    />

                    <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-600 animate-pulse" />
                            In Progress
                          </span>
                          {inProgressSession.difficulty && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600">
                              {inProgressSession.difficulty}
                            </span>
                          )}
                          {inProgressSession.mode && (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-600">
                              {inProgressSession.mode}
                            </span>
                          )}
                        </div>

                        <h3 className="truncate text-base font-semibold text-slate-900">
                          {inProgressSession.title}
                        </h3>

                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span>{formatInProgressSessionProgress(inProgressSession)}</span>
                          {inProgressSession.progressPercentage !== null && (
                            <span className="font-mono font-medium text-slate-700">
                              ({inProgressSession.progressPercentage}%)
                            </span>
                          )}
                        </div>

                        {inProgressSession.progressPercentage !== null && (
                          <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-200/80">
                            <div
                              className="h-full rounded-full bg-amber-600 transition-all duration-300"
                              style={{
                                width: `${Math.max(0, Math.min(100, inProgressSession.progressPercentage))}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center">
                        <a
                          href={routeHref(ROUTES.REVISION)}
                          onClick={() => handleResumeSession(inProgressSession.id)}
                          aria-label={`Resume revision session: ${inProgressSession.title}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2"
                        >
                          <span>Resume Session</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* Action Center: Adaptive Recommendations */}
              <section aria-label="Action Center" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
                    Recommended next steps
                  </h2>
                  <a
                    href={routeHref(ROUTES.PROGRESS)}
                    className="text-xs font-medium text-accent-700 transition-colors hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
                  >
                    View progress analytics →
                  </a>
                </div>

                {recommendationLaunchError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
                  >
                    <span>{recommendationLaunchError}</span>
                    <button
                      type="button"
                      onClick={() => setRecommendationLaunchError(null)}
                      aria-label="Dismiss launch error"
                      className="ml-3 shrink-0 rounded bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-200"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {recommendationsError ? (
                  <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                    <span>{recommendationsError}</span>
                    <button
                      type="button"
                      onClick={retryRecommendations}
                      className="rounded bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-200"
                    >
                      Retry
                    </button>
                  </div>
                ) : loadingRecommendations ? (
                  <div className="rounded-xl border border-slate-200/80 bg-surface px-4 py-4 text-xs text-slate-400">
                    <div className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-accent-600 border-t-transparent align-middle" />
                    Loading recommendations...
                  </div>
                ) : recommendations.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-surface-subtle/40 px-4 py-3 text-xs">
                    <div className="flex items-center gap-2.5 text-slate-600">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                        <CheckCircleIcon className="h-3.5 w-3.5" />
                      </span>
                      <span>No active revision recommendations. You are all caught up!</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`grid gap-4 ${
                      recommendations.length === 1 ? "grid-cols-1" : "sm:grid-cols-2"
                    }`}
                  >
                    {recommendations.map((rec) => {
                      const badge = getRecommendationBadge(rec.type);
                      const actionText = getRecommendationActionText(rec);
                      const isActionable = rec.isActionable && !rec.isArchived;

                      return (
                        <div
                          key={rec.id}
                          data-testid="recommendation-card"
                          className={`flex flex-col justify-between rounded-2xl border p-5 transition-all ${
                            isActionable
                              ? "border-slate-200/80 bg-surface shadow-xs hover:border-slate-300"
                              : "border-slate-200/60 bg-surface-subtle/40 opacity-75"
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.badgeClasses}`}
                              >
                                {badge.label}
                              </span>
                              {rec.dueDate && (
                                <span className="text-[11px] font-medium text-slate-400">
                                  Due {formatUtcDate(rec.dueDate)}
                                </span>
                              )}
                            </div>

                            <h3 className="text-sm font-semibold leading-snug text-slate-900">
                              {rec.title}
                            </h3>

                            <p className="text-xs leading-relaxed text-slate-500">
                              {rec.reason}
                            </p>

                            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-500">
                              <span
                                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md border border-slate-200/70 bg-surface-subtle/60 px-2 py-0.5 font-medium text-slate-700"
                                title={rec.documentTitle}
                              >
                                <DocumentIcon className="h-3 w-3 shrink-0 text-slate-400" />
                                <span className="truncate">{rec.documentTitle}</span>
                              </span>
                              {rec.topicFocus && (
                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
                                  Focus: {rec.topicFocus}
                                </span>
                              )}
                              {rec.struggleIndex !== null && (
                                <span className="font-medium text-rose-600">
                                  Struggle: {formatStruggleIndex(rec.struggleIndex)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
                            <button
                              type="button"
                              onClick={() => handleLaunchRecommendation(rec)}
                              disabled={!isActionable}
                              aria-label={`Launch revision for recommendation: ${rec.title}`}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                                isActionable
                                  ? "bg-accent-600 text-white hover:bg-accent-700"
                                  : "cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400"
                              }`}
                            >
                              <span>{actionText}</span>
                              {isActionable && <span aria-hidden="true">→</span>}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Focus Areas: Weak Topics */}
              <section aria-label="Weak Topics" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
                    Focus areas
                  </h2>
                  <span className="text-xs text-slate-400">High-need topics</span>
                </div>

                {weakTopicLaunchError && (
                  <div
                    role="alert"
                    className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
                  >
                    <span>{weakTopicLaunchError}</span>
                    <button
                      type="button"
                      onClick={() => setWeakTopicLaunchError(null)}
                      aria-label="Dismiss weak topic launch error"
                      className="ml-3 shrink-0 rounded bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-200"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {weakTopicsError ? (
                  <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
                    <span>{weakTopicsError}</span>
                    <button
                      type="button"
                      onClick={retryWeakTopics}
                      className="rounded bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800 hover:bg-red-200"
                    >
                      Retry
                    </button>
                  </div>
                ) : loadingWeakTopics ? (
                  <div className="rounded-xl border border-slate-200/80 bg-surface px-4 py-4 text-xs text-slate-400">
                    <div className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-accent-600 border-t-transparent align-middle" />
                    Loading focus areas...
                  </div>
                ) : weakTopics.length === 0 ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200/70 bg-surface-subtle/40 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                        <CheckCircleIcon className="h-3.5 w-3.5" />
                      </span>
                      <div>
                        <p className="font-semibold text-slate-800">No practice-ready weak topics right now.</p>
                        <p className="text-slate-500">
                          Review your complete topic history and learning insights in{" "}
                          <a
                            href={routeHref(ROUTES.PROGRESS)}
                            className="font-medium text-accent-700 underline hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-xs"
                          >
                            Progress
                          </a>
                          .
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {weakTopics.map((wt) => {
                      const isActionable = wt.isActionable && !wt.isArchived;
                      const masteryPercent =
                        wt.masteryScore !== null
                          ? Math.max(0, Math.min(100, Math.round(wt.masteryScore * 100)))
                          : wt.struggleIndex !== null
                          ? Math.max(8, Math.min(100, Math.round(100 - wt.struggleIndex * 10)))
                          : null;

                      return (
                        <div
                          key={`${wt.documentId || "archived"}:${wt.topicKey}`}
                          data-testid="weak-topic-card"
                          className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-surface p-4 shadow-2xs"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                Needs Practice
                              </span>
                              {wt.struggleIndex !== null && (
                                <span className="text-[10px] font-medium text-rose-600">
                                  Struggle: {formatStruggleIndex(wt.struggleIndex)}
                                </span>
                              )}
                            </div>

                            <h3 className="truncate text-sm font-semibold text-slate-900" title={wt.topicDisplay}>
                              {wt.topicDisplay}
                            </h3>

                            <p
                              className="inline-flex max-w-full items-center gap-1.5 text-xs text-slate-500"
                              title={wt.documentTitle}
                            >
                              <DocumentIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span className="truncate">{wt.documentTitle}</span>
                            </p>

                            {masteryPercent !== null && (
                              <div className="space-y-1 pt-0.5">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                                  <div
                                    className="h-full rounded-full bg-rose-500 transition-all duration-300"
                                    style={{ width: `${masteryPercent}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                            <span className="text-[11px] text-slate-400">
                              {wt.totalAttempts} {wt.totalAttempts === 1 ? "attempt" : "attempts"}
                            </span>
                            {isActionable ? (
                              <button
                                type="button"
                                onClick={() => handleLaunchWeakTopic(wt)}
                                aria-label={`Practice weak topic: ${wt.topicDisplay}`}
                                className="rounded-lg bg-accent-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                              >
                                Practice Topic →
                              </button>
                            ) : (
                              <span className="rounded border border-slate-200 bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-400">
                                {wt.isArchived ? "Archived" : "Not Ready"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Continue Studying: Horizontal Document Card Grid */}
              <section aria-label="Continue Studying" className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
                    Continue studying
                  </h2>
                  <a
                    href={routeHref(ROUTES.STUDY)}
                    className="shrink-0 text-xs font-medium text-accent-700 transition-colors hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
                  >
                    View all documents →
                  </a>
                </div>

                {loadingDocs ? (
                  <div className="rounded-xl border border-slate-200/80 bg-surface px-4 py-4 text-xs text-slate-400">
                    Loading recent documents...
                  </div>
                ) : recentDocuments.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-surface-subtle/40 px-4 py-3 text-xs">
                    <span className="text-slate-600">
                      No documents opened yet. Open a file in Study to resume it here.
                    </span>
                    <a
                      href={routeHref(ROUTES.STUDY)}
                      className="shrink-0 font-semibold text-accent-700 hover:text-accent-800"
                    >
                      Open Study →
                    </a>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {recentDocuments.map((doc) => (
                      <a
                        key={doc.id}
                        href={routeHref(ROUTES.STUDY)}
                        onClick={() => handleContinueStudying(doc)}
                        className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-surface p-4 shadow-2xs transition-all hover:border-accent-300 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-inset"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-surface-subtle/70 text-accent-700 transition-colors group-hover:border-accent-200 group-hover:bg-accent-50">
                            <DocumentIcon className="h-4 w-4" />
                          </span>
                          <span className="rounded-md border border-slate-200/80 bg-surface-subtle/60 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-slate-600">
                            {getDocumentExtension(doc.original_filename)}
                          </span>
                        </div>
                        <div className="mt-3 space-y-1 min-w-0">
                          <p
                            className="truncate text-sm font-semibold text-slate-800 group-hover:text-accent-700"
                            title={doc.original_filename}
                          >
                            {doc.original_filename}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Opened {formatRecentDocumentDate(doc.last_opened_at)}
                          </p>
                        </div>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right Metrics & Timeline Rail */}
            <div className="space-y-6 lg:col-span-4">
              {/* 2x2 Learning Pulse Stat Panel */}
              <LearningPulseRibbon
                summary={progressSummary}
                schedules={schedules}
                loading={loadingPulse}
                error={pulseError}
                onRetry={retryPulse}
              />

              {/* Recent Activity Timeline */}
              <section
                aria-label="Recent Activity"
                className="rounded-2xl border border-slate-200/80 bg-surface p-5 shadow-xs space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="lf-display text-base font-semibold tracking-tight text-slate-900">
                    Recent activity
                  </h2>
                  <a
                    href={routeHref(ROUTES.PROGRESS)}
                    className="text-xs font-medium text-accent-700 transition-colors hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded"
                  >
                    View progress feed →
                  </a>
                </div>

                {loadingDocs || loadingSession ? (
                  <div className="py-4 text-center text-xs text-slate-400">
                    <div className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-accent-600 border-t-transparent align-middle" />
                    Loading recent activity...
                  </div>
                ) : recentActivity.length === 0 ? (
                  <div className="rounded-xl border border-slate-200/70 bg-surface-subtle/40 px-4 py-3 text-xs text-slate-500">
                    No recent activity yet. Complete a revision session or open a document to see your history here.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <ul className="relative ml-2 border-l border-slate-200/80 pl-5 space-y-4">
                      {visibleActivity.map((item) => {
                        const isRevision = item.type === "revision";
                        const isStudied = item.badgeLabel === "Studied";
                        const dotClass = isRevision
                          ? "bg-emerald-500 ring-emerald-100"
                          : isStudied
                          ? "bg-accent-600 ring-accent-100"
                          : "bg-slate-400 ring-slate-100";

                        return (
                          <li key={`${item.type}-${item.id}`} className="relative">
                            <span
                              aria-hidden="true"
                              className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ${dotClass}`}
                            />
                            {isRevision ? (
                              <a
                                href={routeHref(ROUTES.REVISION)}
                                onClick={() => handleResumeSession(item.id)}
                                data-testid="recent-activity-item"
                                className="group block rounded-lg px-2 py-1 -mx-2 -my-1 transition-colors hover:bg-surface-subtle/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-slate-800 group-hover:text-accent-700">
                                    {item.title}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-slate-400">
                                    {formatActivityDate(item.timestamp)}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    {item.badgeLabel}
                                  </span>
                                  {item.score !== "--" && (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                                      {item.score}
                                    </span>
                                  )}
                                </div>
                              </a>
                            ) : (
                              <a
                                href={routeHref(ROUTES.STUDY)}
                                onClick={() => handleContinueStudying({ id: item.id })}
                                data-testid="recent-activity-item"
                                className="group block rounded-lg px-2 py-1 -mx-2 -my-1 transition-colors hover:bg-surface-subtle/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-slate-800 group-hover:text-accent-700">
                                    {item.title}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-slate-400">
                                    {formatActivityDate(item.timestamp)}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                      isStudied
                                        ? "border-accent-200 bg-accent-50 text-accent-700"
                                        : "border-slate-200 bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {item.badgeLabel}
                                  </span>
                                </div>
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {recentActivity.length > DEFAULT_ACTIVITY_COUNT && (
                      <button
                        type="button"
                        onClick={() => setActivityExpanded((prev) => !prev)}
                        className="w-full rounded-lg border border-slate-200/80 bg-surface-subtle/50 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                      >
                        {activityExpanded ? "Show less" : "Show more"}
                      </button>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* Auth Modal when triggered from guest banner */}
        {authPanelOpen && (
          <AuthPanel
            onClose={() => setAuthPanelOpen(false)}
            initialMode={authPanelMode}
          />
        )}
      </div>
    </main>
  );
}

export default HomePage;
