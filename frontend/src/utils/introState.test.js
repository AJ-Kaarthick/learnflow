import test from "node:test";
import assert from "node:assert/strict";

import {
  INTRO_SESSION_KEY,
  clearIntroSeen,
  markIntroSeen,
  shouldShowIntro,
} from "./introState.js";

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

test("shouldShowIntro returns true on a fresh session with animations enabled", () => {
  const storage = createMemoryStorage();
  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: false, storage }),
    true
  );
});

test("shouldShowIntro returns false after markIntroSeen and true again after clearIntroSeen", () => {
  const storage = createMemoryStorage();
  assert.equal(markIntroSeen(storage), true);
  assert.equal(storage.getItem(INTRO_SESSION_KEY), "1");
  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: false, storage }),
    false
  );

  assert.equal(clearIntroSeen(storage), true);
  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: false, storage }),
    true
  );
});

test("shouldShowIntro returns false when workspace animations are disabled", () => {
  const storage = createMemoryStorage();
  assert.equal(
    shouldShowIntro({ animations: "disabled", prefersReducedMotion: false, storage }),
    false
  );
});

test("shouldShowIntro returns false when prefersReducedMotion is true", () => {
  const storage = createMemoryStorage();
  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: true, storage }),
    false
  );
});

test("introState helpers fail open/gracefully when sessionStorage throws or is unavailable", () => {
  const throwingStorage = {
    getItem() {
      throw new Error("SecurityError: storage blocked");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };

  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: false, storage: throwingStorage }),
    true
  );
  assert.equal(markIntroSeen(throwingStorage), false);
  assert.equal(clearIntroSeen(throwingStorage), false);

  assert.equal(
    shouldShowIntro({ animations: "enabled", prefersReducedMotion: false, storage: null }),
    true
  );
  assert.equal(markIntroSeen(null), false);
  assert.equal(clearIntroSeen(null), false);
});
