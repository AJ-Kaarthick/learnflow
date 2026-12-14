import { ROUTES } from "../router/useHashRoute.js";

const MAX_COPILOT_DOCUMENTS = 10;

/**
 * Returns true on routes where the side-mounted Flow Copilot drawer is available.
 * Hidden on ROUTES.CHAT where the dedicated full-screen Chat page is already open.
 *
 * @param {string} route
 * @returns {boolean}
 */
export function shouldShowCopilot(route) {
  return route !== ROUTES.CHAT;
}

function isReadyReadableDocument(doc) {
  return Boolean(doc && doc.status === "ready" && (doc.character_count ?? 0) > 0);
}

function filterValidDocumentIds(candidateIds, availableIdSet) {
  if (!Array.isArray(candidateIds) || candidateIds.length === 0) {
    return [];
  }
  const seen = new Set();
  const valid = [];
  for (const id of candidateIds) {
    if (id != null && availableIdSet.has(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
      if (valid.length >= MAX_COPILOT_DOCUMENTS) {
        break;
      }
    }
  }
  return valid;
}

/**
 * Resolves the initial/default document IDs for Flow Copilot based on route
 * context, existing selections, and actual documents available in the library.
 *
 * Priority:
 * 1. Valid active Study documents (up to 10) when on ROUTES.STUDY
 * 2. Valid active conversation documents
 * 3. First ready, readable document in availableDocuments
 * 4. Empty array if no usable documents exist
 *
 * @param {Object} params
 * @param {string} [params.route]
 * @param {Array<string|number>} [params.studyDocumentIds=[]]
 * @param {Array<string|number>} [params.conversationDocumentIds=[]]
 * @param {Array<Object>} [params.availableDocuments=[]]
 * @returns {Array<string|number>}
 */
export function resolveCopilotDocumentIds({
  route,
  studyDocumentIds = [],
  conversationDocumentIds = [],
  availableDocuments = [],
} = {}) {
  const docs = Array.isArray(availableDocuments) ? availableDocuments : [];
  if (docs.length === 0) {
    return [];
  }

  const availableIdSet = new Set(docs.map((doc) => doc?.id).filter((id) => id != null));

  const validStudyIds = filterValidDocumentIds(studyDocumentIds, availableIdSet);
  if (route === ROUTES.STUDY && validStudyIds.length > 0) {
    return validStudyIds;
  }

  const validConversationIds = filterValidDocumentIds(conversationDocumentIds, availableIdSet);
  if (validConversationIds.length > 0) {
    return validConversationIds;
  }

  const firstReadyDoc = docs.find(isReadyReadableDocument);
  return firstReadyDoc ? [firstReadyDoc.id] : [];
}

/**
 * Builds a concise, natural study prompt for a selected Concept Map node.
 */
export function buildConceptCopilotPrompt({
  label,
  summary = "",
  citationExcerpt = "",
} = {}) {
  const cleanLabel = String(label || "this concept").replace(/\s+/g, " ").trim();
  const cleanSummary = String(summary || "").replace(/\s+/g, " ").trim();
  const cleanExcerpt = String(citationExcerpt || "").replace(/\s+/g, " ").trim();

  let prompt = `Explain "${cleanLabel}" clearly with a concrete example, and connect it to my study material.`;

  if (cleanSummary && cleanSummary.toLowerCase() !== cleanLabel.toLowerCase()) {
    const truncated =
      cleanSummary.length > 180 ? `${cleanSummary.slice(0, 177).trimEnd()}...` : cleanSummary;
    prompt += `\nContext: ${truncated}`;
  } else if (cleanExcerpt) {
    const truncated =
      cleanExcerpt.length > 180 ? `${cleanExcerpt.slice(0, 177).trimEnd()}...` : cleanExcerpt;
    prompt += `\nExcerpt: "${truncated}"`;
  }

  return prompt;
}

/**
 * Builds a diagnostic or extension prompt for a reviewed Revision question.
 */
export function buildRevisionCopilotPrompt({
  questionText,
  submittedAnswer = "",
  correctAnswer = "",
  isCorrect = false,
  feedback = "",
} = {}) {
  const cleanQuestion = String(questionText || "").replace(/\s+/g, " ").trim();
  const cleanSubmitted = String(submittedAnswer || "").replace(/\s+/g, " ").trim();
  const cleanCorrect = String(correctAnswer || "").replace(/\s+/g, " ").trim();
  const cleanFeedback = String(feedback || "").replace(/\s+/g, " ").trim();

  if (!isCorrect) {
    const parts = [`I missed this revision question: "${cleanQuestion}".`];
    if (cleanSubmitted) {
      parts.push(`My answer: "${cleanSubmitted}".`);
    }
    if (cleanCorrect) {
      parts.push(`Expected answer: "${cleanCorrect}".`);
    }
    if (cleanFeedback && cleanFeedback.length <= 160) {
      parts.push(`Feedback: ${cleanFeedback}`);
    }
    parts.push(
      "Explain why the expected answer holds in my study material and how to avoid this misconception."
    );
    return parts.join(" ");
  }

  const parts = [`I answered this revision question correctly: "${cleanQuestion}".`];
  if (cleanCorrect) {
    parts.push(`Answer: "${cleanCorrect}".`);
  }
  parts.push(
    "Reinforce this concept from my study material with a deeper exam-style insight or important edge case."
  );
  return parts.join(" ");
}

/**
 * Resolves updated document attachments when an "Ask Copilot" request arrives:
 * - Filters `requestDocIds` to ready, readable docs in `availableDocuments`.
 * - Returns `null` if no valid requested docs exist or no attachment change is needed.
 * - Replaces docs if `isEmptyConversation` is true; otherwise merges additively up to 10.
 */
export function mergeCopilotRequestDocuments({
  currentDocIds = [],
  requestDocIds = [],
  availableDocuments = [],
  isEmptyConversation = false,
} = {}) {
  const docs = Array.isArray(availableDocuments) ? availableDocuments : [];
  const readyIdSet = new Set(docs.filter(isReadyReadableDocument).map((d) => d.id));
  const validRequestIds = filterValidDocumentIds(requestDocIds, readyIdSet);
  if (validRequestIds.length === 0) {
    return null;
  }

  const availableIdSet = new Set(docs.map((d) => d?.id).filter((id) => id != null));
  const validCurrentIds = filterValidDocumentIds(currentDocIds, availableIdSet);

  if (isEmptyConversation) {
    const currentSet = new Set(validCurrentIds);
    const sameSize = currentSet.size === validRequestIds.length;
    const allMatch = sameSize && validRequestIds.every((id) => currentSet.has(id));
    return allMatch ? null : validRequestIds;
  }

  const merged = [...validCurrentIds];
  const seen = new Set(merged);
  let added = false;

  for (const id of validRequestIds) {
    if (!seen.has(id) && merged.length < MAX_COPILOT_DOCUMENTS) {
      seen.add(id);
      merged.push(id);
      added = true;
    }
  }

  return added ? merged : null;
}
