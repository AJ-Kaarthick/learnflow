/**
 * Pure, dependency-free lifecycle coordinator for Revision resume & launch handoffs.
 *
 * Ensures:
 * - Unresolved identity states preserve one-shot sessionStorage tokens.
 * - React StrictMode unmount -> remount replays consumed handoff tokens cleanly
 *   without leaving `isResuming` stuck or losing one-shot storage tokens.
 * - Same-identity re-renders do not abort or duplicate in-flight fetches/hydrations.
 * - Identity changes cancel prior work, invalidate stale callbacks via generation counters,
 *   and clear cross-identity pending tokens.
 * - Safety timeout prevents stuck resume spinners.
 */

/**
 * Creates an isolated Revision handoff lifecycle controller instance.
 *
 * @param {Object} options
 * @param {Function} options.getRevisionSession - `(sessionId, { signal }) => Promise<Object>`
 * @param {Function} options.hydrateDocumentIds - `(docIds) => Promise<Array<Object>>`
 * @param {Function} options.validateHydratedDocumentsForLaunch - `(docIds, docs) => Object`
 * @param {Function} [options.onResumeStart] - Called when resume loading starts
 * @param {Function} [options.onResumeSuccess] - Called with loaded session on resume settle
 * @param {Function} [options.onResumeError] - Called with error message on resume failure/timeout
 * @param {Function} [options.onResumeEnd] - Called when resume loading stops or cleans up
 * @param {Function} [options.onLaunchApplySetup] - Called with pending launch payload to prefill setup
 * @param {Function} [options.onLaunchHydrateResult] - Called with validation outcome on hydration resolve
 * @param {Function} [options.onLaunchHydrateError] - Called with error on hydration failure
 * @param {number} [options.timeoutMs=15000] - Safety timeout duration in milliseconds
 * @param {Function} [options.setTimer=setTimeout] - Timer scheduling function
 * @param {Function} [options.clearTimer=clearTimeout] - Timer clearing function
 */
