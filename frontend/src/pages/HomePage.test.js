import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  getRecommendationActionText,
  getTopRecommendations,
  getTopWeakTopics,
  isRequestCurrent,
} from "../utils/homeState.js";
import {
  createLaunchPayloadFromRecommendation,
  createLaunchPayloadFromWeakTopic,
  savePendingRevisionLaunch,
  consumePendingRevisionLaunch,
} from "../utils/progressState.js";
import { routeHref, ROUTES } from "../router/useHashRoute.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ---------------------------------------------------------------------------
// HomePage Component Contracts (V3 Milestone 6 Phase 1)
// ---------------------------------------------------------------------------

test("1. HomePage.jsx has accessible main container and semantic sections", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /<main[^>]*aria-label="Home Dashboard"/);
  assert.match(source, /<header[^>]*aria-label="Welcome"/);
  assert.match(source, /<section[^>]*aria-label="Workspace Quick Actions"/);
  assert.match(source, /<section[^>]*aria-label="Continue Studying"/);
});

test("2. HomePage.jsx integrates useAuth hook for identity-aware greeting", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{\s*useAuth\s*\}\s*from\s*"\.\.\/context\/AuthContext/);
  assert.match(source, /useAuth\(\)/);
  assert.match(source, /formatGreetingTitle\(identity\)/);
  assert.match(source, /getGreetingSubtitle\(identity\)/);
});

test("3. HomePage.jsx includes guest session callout with AuthPanel trigger", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  // Renders only for unauthenticated guest
  assert.match(source, /!isAuthenticated\s*&&\s*authStatus\s*!==\s*"loading"/);
  assert.match(source, /aria-label="Guest Session Information"/);
  assert.match(source, /Exploring as a guest/);

  // Provides Create Account and Sign In actions
  assert.match(source, /Create Account/);
  assert.match(source, /Sign In/);

  // Integrates AuthPanel component
  assert.match(source, /import\s*AuthPanel\s*from\s*"\.\.\/components\/AuthPanel/);
  assert.match(source, /<AuthPanel[\s\S]*?onClose=\{/);
  assert.match(source, /initialMode=\{authPanelMode\}/);
});

test("4. HomePage.jsx renders 4-way Workspace Quick Actions Grid", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*QUICK_ACTIONS[^}]*\}\s*from\s*"\.\.\/utils\/homeState/);
  assert.match(source, /QUICK_ACTIONS\.map\(/);
  assert.match(source, /routeHref\(action\.route\)/);
  assert.match(source, /action\.title/);
  assert.match(source, /action\.description/);
  assert.match(source, /action\.badge/);
  assert.match(source, /action\.ariaLabel/);
});

test("5. HomePage.jsx preserves Continue Studying recently opened documents", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{\s*listDocuments\s*\}\s*from\s*"\.\.\/api\/documents/);
  assert.match(source, /listDocuments\(\{\s*sort:\s*"recently_opened"\s*\}\)/);
  assert.match(source, /saveActiveDocumentId\(doc\.id\)/);
  assert.match(source, /formatRecentDocumentDate\(doc\.last_opened_at\)/);
  assert.match(source, /View all documents/);
});

// ---------------------------------------------------------------------------
// HomePage Component Contracts (V3 Milestone 6 Phase 2)
// ---------------------------------------------------------------------------

test("6. HomePage.jsx fetches revision sessions and integrates extractInProgressSession", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*listRevisionSessions[^}]*\}\s*from\s*"\.\.\/api\/revision/);
  assert.match(source, /import\s*\{[^}]*extractInProgressSession[^}]*\}\s*from\s*"\.\.\/utils\/homeState/);
  assert.match(source, /listRevisionSessions\(\)/);
  assert.match(source, /extractInProgressSession\(sessions\)/);
});

test("7. HomePage.jsx renders In-Progress Revision card when an active session is present", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /aria-label="In-Progress Revision"/);
  assert.match(source, /data-testid="in-progress-revision-card"/);
  assert.match(source, /inProgressSession\.title/);
  assert.match(source, /formatInProgressSessionProgress\(inProgressSession\)/);
  assert.match(source, /Resume Session/);
});

