import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createRevisionHandoffController } from "../utils/revisionHandoff.js";
import {
  clearPendingRevisionResume,
  consumePendingRevisionResume,
  savePendingRevisionResume,
} from "../utils/revisionState.js";
import {
  consumePendingRevisionLaunch,
  getIdentityScope,
  savePendingRevisionLaunch,
  validateHydratedDocumentsForLaunch,
} from "../utils/progressState.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function createMemorySessionStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    _store: store,
  };
}

async function withMockSessionStorage(fn) {
  const prevWindow = globalThis.window;
  const sessionStorage = createMemorySessionStorage();
  globalThis.window = { sessionStorage };
  try {
    return await fn(sessionStorage);
  } finally {
    globalThis.window = prevWindow;
  }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// ---------------------------------------------------------------------------
// Static Wiring Checks: RevisionPage.jsx
// ---------------------------------------------------------------------------

test("RevisionPage.jsx wires createRevisionHandoffController, unmount cleanup, and UI indicators", () => {
  const source = readFileSync(join(__dirname, "./RevisionPage.jsx"), "utf-8");

  assert.match(source, /import\s*\{[^}]*createRevisionHandoffController[^}]*\}\s*from\s*"\.\.\/utils\/revisionHandoff/);
  assert.match(source, /handoffControllerRef\.current\.sync\(/);
  assert.match(source, /controller\.cleanup\(\)/);
  assert.match(source, /consumePendingRevisionResume\(identity\)/);
  assert.match(source, /const pendingLaunch = consumePendingRevisionLaunch\(identity\);/);

  // Routing callbacks
  assert.match(source, /session\.status === "in_progress"/);
  assert.match(source, /handleResumeSession\(session\)/);
  assert.match(source, /session\.status === "completed"/);
  assert.match(source, /handleReviewSession\(session\)/);

  // UI indicators and error alert
  assert.match(source, /data-testid="revision-resuming-indicator"/);
  assert.match(source, /Resuming revision session\.\.\./);
  assert.match(source, /role="alert"/);
  assert.match(source, /setResumeError\(null\)/);
});

// ---------------------------------------------------------------------------
// Executable Lifecycle Regression Tests
// ---------------------------------------------------------------------------

test("1. StrictMode mount -> cleanup -> remount replays in-progress Resume cleanly without losing token", async () => {
  await withMockSessionStorage(async (sessionStorage) => {
    clearPendingRevisionResume();
    const identity = { type: "user", id: "user-1" };
    const scope = getIdentityScope(identity);

    assert.equal(savePendingRevisionResume("sess-in-prog", identity), true);
    assert.equal(sessionStorage._store.size, 1);

    const calls = [];
    const deferreds = [];
    let viewMode = "launcher";
    let activeSession = null;
    let isResuming = false;
    let resumeError = null;

    const controller = createRevisionHandoffController({
      getRevisionSession: (sessionId, { signal }) => {
        const d = deferred();
        calls.push({ sessionId, signal });
        deferreds.push(d);
        return d.promise;
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        isResuming = true;
        resumeError = null;
      },
      onResumeSuccess: (session) => {
        if (session?.status === "in_progress") {
          activeSession = session;
          viewMode = "runner";
        } else if (session?.status === "completed") {
          viewMode = "results";
        } else {
          viewMode = "history";
        }
      },
      onResumeError: (msg) => {
        resumeError = msg;
        viewMode = "history";
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    // StrictMode Mount Pass 1
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].sessionId, "sess-in-prog");
    assert.equal(calls[0].signal.aborted, false);
    assert.equal(isResuming, true);
    // One-shot storage token was already consumed
    assert.equal(sessionStorage._store.size, 0);

    // StrictMode simulated unmount cleanup
    controller.cleanup();
    assert.equal(calls[0].signal.aborted, true);
    assert.equal(isResuming, false);

    // Simulate Pass 1 rejecting with AbortError after cleanup
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    deferreds[0].reject(abortErr);
    await flushMicrotasks();

    // StrictMode Remount Pass 2 (storage is now empty; controller replays preserved pendingResume)
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[1].sessionId, "sess-in-prog");
    assert.equal(calls[1].signal.aborted, false);
    assert.equal(isResuming, true);

    // Pass 2 resolves
    deferreds[1].resolve({ id: "sess-in-prog", status: "in_progress", questions: [] });
    await flushMicrotasks();

    assert.equal(isResuming, false);
    assert.equal(resumeError, null);
    assert.equal(viewMode, "runner");
    assert.equal(activeSession?.id, "sess-in-prog");
    assert.equal(controller.getState().pendingResume, null);

    // Subsequent sync does not replay
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });
    assert.equal(calls.length, 2);
  });
});

