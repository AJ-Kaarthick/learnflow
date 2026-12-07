export const INTRO_SESSION_KEY = "learnflow_intro_seen_v1";

function resolveSessionStorage(storage) {
  if (storage !== undefined) {
    return storage;
  }
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Determines whether the opening LearnFlow brand intro should be shown
 * for the current browser tab session.
 */
export function shouldShowIntro({ animations, prefersReducedMotion, storage } = {}) {
  if (animations === "disabled" || prefersReducedMotion === true) {
    return false;
  }

  const targetStorage = resolveSessionStorage(storage);
  if (!targetStorage) {
    return true;
  }

  try {
    return targetStorage.getItem(INTRO_SESSION_KEY) !== "1";
  } catch {
    return true;
  }
}

/**
 * Marks the opening brand intro as seen for the current browser tab session.
 */
export function markIntroSeen(storage) {
  const targetStorage = resolveSessionStorage(storage);
  if (!targetStorage) return false;

  try {
    targetStorage.setItem(INTRO_SESSION_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears the intro-seen session flag (used by tests or explicit replay controls).
 */
export function clearIntroSeen(storage) {
  const targetStorage = resolveSessionStorage(storage);
  if (!targetStorage) return false;

  try {
    targetStorage.removeItem(INTRO_SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}