test("8. HomePage.jsx invokes savePendingRevisionResume on Resume Session click", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*savePendingRevisionResume[^}]*\}\s*from\s*"\.\.\/utils\/revisionState/);
  assert.match(source, /savePendingRevisionResume\(sessionId,\s*identity\)/);
  assert.match(source, /handleResumeSession\(inProgressSession\.id\)/);
  assert.match(source, /routeHref\(ROUTES\.REVISION\)/);
});

test("9. HomePage.jsx isolates requests across identity changes with scoped dependencies", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  // Document list and revision session effects depend on [identity, authStatus]
  assert.match(source, /},\s*\[identity,\s*authStatus\]\);/);
});

// ---------------------------------------------------------------------------
// HomePage Component Contracts (V3 Milestone 6 Phase 3)
// ---------------------------------------------------------------------------

test("10. HomePage.jsx fetches recommendations and weak topics from Progress API", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*getProgressRecommendations[^}]*\}\s*from\s*"\.\.\/api\/progress/);
  assert.match(source, /import\s*\{[^}]*getProgressWeakTopics[^}]*\}\s*from\s*"\.\.\/api\/progress/);
  assert.match(source, /getProgressRecommendations\(\{\s*limit:\s*2/);
  assert.match(source, /getProgressWeakTopics\(\{/);
});

test("11. HomePage.jsx renders Action Center with accessible landmark and recommendation cards", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /aria-label="Action Center"/);
  assert.match(source, /data-testid="recommendation-card"/);
  assert.match(source, /getRecommendationBadge\(rec\.type\)/);
  assert.match(source, /getRecommendationActionText\(rec\)/);
  assert.match(source, /handleLaunchRecommendation\(rec\)/);
  assert.match(source, /View progress analytics/);
});

test("12. HomePage.jsx renders Weak Topics section with truthful empty state and practice CTA", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /aria-label="Weak Topics"/);
  assert.match(source, /data-testid="weak-topic-card"/);
  assert.match(source, /No practice-ready weak topics right now\./);
  assert.match(source, /Review your complete topic history and learning insights in/);
  assert.match(source, /routeHref\(ROUTES\.PROGRESS\)/);
  assert.match(source, /handleLaunchWeakTopic\(wt\)/);
  assert.match(source, /Practice Topic/);
});

test("13. HomePage.jsx invokes savePendingRevisionLaunch on recommendation action click", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*savePendingRevisionLaunch[^}]*\}\s*from\s*"\.\.\/utils\/progressState/);
  assert.match(source, /import\s*\{[^}]*createLaunchPayloadFromRecommendation[^}]*\}\s*from\s*"\.\.\/utils\/progressState/);
  assert.match(source, /createLaunchPayloadFromRecommendation\(rec\)/);
  assert.match(source, /savePendingRevisionLaunch\(payload,\s*identity\)/);
  assert.match(source, /window\.location\.hash\s*=\s*routeHref\(ROUTES\.REVISION\)/);
});

test("14. HomePage.jsx invokes savePendingRevisionLaunch on weak topic practice click", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*createLaunchPayloadFromWeakTopic[^}]*\}\s*from\s*"\.\.\/utils\/progressState/);
  assert.match(source, /createLaunchPayloadFromWeakTopic\(\{/);
  assert.match(source, /topic_display:\s*topic\.topicDisplay/);
  assert.match(source, /savePendingRevisionLaunch\(payload,\s*identity\)/);
});

test("15. HomePage.jsx distinguishes actionable items from archived or unready items", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /const isActionable = rec\.isActionable && !rec\.isArchived;/);
  assert.match(source, /getRecommendationActionText\(rec\)/);
  assert.match(source, /wt\.isArchived\s*\?\s*"Archived"\s*:\s*"Not Ready"/);
});