test("2. StrictMode mount -> cleanup -> remount routes completed session from Recent Activity to results", async () => {
  await withMockSessionStorage(async () => {
    clearPendingRevisionResume();
    const identity = { type: "guest", id: "guest-1" };
    const scope = getIdentityScope(identity);

    savePendingRevisionResume("sess-completed-1", identity);

    const calls = [];
    const deferreds = [];
    let viewMode = "launcher";
    let reviewingSession = null;
    let isResuming = false;

    const controller = createRevisionHandoffController({
      getRevisionSession: (sessionId, { signal }) => {
        const d = deferred();
        calls.push({ sessionId, signal });
        deferreds.push(d);
        return d.promise;
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        isResuming = true;
      },
      onResumeSuccess: (session) => {
        if (session?.status === "completed") {
          reviewingSession = session;
          viewMode = "results";
        }
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    // Pass 1 -> cleanup -> Pass 2
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });
    controller.cleanup();
    assert.equal(isResuming, false);

    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });

    assert.equal(calls.length, 2);
    deferreds[1].resolve({ id: "sess-completed-1", status: "completed", score: 0.9, questions: [] });
    await flushMicrotasks();

    assert.equal(isResuming, false);
    assert.equal(viewMode, "results");
    assert.equal(reviewingSession?.id, "sess-completed-1");
  });
});

test("3. StrictMode mount -> cleanup -> remount replays Review Now / weak-topic Launch & hydration", async () => {
  await withMockSessionStorage(async (sessionStorage) => {
    const identity = { type: "user", id: "user-launch" };
    const scope = getIdentityScope(identity);

    const launchPayload = {
      document_ids: ["doc-1", "doc-2"],
      mode: "quiz",
      difficulty: "advanced",
      question_count: 8,
      question_type: "mixed",
      topic_focus: "Cell Biology",
    };
    assert.equal(savePendingRevisionLaunch(launchPayload, identity), true);
    assert.equal(sessionStorage._store.size, 1);

    const hydrateCalls = [];
    const hydrateDeferreds = [];
    let viewMode = "history";
    let setupApplied = null;
    let selectedDocs = [];
    let hydrationError = null;
    let createRevisionSessionCalled = false;

    const controller = createRevisionHandoffController({
      getRevisionSession: async () => {
        throw new Error("Should not call getRevisionSession during launch");
      },
      hydrateDocumentIds: (docIds) => {
        const d = deferred();
        hydrateCalls.push(docIds);
        hydrateDeferreds.push(d);
        return d.promise;
      },
      validateHydratedDocumentsForLaunch,
      onLaunchApplySetup: (payload) => {
        viewMode = "launcher";
        setupApplied = payload;
      },
      onLaunchHydrateResult: (validation) => {
        if (validation.isValid) {
          selectedDocs = validation.validDocs;
          hydrationError = null;
        } else {
          selectedDocs = [];
          hydrationError = validation.reason;
        }
      },
      onLaunchHydrateError: (err) => {
        hydrationError = err?.message || "Failed";
      },
    });

    // StrictMode Mount Pass 1
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });

    assert.equal(hydrateCalls.length, 1);
    assert.equal(sessionStorage._store.size, 0);
    assert.equal(viewMode, "launcher");
    assert.equal(setupApplied?.topic_focus, "Cell Biology");

    // StrictMode Cleanup
    controller.cleanup();

    // StrictMode Remount Pass 2 (storage is empty, controller replays preserved pendingLaunch)
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });

    assert.equal(hydrateCalls.length, 2);

    // Resolve Pass 1 with stale invalid list (must be ignored!)
    hydrateDeferreds[0].resolve([]);
    await flushMicrotasks();
    assert.equal(hydrationError, null);

    // Resolve Pass 2 with valid docs
    hydrateDeferreds[1].resolve([
      { id: "doc-1", status: "ready", character_count: 100 },
      { id: "doc-2", status: "ready", character_count: 200 },
    ]);
    await flushMicrotasks();

    assert.equal(selectedDocs.length, 2);
    assert.equal(hydrationError, null);
    assert.equal(createRevisionSessionCalled, false);
    assert.equal(controller.getState().pendingLaunch, null);

    // Subsequent sync does not replay
    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity),
      consumeLaunch: () => consumePendingRevisionLaunch(identity),
    });
    assert.equal(hydrateCalls.length, 2);
  });
});

