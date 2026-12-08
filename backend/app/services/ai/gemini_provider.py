import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any, Optional

from google import genai

from app.core.config import settings
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.openai_compatible_provider import OpenAICompatibleProvider
from app.services.ai.resilience import (
    classify_provider_error,
    compute_backoff_delay,
    parse_model_chain,
)

logger = logging.getLogger(__name__)


class GeminiProvider(AIProvider):
    """
    Talks to Google's Gemini API via the official google-genai SDK, with:
    - per-request timeout bounds
    - bounded exponential backoff retries on transient failures (429/5xx/timeouts)
    - ordered multi-model Gemini fallback and 404 circuit breaking
    - optional OpenAI-compatible backup failover (when configured)

    Debugging tip: if GEMINI_MODEL starts 404ing again (Google retires
    model IDs on their own schedule, not ours), list what your key can
    actually access:

        from google import genai
        for m in genai.Client(api_key="...").models.list():
            print(m.name)
    """

    _global_unavailable_models: set[str] = set()

    @classmethod
    def reset_unavailable_models(cls) -> None:
        """Clears the process-wide circuit-broken Gemini model cache."""
        cls._global_unavailable_models.clear()

    def __init__(
        self,
        client: Optional[Any] = None,
        models: Optional[list[str]] = None,
        max_retries: Optional[int] = None,
        base_delay: Optional[float] = None,
        timeout_seconds: Optional[float] = None,
        fallback_provider: Optional[AIProvider] = None,
        sleep_fn: Optional[Callable[[float], Awaitable[None]]] = None,
    ) -> None:
        if client is None and not settings.gemini_api_key:
            # A misconfiguration (missing setup), not an AI failure —
            # deliberately NOT an AIProviderError, so it surfaces as a
            # clear 500 telling the developer what to fix, instead of
            # being treated like a transient upstream failure.
            raise RuntimeError(
                "GEMINI_API_KEY is not set. Add it to backend/.env "
                "(see backend/.env.example)."
            )

        self._client = (
            client
            if client is not None
            else genai.Client(api_key=settings.gemini_api_key)
        )
        self._models = (
            [m.strip() for m in models if (m or "").strip()]
            if models is not None
            else parse_model_chain(
                settings.gemini_model, settings.gemini_fallback_models
            )
        )
        if not self._models and settings.gemini_model:
            self._models = [settings.gemini_model]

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

        # Share circuit-breaker cache across production requests (`client is None`),
        # while keeping injected-client unit tests cleanly isolated per instance.
        self._unavailable_models: set[str] = (
            GeminiProvider._global_unavailable_models if client is None else set()
        )

        if fallback_provider is not None:
            self._fallback_provider: Optional[AIProvider] = fallback_provider
        elif (
            (settings.ai_fallback_base_url or "").strip()
            and (settings.ai_fallback_api_key or "").strip()
        ):
            self._fallback_provider = OpenAICompatibleProvider(
                timeout_seconds=self._timeout_seconds
            )
        else:
            self._fallback_provider = None

    async def generate_text(self, prompt: str) -> str:
        tried_models: list[str] = []
        last_error: Optional[Exception] = None
        total_attempts = 1 + self._max_retries

        for model_name in self._models:
            if model_name in self._unavailable_models:
                logger.debug("Skipping circuit-broken Gemini model '%s'.", model_name)
                continue

            tried_models.append(model_name)

            for attempt in range(total_attempts):
                try:
                    response = await asyncio.wait_for(
                        self._client.aio.models.generate_content(
                            model=model_name,
                            contents=prompt,
                        ),
                        timeout=self._timeout_seconds,
                    )
                except Exception as error:
                    last_error = error
                    kind = classify_provider_error(error)

                    if kind == "auth":
                        logger.error(
                            "Gemini auth/permission error on model '%s': %s",
                            model_name,
                            error,
                        )
                        raise AIProviderError(
                            f"Gemini request failed: {error}"
                        ) from error

                    if kind == "model_not_found":
                        self._unavailable_models.add(model_name)
                        logger.warning(
                            "Gemini model '%s' is unavailable (404/not found); "
                            "circuit-breaking and falling back to next model: %s",
                            model_name,
                            error,
                        )
                        break

                    if kind == "transient":
                        logger.warning(
                            "Transient Gemini failure on model '%s' (attempt %d/%d): %s",
                            model_name,
                            attempt + 1,
                            total_attempts,
                            error,
                        )
                        if attempt + 1 < total_attempts:
                            delay = compute_backoff_delay(attempt, self._base_delay)
                            if delay > 0:
                                await self._sleep_fn(delay)
                            continue
                        break

                    # Fatal error (e.g., 400 invalid argument): fail fast.
                    logger.error(
                        "Fatal Gemini error on model '%s': %s", model_name, error
                    )
                    raise AIProviderError(f"Gemini request failed: {error}") from error

                text = getattr(response, "text", None)
                if text and str(text).strip():
                    return text

                last_error = AIProviderError(
                    f"Gemini model '{model_name}' returned an empty response."
                )
                logger.warning(
                    "Gemini model '%s' returned empty text (attempt %d/%d).",
                    model_name,
                    attempt + 1,
                    total_attempts,
                )
                if attempt == 0 and total_attempts > 1:
                    delay = compute_backoff_delay(attempt, self._base_delay)
                    if delay > 0:
                        await self._sleep_fn(delay)
                    continue
                break

        if self._fallback_provider is not None:
            logger.warning(
                "All Gemini models failed or were unavailable (tried: %s); "
                "attempting OpenAI-compatible failover.",
                ", ".join(tried_models) or "none",
            )
            try:
                return await self._fallback_provider.generate_text(prompt)
            except Exception as fallback_error:
                raise AIProviderError(
                    f"Gemini models failed (tried: {', '.join(tried_models) or 'none'}) "
                    f"and backup failover failed: {fallback_error}"
                ) from fallback_error

        if last_error is not None:
            raise AIProviderError(
                f"Gemini request failed across models [{', '.join(tried_models) or 'none'}]: "
                f"{last_error}"
            ) from last_error

        raise AIProviderError(
            "All configured Gemini models are currently unavailable."
        )