test("16. HomePage.jsx guards retries and loads against cross-identity and stale-response races", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /const\s+currentScope\s*=\s*getIdentityScope\(identity\);/);
  assert.match(source, /recGenRef\s*=\s*useRef\(0\)/);
  assert.match(source, /recAbortRef\s*=\s*useRef\(null\)/);
  assert.match(source, /weakTopicsGenRef\s*=\s*useRef\(0\)/);
  assert.match(source, /weakTopicsAbortRef\s*=\s*useRef\(null\)/);
  assert.match(source, /isRequestCurrent/);

  // Independent retry handlers bump generation and abort prior requests
  assert.match(source, /function\s+retryRecommendations\(\)\s*\{[\s\S]*?recGenRef\.current\s*\+/);
  assert.match(source, /function\s+retryWeakTopics\(\)\s*\{[\s\S]*?weakTopicsGenRef\.current\s*\+/);
});

test("17. Simulation: outstanding retry followed by identity change cannot overwrite new identity state", async () => {
  // Simulate the HomePage async state machine and refs
  let currentScope = "guest:g-1";
  const currentScopeRef = { current: currentScope };
  const recGenRef = { current: 1 };
  const recAbortRef = { current: new AbortController() };

  let displayedRecommendations = [];
  let recommendationsError = null;
  let loadingRecommendations = false;

  // Deferred promise simulating slow network response for Identity 1 retry
  let resolveIdentity1Retry;
  const identity1Promise = new Promise((resolve) => {
    resolveIdentity1Retry = resolve;
  });

  // 1. User on Identity 1 clicks Retry Recommendations
  const retryGen = recGenRef.current + 1;
  recGenRef.current = retryGen;
  const retryScope = currentScope;
  loadingRecommendations = true;
  recommendationsError = null;

  const retryPromise = identity1Promise.then((data) => {
    if (isRequestCurrent(retryGen, retryScope, recGenRef.current, currentScopeRef.current)) {
      displayedRecommendations = data;
    }
  }).catch((err) => {
    if (isRequestCurrent(retryGen, retryScope, recGenRef.current, currentScopeRef.current)) {
      recommendationsError = err?.message;
    }
  }).finally(() => {
    if (isRequestCurrent(retryGen, retryScope, recGenRef.current, currentScopeRef.current)) {
      loadingRecommendations = false;
    }
  });

  // 2. Identity changes to "user:u-2" before Identity 1's retry resolves
  currentScope = "user:u-2";
  currentScopeRef.current = currentScope;
  recAbortRef.current?.abort();
  recGenRef.current += 1; // Invalidate all pending requests for Identity 1
  displayedRecommendations = []; // Cleared on switch
  recommendationsError = null;

  // 3. Identity 1's retry resolves with stale data
  resolveIdentity1Retry([{ id: "stale-rec", title: "Identity 1 Stale Recommendation" }]);
  await retryPromise;

  // Stale result MUST NOT overwrite Identity 2's empty/clean state!
  assert.deepEqual(displayedRecommendations, [], "Stale Identity 1 retry must not overwrite Identity 2 state");
  assert.equal(recommendationsError, null, "Stale Identity 1 error must not be set");
  assert.notEqual(displayedRecommendations[0]?.id, "stale-rec");
});

test("18. Simulation: out-of-order retries on same identity ignore older requests", async () => {
  const currentScope = "user:u-1";
  const currentScopeRef = { current: currentScope };
  const recGenRef = { current: 0 };

  let displayedRecommendations = [];

  let resolveFirstRetry;
  const firstPromise = new Promise((resolve) => {
    resolveFirstRetry = resolve;
  });

  let resolveSecondRetry;
  const secondPromise = new Promise((resolve) => {
    resolveSecondRetry = resolve;
  });

  // First retry launched (Gen 1)
  const gen1 = ++recGenRef.current;
  const p1 = firstPromise.then((data) => {
    if (isRequestCurrent(gen1, currentScope, recGenRef.current, currentScopeRef.current)) {
      displayedRecommendations = data;
    }
  });

  // Second retry launched (Gen 2)
  const gen2 = ++recGenRef.current;
  const p2 = secondPromise.then((data) => {
    if (isRequestCurrent(gen2, currentScope, recGenRef.current, currentScopeRef.current)) {
      displayedRecommendations = data;
    }
  });

  // Second retry resolves first
  resolveSecondRetry([{ id: "fast-fresh", title: "Newer Retry Data" }]);
  await p2;
  assert.equal(displayedRecommendations[0]?.id, "fast-fresh");

  // First retry resolves second (late)
  resolveFirstRetry([{ id: "slow-stale", title: "Older Retry Data" }]);
  await p1;

  // Second retry data remains in place; older retry was ignored
  assert.equal(displayedRecommendations[0]?.id, "fast-fresh");
});

