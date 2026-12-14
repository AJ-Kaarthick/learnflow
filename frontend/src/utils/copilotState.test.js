import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTES } from "../router/useHashRoute.js";
import {
  buildConceptCopilotPrompt,
  buildRevisionCopilotPrompt,
  mergeCopilotRequestDocuments,
  resolveCopilotDocumentIds,
  shouldShowCopilot,
} from "./copilotState.js";

test("shouldShowCopilot returns false on ROUTES.CHAT and true on all other workspace routes", () => {
  assert.equal(shouldShowCopilot(ROUTES.CHAT), false);
  assert.equal(shouldShowCopilot(ROUTES.HOME), true);
  assert.equal(shouldShowCopilot(ROUTES.STUDY), true);
  assert.equal(shouldShowCopilot(ROUTES.REVISION), true);
  assert.equal(shouldShowCopilot(ROUTES.PROGRESS), true);
});

test("resolveCopilotDocumentIds prioritizes active Study documents (up to 10) on ROUTES.STUDY", () => {
  const availableDocuments = Array.from({ length: 12 }, (_, idx) => ({
    id: `doc-${idx + 1}`,
    status: "ready",
    character_count: 500,
  }));

  const studyIds = availableDocuments.map((d) => d.id); // 12 items, should cap at 10
  const resolved = resolveCopilotDocumentIds({
    route: ROUTES.STUDY,
    studyDocumentIds: studyIds,
    conversationDocumentIds: ["doc-12"],
    availableDocuments,
  });

  assert.equal(resolved.length, 10);
  assert.deepEqual(resolved, studyIds.slice(0, 10));
});

test("resolveCopilotDocumentIds filters out deleted document IDs and falls back safely", () => {
  const availableDocuments = [
    { id: "doc-2", status: "ready", character_count: 400 },
    { id: "doc-3", status: "ready", character_count: 300 },
  ];

  // Deleted study docs on Study route -> falls back to valid conversation doc
  assert.deepEqual(
    resolveCopilotDocumentIds({
      route: ROUTES.STUDY,
      studyDocumentIds: ["deleted-1"],
      conversationDocumentIds: ["deleted-2", "doc-3", "doc-3"],
      availableDocuments,
    }),
    ["doc-3"]
  );

  // Deleted conversation docs on Home route -> falls back to first ready readable doc
  assert.deepEqual(
    resolveCopilotDocumentIds({
      route: ROUTES.HOME,
      studyDocumentIds: ["doc-2"],
      conversationDocumentIds: ["deleted-conv-doc"],
      availableDocuments,
    }),
    ["doc-2"]
  );
});

test("resolveCopilotDocumentIds prefers conversationDocumentIds over studyDocumentIds when not on ROUTES.STUDY", () => {
  const availableDocuments = [
    { id: "doc-study", status: "ready", character_count: 1000 },
    { id: "doc-conv", status: "ready", character_count: 800 },
  ];

  const resolved = resolveCopilotDocumentIds({
    route: ROUTES.PROGRESS,
    studyDocumentIds: ["doc-study"],
    conversationDocumentIds: ["doc-conv"],
    availableDocuments,
  });

  assert.deepEqual(resolved, ["doc-conv"]);
});

test("resolveCopilotDocumentIds falls back to first ready readable document or empty array when library is unusable", () => {
  const mixedDocs = [
    { id: "doc-processing", status: "processing", character_count: 0 },
    { id: "doc-scanned", status: "ready", character_count: 0 },
    { id: "doc-failed", status: "failed", character_count: 100 },
    { id: "doc-usable", status: "ready", character_count: 1200 },
  ];

  assert.deepEqual(
    resolveCopilotDocumentIds({
      route: ROUTES.HOME,
      availableDocuments: mixedDocs,
    }),
    ["doc-usable"]
  );

  // Only unreadable/processing/failed docs -> empty array
  assert.deepEqual(
    resolveCopilotDocumentIds({
      route: ROUTES.HOME,
      availableDocuments: mixedDocs.slice(0, 3),
    }),
    []
  );

  // Empty library -> empty array
  assert.deepEqual(
    resolveCopilotDocumentIds({
      route: ROUTES.STUDY,
      studyDocumentIds: ["doc-usable"],
      availableDocuments: [],
    }),
    []
  );
});

