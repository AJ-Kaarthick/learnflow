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