// ---------------------------------------------------------------------------
// HomePage Component Contracts (V3 Milestone 6 Phase 4)
// ---------------------------------------------------------------------------

test("19. HomePage.jsx imports and integrates LearningPulseRibbon and Progress endpoints", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /import\s*LearningPulseRibbon\s*from\s*"\.\.\/components\/LearningPulseRibbon/);
  assert.match(source, /import\s*\{[^}]*getProgressSummary[^}]*\}\s*from\s*"\.\.\/api\/progress/);
  assert.match(source, /import\s*\{[^}]*getSpacedRepetitionSchedules[^}]*\}\s*from\s*"\.\.\/api\/progress/);
  assert.match(source, /<LearningPulseRibbon[\s\S]*?summary=\{progressSummary\}[\s\S]*?schedules=\{schedules\}/);
});

test("20. LearningPulseRibbon.jsx defines accessible landmark, 4 KPI cards, and deep-link", () => {
  const source = readFileSync(join(__dirname, "../components/LearningPulseRibbon.jsx"), "utf-8");

  assert.match(source, /<section[^>]*aria-label="Learning Pulse"/);
  assert.match(source, /View full analytics/);
  assert.match(source, /routeHref\(ROUTES\.PROGRESS\)/);
  assert.match(source, /data-testid="kpi-questions-attempted"/);
  assert.match(source, /data-testid="kpi-overdue-reviews"/);
  assert.match(source, /data-testid="kpi-attempt-accuracy"/);
  assert.match(source, /data-testid="kpi-completed-sessions"/);
  assert.match(source, /data-testid="learning-pulse-skeleton"/);
});

test("21. HomePage.jsx renders Recent Activity feed merging sessions and documents", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /<section[^>]*aria-label="Recent Activity"/);
  assert.match(source, /Recent activity/);
  assert.match(source, /mergeRecentLearningActivity/);
  assert.match(source, /formatActivityDate/);
  assert.match(source, /data-testid="recent-activity-item"/);
  assert.match(source, /handleResumeSession\(item\.id\)/);
  assert.match(source, /handleContinueStudying\(\{ id: item\.id \}\)/);
});

test("22. HomePage.jsx renders First-Run 3-step Onboarding Guide with Upload CTA when 0 documents", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /aria-label="First-Run Onboarding"/);
  assert.match(source, /data-testid="first-run-onboarding"/);
  assert.match(source, /Get started with LearnFlow/);
  assert.match(source, /Upload a document/);
  assert.match(source, /Study & generate/);
  assert.match(source, /Test knowledge/);
  assert.match(source, /Upload First Document/);
  assert.match(source, /routeHref\(ROUTES\.STUDY\)/);
  assert.match(source, /const isFirstRun = !loadingDocs && !docsError && totalDocumentsCount === 0;/);
});

test("23. HomePage.jsx guards Learning Pulse against cross-identity and stale-response races", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  assert.match(source, /pulseGenRef\s*=\s*useRef\(0\)/);
  assert.match(source, /pulseAbortRef\s*=\s*useRef\(null\)/);
  assert.match(source, /function\s+retryPulse\(\)\s*\{[\s\S]*?pulseGenRef\.current\s*\+/);
});

