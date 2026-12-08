import asyncio
import re
from typing import Literal, Optional

import httpx

ErrorCategory = Literal["transient", "model_not_found", "auth", "fatal"]

_AUTH_CODE_PATTERN = re.compile(r"\b(401|403)\b")
_NOT_FOUND_CODE_PATTERN = re.compile(r"\b404\b")
_TRANSIENT_CODE_PATTERN = re.compile(r"\b(429|500|502|503|504)\b")


def parse_model_chain(primary_model: str, fallback_models_csv: str = "") -> list[str]:
    """
    Builds a deduplicated, ordered list of model IDs with `primary_model` first.
    Blank entries and extra whitespace are ignored.
    """
    ordered: list[str] = []
    seen: set[str] = set()

    candidates = [primary_model]
    if fallback_models_csv:
        candidates.extend(fallback_models_csv.split(","))

    for raw in candidates:
        model_id = (raw or "").strip()
        if not model_id or model_id in seen:
            continue
        seen.add(model_id)
        ordered.append(model_id)

    return ordered


def _extract_status_code(exc: Exception) -> Optional[int]:
    """Best-effort HTTP status code extraction across SDK and HTTP exceptions."""
    for attr in ("status_code", "code"):
        val = getattr(exc, attr, None)
        if isinstance(val, int):
            return val

    response = getattr(exc, "response", None)
    if response is not None:
        val = getattr(response, "status_code", None)
        if isinstance(val, int):
            return val

    return None


def classify_provider_error(exc: Exception) -> ErrorCategory:
    """
    Classifies an upstream AI exception so providers know whether to:
    - "auth": fail fast without retrying or trying fallback models (401/403)
    - "model_not_found": circuit-break this model ID and try the next model (404)
    - "transient": retry with bounded backoff, then fall over to next model (429/5xx/timeouts)
    - "fatal": fail fast (e.g., 400 invalid argument)
    """
    status_code = _extract_status_code(exc)
    message = str(exc) if exc is not None else ""
    upper = message.upper()
    lower = message.lower()

    if (
        status_code in (401, 403)
        or _AUTH_CODE_PATTERN.search(message)
        or "API_KEY_INVALID" in upper
        or "INVALID_API_KEY" in upper
        or "PERMISSION_DENIED" in upper
        or "UNAUTHENTICATED" in upper
    ):
        return "auth"

    if (
        status_code == 404
        or _NOT_FOUND_CODE_PATTERN.search(message)
        or "NOT_FOUND" in upper
        or "is not found" in lower
        or "does not exist" in lower
    ):
        return "model_not_found"

    if (
        isinstance(exc, (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException, httpx.NetworkError))
        or status_code in (429, 500, 502, 503, 504)
        or _TRANSIENT_CODE_PATTERN.search(message)
        or "UNAVAILABLE" in upper
        or "RESOURCE_EXHAUSTED" in upper
        or "high demand" in lower
        or "overloaded" in lower
        or "rate limit" in lower
    ):
        return "transient"

    return "fatal"


def compute_backoff_delay(
    attempt: int, base_delay: float, max_delay: float = 4.0
) -> float:
    """Computes bounded exponential backoff delay in seconds."""
    safe_attempt = max(0, int(attempt))
    safe_base = max(0.0, float(base_delay))
    safe_max = max(0.0, float(max_delay))
    return min(safe_max, safe_base * (2**safe_attempt))