export function createRevisionHandoffController({
  getRevisionSession,
  hydrateDocumentIds,
  validateHydratedDocumentsForLaunch,
  onResumeStart = () => {},
  onResumeSuccess = () => {},
  onResumeError = () => {},
  onResumeEnd = () => {},
  onLaunchApplySetup = () => {},
  onLaunchHydrateResult = () => {},
  onLaunchHydrateError = () => {},
  timeoutMs = 15000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let resumeGen = 0;
  let launchGen = 0;
  let activeResumeScope = null;
  let activeLaunchScope = null;
  let pendingResume = null;
  let pendingLaunch = null;
  let resumeAbortController = null;
  let resumeTimerId = null;

  function clearResumeTimer() {
    if (resumeTimerId !== null) {
      clearTimer(resumeTimerId);
      resumeTimerId = null;
    }
  }

  function abortActiveResume() {
    if (resumeAbortController !== null) {
      resumeAbortController.abort();
      resumeAbortController = null;
    }
  }

  /**
   * Unmount cleanup: invalidates in-flight promises, aborts network requests,
   * clears timers, resets active flags/spinners, while preserving unsettled
   * `pendingResume`/`pendingLaunch` in case StrictMode remounts this instance.
   */
  function cleanup() {
    resumeGen += 1;
    launchGen += 1;
    abortActiveResume();
    clearResumeTimer();
    activeResumeScope = null;
    activeLaunchScope = null;
    onResumeEnd();
  }

  /**
   * Synchronizes Revision handoff state for the resolved identity scope.
   *
   * @param {Object} params
   * @param {string|null} params.currentScope - Resolved identity scope string or null
   * @param {Function} [params.consumeResume] - Callback consuming one-shot resume token
   * @param {Function} [params.consumeLaunch] - Callback consuming one-shot launch payload
   */
  function sync({ currentScope, consumeResume, consumeLaunch } = {}) {
    if (!currentScope) {
      return;
    }

    // Identity-scope change protection: invalidate & discard previous identity's state
    if (
      (activeResumeScope !== null && activeResumeScope !== currentScope) ||
      (pendingResume !== null && pendingResume.scope !== currentScope)
    ) {
      resumeGen += 1;
      abortActiveResume();
      clearResumeTimer();
      activeResumeScope = null;
      pendingResume = null;
      onResumeEnd();
    }

    if (
      (activeLaunchScope !== null && activeLaunchScope !== currentScope) ||
      (pendingLaunch !== null && pendingLaunch.scope !== currentScope)
    ) {
      launchGen += 1;
      activeLaunchScope = null;
      pendingLaunch = null;
    }

    // 1. Resume flow
    if (activeResumeScope === currentScope) {
      return;
    }

    let resumeTarget = null;
    if (pendingResume && pendingResume.scope === currentScope) {
      resumeTarget = pendingResume;
    } else if (typeof consumeResume === "function") {
      const consumed = consumeResume();
      if (consumed && consumed.sessionId) {
        resumeTarget = { scope: currentScope, sessionId: consumed.sessionId };
      }
    }

    if (resumeTarget && resumeTarget.sessionId) {
      pendingResume = { scope: currentScope, sessionId: resumeTarget.sessionId };
      activeResumeScope = currentScope;
      const currentResumeGen = ++resumeGen;

      abortActiveResume();
      clearResumeTimer();

      const controller = new AbortController();
      resumeAbortController = controller;

      onResumeStart();

      resumeTimerId = setTimer(() => {
        if (resumeGen !== currentResumeGen || activeResumeScope !== currentScope) {
          return;
        }
        resumeGen += 1;
        resumeTimerId = null;
        if (resumeAbortController === controller) {
          resumeAbortController = null;
        }
        controller.abort();
        pendingResume = null;
        activeResumeScope = null;
        onResumeError("Resuming the revision session timed out. Please try again from Session History.");
        onResumeEnd();
      }, timeoutMs);

      let resumePromise;
      try {
        resumePromise = Promise.resolve(
          getRevisionSession(resumeTarget.sessionId, { signal: controller.signal })
        );
      } catch (syncError) {
        resumePromise = Promise.reject(syncError);
      }

      resumePromise
        .then((session) => {
          if (resumeGen !== currentResumeGen) {
            return;
          }
          clearResumeTimer();
          if (resumeAbortController === controller) {
            resumeAbortController = null;
          }
          pendingResume = null;
          activeResumeScope = null;
          onResumeSuccess(session);
          onResumeEnd();
        })
        .catch((err) => {
          if (resumeGen !== currentResumeGen) {
            return;
          }
          clearResumeTimer();
          if (resumeAbortController === controller) {
            resumeAbortController = null;
          }
          if (err?.name === "AbortError") {
            return;
          }
          pendingResume = null;
          activeResumeScope = null;
          onResumeError(err?.message || "Could not resume the revision session.");
          onResumeEnd();
        });

      return;
    }

    // 2. Launch flow
    if (activeLaunchScope === currentScope) {
      return;
    }

    let launchPayload = null;
    if (pendingLaunch && pendingLaunch.scope === currentScope) {
      launchPayload = pendingLaunch.payload;
    } else if (typeof consumeLaunch === "function") {
      launchPayload = consumeLaunch();
    }

    if (!launchPayload) {
      return;
    }

    pendingLaunch = { scope: currentScope, payload: launchPayload };
    onLaunchApplySetup(launchPayload);

    const docIds = Array.isArray(launchPayload.document_ids) ? launchPayload.document_ids : [];
    if (docIds.length === 0) {
      pendingLaunch = null;
      return;
    }

    const currentLaunchGen = ++launchGen;
    activeLaunchScope = currentScope;

    let hydratePromise;
    try {
      hydratePromise = Promise.resolve(hydrateDocumentIds(docIds));
    } catch (syncError) {
      hydratePromise = Promise.reject(syncError);
    }

    hydratePromise
      .then((hydrated) => {
        if (launchGen !== currentLaunchGen || activeLaunchScope !== currentScope) {
          return;
        }
        pendingLaunch = null;
        activeLaunchScope = null;
        const validation = validateHydratedDocumentsForLaunch(docIds, hydrated);
        onLaunchHydrateResult(validation);
      })
      .catch((err) => {
        if (launchGen !== currentLaunchGen || activeLaunchScope !== currentScope) {
          return;
        }
        pendingLaunch = null;
        activeLaunchScope = null;
        onLaunchHydrateError(err);
      });
  }

  return {
    sync,
    cleanup,
    getState: () => ({
      resumeGen,
      launchGen,
      activeResumeScope,
      activeLaunchScope,
      pendingResume,
      pendingLaunch,
    }),
  };
}