test("24. Simulation: Learning Pulse retry followed by identity switch rejects stale response", async () => {
  let currentScope = "guest:g-pulse-1";
  const currentScopeRef = { current: currentScope };
  const pulseGenRef = { current: 1 };
  const pulseAbortRef = { current: new AbortController() };

  let displayedSummary = null;
  let pulseError = null;
  let loadingPulse = false;

  let resolveIdentity1Pulse;
  const identity1Promise = new Promise((resolve) => {
    resolveIdentity1Pulse = resolve;
  });

  // 1. Identity 1 launches pulse fetch
  const pulseGen = ++pulseGenRef.current;
  const pulseScope = currentScope;
  loadingPulse = true;
  pulseError = null;

  const retryPromise = identity1Promise.then(([summary]) => {
    if (isRequestCurrent(pulseGen, pulseScope, pulseGenRef.current, currentScopeRef.current)) {
      displayedSummary = summary;
    }
  }).catch((err) => {
    if (isRequestCurrent(pulseGen, pulseScope, pulseGenRef.current, currentScopeRef.current)) {
      pulseError = err?.message;
    }
  }).finally(() => {
    if (isRequestCurrent(pulseGen, pulseScope, pulseGenRef.current, currentScopeRef.current)) {
      loadingPulse = false;
    }
  });

  // 2. Identity switches to user:u-pulse-2
  currentScope = "user:u-pulse-2";
  currentScopeRef.current = currentScope;
  pulseAbortRef.current?.abort();
  pulseGenRef.current += 1;
  displayedSummary = null;

  // 3. Stale identity 1 response resolves
  resolveIdentity1Pulse([{ total_attempted_questions: 999 }]);
  await retryPromise;

  assert.equal(displayedSummary, null, "Stale Identity 1 pulse must not overwrite Identity 2 state");
  assert.equal(pulseError, null);
});

test("20. HomePage recommendation launch handoff converts normalized getTopRecommendations result to canonical pending launch", () => {
  const rawApiRecommendations = [
    {
      id: "rec-sr-1",
      type: "spaced_review",
      priority: 1,
      title: "Review Due: Molecular Biology",
      reason: "Spaced review interval reached (streak: 2, interval: 3d).",
      document_id: "doc-bio-101",
      document_title: "Molecular Biology",
      is_archived: false,
      is_actionable: true,
      topic_focus: null,
      urgency: 1.65,
      action_payload: {
        document_ids: ["doc-bio-101"],
        mode: "practice",
        difficulty: "intermediate",
        question_count: 5,
        question_type: "multiple_choice",
        topic_focus: null,
      },
    },
  ];

  // 1. Home normalizes recommendations via getTopRecommendations
  const normalizedRecs = getTopRecommendations(rawApiRecommendations, 1);
  assert.equal(normalizedRecs.length, 1);
  const rec = normalizedRecs[0];

  // 2. Action text for spaced review is "Review Now"
  assert.equal(getRecommendationActionText(rec), "Review Now");

  // 3. createLaunchPayloadFromRecommendation extracts the canonical payload from normalized item
  const payload = createLaunchPayloadFromRecommendation(rec);
  assert.ok(payload, "Payload must be created from normalized recommendation");
  assert.deepEqual(payload.document_ids, ["doc-bio-101"]);
  assert.equal(payload.mode, "practice");
  assert.equal(payload.difficulty, "intermediate");
  assert.equal(payload.question_count, 5);
  assert.equal(payload.question_type, "multiple_choice");
  assert.equal(payload.topic_focus, null);

  // 4. Save to pending revision launch with learner identity
  const testIdentity = { type: "user", id: "user-test-m6" };
  const saved = savePendingRevisionLaunch(payload, testIdentity);
  assert.equal(saved, true);

  // 5. Revision consumes the payload for setup prefill (one-shot)
  const consumed = consumePendingRevisionLaunch(testIdentity);
  assert.deepEqual(consumed, payload);

  // Consumed one-shot: second consumption returns null
  assert.equal(consumePendingRevisionLaunch(testIdentity), null);
});

