import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any, Optional

from google import genai
from google.genai import types

from app.core.config import settings
from app.services.ai.base_provider import AIProviderError
from app.services.ai.embedding_provider import EmbeddingProvider
from app.services.ai.resilience import classify_provider_error, compute_backoff_delay

logger = logging.getLogger(__name__)


class GeminiEmbeddingProvider(EmbeddingProvider):
    """
    Talks to Google's Gemini embedding model via the same google-genai
    SDK GeminiProvider (see gemini_provider.py) uses for text
    generation — same client library, different model and endpoint.

    Important difference from GeminiProvider.generate_text: Gemini's
    embedding endpoint accepts exactly one input text per request (no
    batching multiple chunks into one call the way you might expect
    from generate_content). embedding_service.py calls this once per
    chunk for that reason — see the comment there.
    """

    def __init__(
        self,
        client: Optional[Any] = None,
        max_retries: Optional[int] = None,
        base_delay: Optional[float] = None,
        timeout_seconds: Optional[float] = None,
        sleep_fn: Optional[Callable[[float], Awaitable[None]]] = None,
    ) -> None:
        if client is None and not settings.gemini_api_key:
            # Same reasoning as GeminiProvider: a missing API key is a
            # setup problem for the developer to fix, not a transient
            # AI failure, so it's a RuntimeError rather than an
            # AIProviderError.
            raise RuntimeError(
                "GEMINI_API_KEY is not set. Add it to backend/.env "
                "(see backend/.env.example)."
            )
        self._client = (
            client
            if client is not None
            else genai.Client(api_key=settings.gemini_api_key)
        )
        self._model = settings.gemini_embedding_model
        self._max_retries = (
            settings.ai_max_retries if max_retries is None else max(0, int(max_retries))
        )
        self._base_delay = (
            settings.ai_retry_base_delay_seconds
            if base_delay is None
            else max(0.0, float(base_delay))
        )
        self._timeout_seconds = (
            settings.ai_request_timeout_seconds
            if timeout_seconds is None
            else max(0.01, float(timeout_seconds))
        )
        self._sleep_fn = sleep_fn or asyncio.sleep

    async def _embed(self, text: str, task_type: str) -> list[float]:
        total_attempts = 1 + self._max_retries
        response = None

        for attempt in range(total_attempts):
            try:
                response = await asyncio.wait_for(
                    self._client.aio.models.embed_content(
                        model=self._model,
                        contents=text,
                        config=types.EmbedContentConfig(task_type=task_type),
                    ),
                    timeout=self._timeout_seconds,
                )
                break
            except Exception as error:
                kind = classify_provider_error(error)
                if kind == "transient" and attempt + 1 < total_attempts:
                    logger.warning(
                        "Transient Gemini embedding error (attempt %d/%d): %s",
                        attempt + 1,
                        total_attempts,
                        error,
                    )
                    delay = compute_backoff_delay(attempt, self._base_delay)
                    if delay > 0:
                        await self._sleep_fn(delay)
                    continue
                raise AIProviderError(
                    f"Gemini embedding request failed: {error}"
                ) from error

        if response is None or not response.embeddings:
            raise AIProviderError("Gemini returned no embedding.")

        return list(response.embeddings[0].values)

    async def embed_document(self, text: str) -> list[float]:
        # RETRIEVAL_DOCUMENT tells Gemini this text is something that
        # will be *searched over*, which is what asymmetric embedding
        # means in practice: this and RETRIEVAL_QUERY below produce
        # vectors optimized to be compared against each other, not
        # necessarily against more vectors of their own task_type.
        return await self._embed(text, task_type="RETRIEVAL_DOCUMENT")

    async def embed_query(self, text: str) -> list[float]:
        # RETRIEVAL_QUERY tells Gemini this text is a search question,
        # not stored content — the counterpart to embed_document above.
        return await self._embed(text, task_type="RETRIEVAL_QUERY")
