import { API_BASE_URL, apiFetch } from "./config.js";
import { parseErrorResponse } from "./errors.js";

/**
 * Looks up a previously persisted curriculum / study outline without triggering AI
 * or consuming guest quota. Returns null when not cached (404).
 */
export async function getCachedLearnOutline({ documentIds, depth = "standard", signal }) {
  const params = new URLSearchParams();
  for (const docId of documentIds || []) {
    params.append("document_ids", docId);
  }
  if (depth) {
    params.set("depth", depth);
  }

  const response = await apiFetch(
    `${API_BASE_URL}/api/v1/study/learn/outline?${params.toString()}`,
    {
      method: "GET",
      signal,
    }
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      `Curriculum lookup failed (status ${response.status})`
    );
  }

  return response.json();
}

/**
 * Requests a structured curriculum / study outline across 1 to 10 selected documents.
 * The backend enforces server-side document ownership, document readiness, and guest AI quotas.
 */
export async function generateLearnOutline({
  documentIds,
  depth = "standard",
  forceRefresh = false,
}) {
  const payload = { document_ids: documentIds, depth };
  if (forceRefresh) {
    payload.force_refresh = true;
  }

  const response = await apiFetch(`${API_BASE_URL}/api/v1/study/learn/outline`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    if (response.status === 502) {
      throw new Error("The AI couldn't generate a curriculum right now. Please try again in a moment.");
    }
    throw await parseErrorResponse(response, `Curriculum generation failed (status ${response.status})`);
  }

  return response.json();
}

/**
 * Looks up a previously persisted topic deep-dive without triggering AI or consuming
 * guest quota. Returns null when not cached (404).
 */
export async function getCachedLearnTopic({
  documentIds,
  topicId,
  topicTitle,
  action = null,
  depth = "standard",
  parentTopicTitle = null,
  context = null,
  signal,
}) {
  const params = new URLSearchParams();
  for (const docId of documentIds || []) {
    params.append("document_ids", docId);
  }
  params.set("topic_id", topicId);
  params.set("topic_title", topicTitle);
  params.set("depth", depth || "standard");
  if (action) {
    params.set("action", action);
  }
  if (parentTopicTitle) {
    params.set("parent_topic_title", parentTopicTitle);
  }
  if (context) {
    params.set("context", context);
  }

  const response = await apiFetch(
    `${API_BASE_URL}/api/v1/study/learn/topic?${params.toString()}`,
    {
      method: "GET",
      signal,
    }
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      `Topic lookup failed (status ${response.status})`
    );
  }

  return response.json();
}

/**
 * Generates a RAG-grounded topic deep-dive explanation with source citations,
 * key terms, key takeaways, and optional contextual actions (simplify, elaborate, example).
 */
export async function generateLearnTopic({
  documentIds,
  topicId,
  topicTitle,
  action = null,
  depth = "standard",
  parentTopicTitle = null,
  context = null,
  forceRefresh = false,
}) {
  const payload = {
    document_ids: documentIds,
    topic_id: topicId,
    topic_title: topicTitle,
    action: action || null,
    depth: depth || "standard",
  };

  if (parentTopicTitle) {
    payload.parent_topic_title = parentTopicTitle;
  }
  if (context) {
    payload.context = context;
  }
  if (forceRefresh) {
    payload.force_refresh = true;
  }

  const response = await apiFetch(`${API_BASE_URL}/api/v1/study/learn/topic`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    if (response.status === 502) {
      throw new Error("The AI couldn't generate this topic explanation right now. Please try again in a moment.");
    }
    throw await parseErrorResponse(response, `Topic generation failed (status ${response.status})`);
  }

  return response.json();
}