test("4. Same-identity re-render while resume is in-flight does NOT abort or duplicate getRevisionSession", async () => {
  await withMockSessionStorage(async () => {
    clearPendingRevisionResume();
    const identity1 = { type: "user", id: "user-same" };
    const identity2 = { type: "user", id: "user-same", email: "same@example.com" }; // new object, same scope
    const scope = getIdentityScope(identity1);

    savePendingRevisionResume("sess-inflight", identity1);

    const calls = [];
    const d = deferred();
    let isResuming = false;
    let activeSession = null;

    const controller = createRevisionHandoffController({
      getRevisionSession: (sessionId, { signal }) => {
        calls.push({ sessionId, signal });
        return d.promise;
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        isResuming = true;
      },
      onResumeSuccess: (session) => {
        activeSession = session;
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    controller.sync({
      currentScope: scope,
      consumeResume: () => consumePendingRevisionResume(identity1),
    });
    assert.equal(calls.length, 1);

    // Re-render with identical scope while request is pending
    controller.sync({
      currentScope: getIdentityScope(identity2),
      consumeResume: () => consumePendingRevisionResume(identity2),
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].signal.aborted, false);
    assert.equal(isResuming, true);

    d.resolve({ id: "sess-inflight", status: "in_progress" });
    await flushMicrotasks();

    assert.equal(isResuming, false);
    assert.equal(activeSession?.id, "sess-inflight");
  });
});

test("5. Identity switch mid-flight during Resume aborts old request, drops stale result, and resets loader", async () => {
  await withMockSessionStorage(async () => {
    clearPendingRevisionResume();
    const guestIdentity = { type: "guest", id: "guest-a" };
    const userIdentity = { type: "user", id: "user-b" };

    savePendingRevisionResume("sess-guest-only", guestIdentity);

    const calls = [];
    const d = deferred();
    let isResuming = false;
    let activeSession = null;
    let resumeError = null;

    const controller = createRevisionHandoffController({
      getRevisionSession: (sessionId, { signal }) => {
        calls.push({ sessionId, signal });
        return d.promise;
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        isResuming = true;
      },
      onResumeSuccess: (session) => {
        activeSession = session;
      },
      onResumeError: (msg) => {
        resumeError = msg;
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    // Start resume under guest identity
    controller.sync({
      currentScope: getIdentityScope(guestIdentity),
      consumeResume: () => consumePendingRevisionResume(guestIdentity),
    });
    assert.equal(calls.length, 1);
    assert.equal(isResuming, true);

    // Switch identity mid-flight to authenticated user
    controller.sync({
      currentScope: getIdentityScope(userIdentity),
      consumeResume: () => consumePendingRevisionResume(userIdentity),
    });

    assert.equal(calls[0].signal.aborted, true);
    assert.equal(isResuming, false);
    assert.equal(controller.getState().pendingResume, null);

    // Old guest promise resolves late -> must be dropped
    d.resolve({ id: "sess-guest-only", status: "in_progress" });
    await flushMicrotasks();

    assert.equal(activeSession, null);
    assert.equal(resumeError, null);
  });
});

test("6. Identity switch mid-flight during Launch hydration drops stale documents and errors", async () => {
  await withMockSessionStorage(async () => {
    const userA = { type: "user", id: "user-a" };
    const userB = { type: "user", id: "user-b" };

    savePendingRevisionLaunch(
      {
        document_ids: ["doc-a"],
        mode: "practice",
        difficulty: "intermediate",
        question_count: 5,
        question_type: "multiple_choice",
      },
      userA
    );

    const d = deferred();
    let selectedDocs = [];
    let hydrationError = null;

    const controller = createRevisionHandoffController({
      getRevisionSession: async () => null,
      hydrateDocumentIds: () => d.promise,
      validateHydratedDocumentsForLaunch,
      onLaunchApplySetup: () => {},
      onLaunchHydrateResult: (validation) => {
        selectedDocs = validation.validDocs || [];
      },
      onLaunchHydrateError: (err) => {
        hydrationError = err?.message;
      },
    });

    // Start hydration under userA
    controller.sync({
      currentScope: getIdentityScope(userA),
      consumeLaunch: () => consumePendingRevisionLaunch(userA),
    });

    // Switch identity to userB before userA hydration completes
    controller.sync({
      currentScope: getIdentityScope(userB),
      consumeLaunch: () => consumePendingRevisionLaunch(userB),
    });

    // Stale userA hydration resolves with documents -> must be dropped
    d.resolve([{ id: "doc-a", status: "ready", character_count: 500 }]);
    await flushMicrotasks();

    assert.deepEqual(selectedDocs, []);
    assert.equal(hydrationError, null);
    assert.equal(controller.getState().pendingLaunch, null);
  });
});

test("7. 15-second timeout expiry aborts signal, stops loader, sets timeout error, and routes to history", async () => {
  await withMockSessionStorage(async () => {
    clearPendingRevisionResume();
    const identity = { type: "user", id: "user-timeout" };
    savePendingRevisionResume("sess-hang", identity);

    const signals = [];
    let scheduledDelay = null;
    let scheduledCallback = null;
    const neverResolves = deferred();

    let isResuming = false;
    let resumeError = null;
    let viewMode = "launcher";

    const controller = createRevisionHandoffController({
      getRevisionSession: (_id, { signal }) => {
        signals.push(signal);
        return neverResolves.promise;
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      timeoutMs: 15000,
      setTimer: (cb, ms) => {
        scheduledCallback = cb;
        scheduledDelay = ms;
        return 42;
      },
      clearTimer: () => {},
      onResumeStart: () => {
        isResuming = true;
      },
      onResumeError: (msg) => {
        resumeError = msg;
        viewMode = "history";
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    controller.sync({
      currentScope: getIdentityScope(identity),
      consumeResume: () => consumePendingRevisionResume(identity),
    });

    assert.equal(scheduledDelay, 15000);
    assert.equal(isResuming, true);
    assert.equal(signals[0].aborted, false);

    // Trigger 15s timer
    scheduledCallback();

    assert.equal(signals[0].aborted, true);
    assert.equal(isResuming, false);
    assert.equal(viewMode, "history");
    assert.match(resumeError, /timed out/i);
    assert.equal(controller.getState().pendingResume, null);
  });
});

test("8. 404 / network error on Resume stops loader, sets error message, routes to history, and clears token", async () => {
  await withMockSessionStorage(async () => {
    clearPendingRevisionResume();
    const identity = { type: "user", id: "user-err" };
    savePendingRevisionResume("sess-missing", identity);

    let isResuming = false;
    let resumeError = null;
    let viewMode = "launcher";

    const controller = createRevisionHandoffController({
      getRevisionSession: async () => {
        throw new Error("Revision session not found.");
      },
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
      onResumeStart: () => {
        isResuming = true;
      },
      onResumeError: (msg) => {
        resumeError = msg;
        viewMode = "history";
      },
      onResumeEnd: () => {
        isResuming = false;
      },
    });

    controller.sync({
      currentScope: getIdentityScope(identity),
      consumeResume: () => consumePendingRevisionResume(identity),
    });
    await flushMicrotasks();

    assert.equal(isResuming, false);
    assert.equal(viewMode, "history");
    assert.equal(resumeError, "Revision session not found.");
    assert.equal(controller.getState().pendingResume, null);
  });
});

test("9. Unresolved identity preserves sessionStorage resume and launch tokens until verified", async () => {
  await withMockSessionStorage(async (sessionStorage) => {
    clearPendingRevisionResume();
    const identity = { type: "user", id: "user-late" };
    savePendingRevisionResume("sess-wait", identity);
    assert.equal(sessionStorage._store.size, 1);

    let consumedCalled = false;
    const controller = createRevisionHandoffController({
      getRevisionSession: async () => ({ id: "sess-wait", status: "in_progress" }),
      hydrateDocumentIds: async () => [],
      validateHydratedDocumentsForLaunch,
    });

    // Identity still loading -> currentScope is null
    controller.sync({
      currentScope: null,
      consumeResume: () => {
        consumedCalled = true;
        return consumePendingRevisionResume(identity);
      },
    });

    assert.equal(consumedCalled, false);
    assert.equal(sessionStorage._store.size, 1);

    // Once identity resolves, token is still intact and consumed cleanly
    const consumed = consumePendingRevisionResume(identity);
    assert.deepEqual(consumed, { sessionId: "sess-wait" });
  });
});