test("21. HomePage spaced-review recommendation launches with correct document selection and setup configuration", () => {
  const rawSpacedReview = {
    id: "rec-sr-2",
    type: "spaced_review",
    document_id: "doc-chem-201",
    document_title: "Organic Chemistry",
    is_archived: false,
    is_actionable: true,
    action_payload: {
      document_ids: ["doc-chem-201"],
      mode: "quiz",
      difficulty: "advanced",
      question_count: 10,
      question_type: "multiple_choice",
      topic_focus: null,
    },
  };

  const topRecs = getTopRecommendations([rawSpacedReview], 1);
  const rec = topRecs[0];
  const payload = createLaunchPayloadFromRecommendation(rec);

  assert.ok(payload);
  assert.deepEqual(payload.document_ids, ["doc-chem-201"]);
  assert.equal(payload.mode, "quiz");
  assert.equal(payload.difficulty, "advanced");
  assert.equal(payload.question_count, 10);
  assert.equal(payload.question_type, "multiple_choice");
  assert.equal(payload.topic_focus, null);
});

test("22. HomePage weak-topic handoff remains functional with topic focus and document id", () => {
  const rawWeakTopics = [
    {
      topic_key: "photosynthesis",
      topic_display: "Photosynthesis Reactions",
      document_id: "doc-bio-101",
      document_title: "Molecular Biology",
      is_archived: false,
      is_actionable: true,
      struggle_index: 3.2,
      mastery_score: 0.45,
    },
  ];

  const topWeak = getTopWeakTopics(rawWeakTopics, 1);
  assert.equal(topWeak.length, 1);
  const topic = topWeak[0];

  const payload = createLaunchPayloadFromWeakTopic({
    document_id: topic.documentId || topic.document_id,
    topic_display: topic.topicDisplay || topic.topic_display,
    topic_key: topic.topicKey || topic.topic_key,
  });

  assert.ok(payload);
  assert.deepEqual(payload.document_ids, ["doc-bio-101"]);
  assert.equal(payload.mode, "practice");
  assert.equal(payload.topic_focus, "Photosynthesis Reactions");
});

test("23. HomePage launch displays accessible error and avoids navigation on invalid recommendation or invalid payload", () => {
  const source = readFileSync(join(__dirname, "./HomePage.jsx"), "utf-8");

  // Error state hooks present
  assert.match(source, /recommendationLaunchError/);
  assert.match(source, /weakTopicLaunchError/);

  // Accessible alert banners rendered
  assert.match(source, /role="alert"/);
  assert.match(source, /\{recommendationLaunchError && \(/);
  assert.match(source, /\{weakTopicLaunchError && \(/);

  // Dismiss buttons available
  assert.match(source, /setRecommendationLaunchError\(null\)/);
  assert.match(source, /setWeakTopicLaunchError\(null\)/);

  // Invalid payload returns null and sets error
  const invalidRec = {
    documentId: null,
    actionPayload: { document_ids: [] },
  };
  const payload = createLaunchPayloadFromRecommendation(invalidRec);
  assert.equal(payload, null);
});

test("24. HomePage recommendation launch handoff does NOT create or start a Revision session until user explicitly starts it", () => {
  const revisionSource = readFileSync(join(__dirname, "./RevisionPage.jsx"), "utf-8");

  // RevisionPage consumes pendingLaunch to set viewMode to "launcher" and prefill setup state
  assert.match(revisionSource, /const pendingLaunch = consumePendingRevisionLaunch\(identity\);/);
  assert.match(revisionSource, /setViewMode\("launcher"\);/);
  assert.match(revisionSource, /setSetupState\(/);

  // Session creation API is invoked ONLY inside handleStartSession, not in consumption effect
  assert.match(revisionSource, /async function handleStartSession\(payload\)/);
  assert.doesNotMatch(
    revisionSource,
    /consumePendingRevisionLaunch[\s\S]{0,100}createRevisionSession/,
    "consumePendingRevisionLaunch must not trigger session creation automatically"
  );
});
