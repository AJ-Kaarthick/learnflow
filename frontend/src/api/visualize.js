import { API_BASE_URL, apiFetch } from "./config.js";
import { parseErrorResponse } from "./errors.js";

/**
 * Fetches a previously persisted concept network graph without invoking AI generation
 * or consuming guest quota. Returns null when no cached graph exists (404).
 */
export async function getCachedVisualizeGraph({ documentIds, depth = "standard", signal }) {
  const params = new URLSearchParams();
  for (const docId of documentIds || []) {
    params.append("document_ids", docId);
  }
  if (depth) {
    params.set("depth", depth);
  }

  const response = await apiFetch(
    `${API_BASE_URL}/api/v1/study/visualize/graph?${params.toString()}`,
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
      `Concept visualization lookup failed (status ${response.status})`
    );
  }

  return response.json();
}

/**
 * Requests an interactive concept network graph across 1 to 10 selected documents.
 * The backend enforces server-side document ownership, document readiness,
 * guest AI quotas, bounded node/edge counts, and grounded source citations.
 */
export async function generateVisualizeGraph({
  documentIds,
  depth = "standard",
  forceRefresh = false,
}) {
  const payload = { document_ids: documentIds, depth };
  if (forceRefresh) {
    payload.force_refresh = true;
  }

  const response = await apiFetch(`${API_BASE_URL}/api/v1/study/visualize/graph`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    if (response.status === 502) {
      throw new Error("The AI couldn't generate a concept visualization right now. Please try again in a moment.");
    }
    throw await parseErrorResponse(response, `Concept visualization failed (status ${response.status})`);
  }

  return response.json();
}