test("buildConceptCopilotPrompt produces bounded readable prompts with optional context", () => {
  const plain = buildConceptCopilotPrompt({ label: "Demand Paging" });
  assert.match(plain, /Explain "Demand Paging"/);
  assert.match(plain, /concrete example/i);

  const longExcerpt = "A".repeat(260);
  const withSummary = buildConceptCopilotPrompt({
    label: "Page Table",
    summary: "Maps virtual memory pages to physical frames.",
    citationExcerpt: longExcerpt,
  });
  assert.match(withSummary, /Maps virtual memory pages to physical frames\./);
  assert.ok(withSummary.length < 320);

  const withLongExcerpt = buildConceptCopilotPrompt({
    label: "TLB",
    citationExcerpt: longExcerpt,
  });
  assert.match(withLongExcerpt, /\.\.\."$/);
  assert.ok(withLongExcerpt.length < 320);
});

test("buildRevisionCopilotPrompt tailors missed vs correct prompts", () => {
  const missed = buildRevisionCopilotPrompt({
    questionText: "What causes thrashing?",
    submittedAnswer: "Too much RAM",
    correctAnswer: "Excessive paging when working set exceeds physical frames",
    isCorrect: false,
  });
  assert.match(missed, /missed this revision question/i);
  assert.match(missed, /Too much RAM/);
  assert.match(missed, /Excessive paging/);
  assert.match(missed, /misconception/i);

  const correct = buildRevisionCopilotPrompt({
    questionText: "What is a mutex?",
    correctAnswer: "Mutual exclusion lock",
    isCorrect: true,
  });
  assert.match(correct, /answered this revision question correctly/i);
  assert.match(correct, /Mutual exclusion lock/);
  assert.match(correct, /edge case|insight/i);
});

test("mergeCopilotRequestDocuments handles empty replacement, non-empty merge, cap at 10, filtering, and no-op", () => {
  const docs = Array.from({ length: 12 }, (_, idx) => ({
    id: `doc-${idx + 1}`,
    status: idx === 10 ? "failed" : "ready",
    character_count: idx === 11 ? 0 : 400,
  }));

  // Empty conversation replaces existing docs with requested docs
  assert.deepEqual(
    mergeCopilotRequestDocuments({
      currentDocIds: ["doc-1"],
      requestDocIds: ["doc-2", "doc-3"],
      availableDocuments: docs,
      isEmptyConversation: true,
    }),
    ["doc-2", "doc-3"]
  );

  // Already attached on empty conversation -> null no-op
  assert.equal(
    mergeCopilotRequestDocuments({
      currentDocIds: ["doc-2", "doc-1"],
      requestDocIds: ["doc-1", "doc-2"],
      availableDocuments: docs,
      isEmptyConversation: true,
    }),
    null
  );

  // Non-empty conversation merges additively without dropping existing docs
  assert.deepEqual(
    mergeCopilotRequestDocuments({
      currentDocIds: ["doc-1"],
      requestDocIds: ["doc-1", "doc-4", "deleted-doc", "doc-11", "doc-12"],
      availableDocuments: docs,
      isEmptyConversation: false,
    }),
    ["doc-1", "doc-4"]
  );

  // Non-empty conversation returns null when all requested docs are already present or unreadable
  assert.equal(
    mergeCopilotRequestDocuments({
      currentDocIds: ["doc-1", "doc-2"],
      requestDocIds: ["doc-1", "doc-11", "missing"],
      availableDocuments: docs,
      isEmptyConversation: false,
    }),
    null
  );

  // Capped at 10 when merging into non-empty conversation
  const nineCurrent = docs.slice(0, 9).map((d) => d.id);
  assert.deepEqual(
    mergeCopilotRequestDocuments({
      currentDocIds: nineCurrent,
      requestDocIds: ["doc-10", "doc-9"],
      availableDocuments: docs,
      isEmptyConversation: false,
    }),
    [...nineCurrent, "doc-10"]
  );
});
