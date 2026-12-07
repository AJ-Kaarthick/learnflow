import assert from "node:assert/strict";
import { test } from "node:test";
import { ROUTES } from "../router/useHashRoute.js";
import { resolveCopilotDocumentIds, shouldShowCopilot } from "./copilotState.js";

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
