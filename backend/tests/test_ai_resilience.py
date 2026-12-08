import asyncio
import json
from types import SimpleNamespace

import httpx
import pytest

from app.core.config import settings
from app.services.ai.base_provider import AIProviderError
from app.services.ai.gemini_embedding_provider import GeminiEmbeddingProvider
from app.services.ai.gemini_provider import GeminiProvider
from app.services.ai.openai_compatible_provider import OpenAICompatibleProvider
from app.services.ai.resilience import (
    classify_provider_error,
    compute_backoff_delay,
    parse_model_chain,
)


class _StatusError(Exception):
    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


class _FakeGeminiModels:
    def __init__(self, text_handler=None, embed_handler=None) -> None:
        self._text_handler = text_handler
        self._embed_handler = embed_handler
        self.text_calls: list[str] = []
        self.embed_calls: list[tuple[str, str]] = []

    async def generate_content(self, *, model: str, contents: str):
        self.text_calls.append(model)
        result = self._text_handler(model, contents)
        if asyncio.iscoroutine(result):
            result = await result
        return SimpleNamespace(text=result)

    async def embed_content(self, *, model: str, contents: str, config=None):
        task_type = getattr(config, "task_type", "")
        self.embed_calls.append((model, task_type))
        vector = self._embed_handler(model, contents, task_type)
        if asyncio.iscoroutine(vector):
            vector = await vector
        return SimpleNamespace(embeddings=[SimpleNamespace(values=vector)])


def _make_fake_gemini_client(text_handler=None, embed_handler=None):
    models = _FakeGeminiModels(text_handler=text_handler, embed_handler=embed_handler)
    return SimpleNamespace(aio=SimpleNamespace(models=models)), models


def test_parse_model_chain_preserves_primary_and_deduplicates():
    chain = parse_model_chain(
        "  gemini-primary  ",
        "gemini-3.8-flash, gemini-primary, , gemini-3.5-flash-lite, gemini-3.8-flash ",
    )
    assert chain == [
        "gemini-primary",
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
    ]


def test_classify_provider_error_and_backoff_bounds():
    assert classify_provider_error(_StatusError("503 UNAVAILABLE: high demand", 503)) == "transient"
    assert classify_provider_error(_StatusError("429 RESOURCE_EXHAUSTED: rate limit", 429)) == "transient"
    assert classify_provider_error(TimeoutError("request timed out")) == "transient"
    assert classify_provider_error(asyncio.TimeoutError()) == "transient"
    assert classify_provider_error(httpx.ReadTimeout("timed out")) == "transient"
    assert classify_provider_error(_StatusError("404 NOT_FOUND: model does not exist", 404)) == "model_not_found"
    assert classify_provider_error(Exception("models/legacy-model is not found")) == "model_not_found"
    assert classify_provider_error(_StatusError("401 API_KEY_INVALID", 401)) == "auth"
    assert classify_provider_error(_StatusError("403 PERMISSION_DENIED", 403)) == "auth"
    assert classify_provider_error(_StatusError("400 Invalid argument", 400)) == "fatal"

    assert compute_backoff_delay(0, 0.75) == 0.75
    assert compute_backoff_delay(1, 0.75) == 1.5
    assert compute_backoff_delay(2, 0.75) == 3.0
    assert compute_backoff_delay(5, 0.75, max_delay=4.0) == 4.0


def test_gemini_provider_retries_transient_503_and_succeeds():
    sleep_delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleep_delays.append(delay)

    attempts = {"count": 0}

    def handler(model: str, _contents: str) -> str:
        attempts["count"] += 1
        if attempts["count"] == 1:
            raise _StatusError("503 UNAVAILABLE", status_code=503)
        return "Recovered on retry"

    client, models = _make_fake_gemini_client(text_handler=handler)
    provider = GeminiProvider(
        client=client,
        models=["gemini-primary", "gemini-fallback"],
        max_retries=2,
        base_delay=0.5,
        timeout_seconds=5.0,
        sleep_fn=fake_sleep,
    )

    result = asyncio.run(provider.generate_text("Hello"))
    assert result == "Recovered on retry"
    assert models.text_calls == ["gemini-primary", "gemini-primary"]
    assert sleep_delays == [0.5]


def test_gemini_provider_fails_over_after_primary_exhausts_transient_retries():
    sleep_delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleep_delays.append(delay)

    def handler(model: str, _contents: str) -> str:
        if model == "gemini-primary":
            raise _StatusError("503 UNAVAILABLE", status_code=503)
        return f"Served by {model}"

    client, models = _make_fake_gemini_client(text_handler=handler)
    provider = GeminiProvider(
        client=client,
        models=["gemini-primary", "gemini-secondary"],
        max_retries=2,
        base_delay=0.5,
        timeout_seconds=5.0,
        sleep_fn=fake_sleep,
    )

    result = asyncio.run(provider.generate_text("Explain RAG"))
    assert result == "Served by gemini-secondary"
    # Primary attempted 1 + 2 retries = 3 times; secondary succeeded on first try.
    assert models.text_calls == [
        "gemini-primary",
        "gemini-primary",
        "gemini-primary",
        "gemini-secondary",
    ]
    assert sleep_delays == [0.5, 1.0]


def test_gemini_provider_circuit_breaks_404_model_on_subsequent_calls():
    def handler(model: str, _contents: str) -> str:
        if model == "gemini-dead-404":
            raise _StatusError("404 NOT_FOUND: model retired", status_code=404)
        return f"Response from {model}"

    client, models = _make_fake_gemini_client(text_handler=handler)
    provider = GeminiProvider(
        client=client,
        models=["gemini-dead-404", "gemini-healthy"],
        max_retries=2,
        base_delay=0.0,
        timeout_seconds=5.0,
    )

    first = asyncio.run(provider.generate_text("First call"))
    second = asyncio.run(provider.generate_text("Second call"))

    assert first == "Response from gemini-healthy"
    assert second == "Response from gemini-healthy"
    # Dead model was hit once on first call, never retried, and skipped on second call.
    assert models.text_calls == ["gemini-dead-404", "gemini-healthy", "gemini-healthy"]


def test_gemini_provider_fails_fast_on_auth_error_without_retries_or_fallback():
    sleep_delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleep_delays.append(delay)

    def handler(_model: str, _contents: str) -> str:
        raise _StatusError("401 API_KEY_INVALID", status_code=401)

    client, models = _make_fake_gemini_client(text_handler=handler)
    provider = GeminiProvider(
        client=client,
        models=["gemini-primary", "gemini-fallback"],
        max_retries=2,
        base_delay=0.5,
        timeout_seconds=5.0,
        sleep_fn=fake_sleep,
    )

    with pytest.raises(AIProviderError, match="401 API_KEY_INVALID"):
        asyncio.run(provider.generate_text("Test auth"))

    assert models.text_calls == ["gemini-primary"]
    assert sleep_delays == []


def test_gemini_provider_uses_openai_compatible_failover_when_all_gemini_models_fail():
    captured_requests: list[dict] = []

    def transport_handler(request: httpx.Request) -> httpx.Response:
        captured_requests.append(
            {
                "url": str(request.url),
                "auth": request.headers.get("Authorization"),
                "body": json.loads(request.content.decode("utf-8")),
            }
        )
        return httpx.Response(
            status_code=200,
            json={
                "choices": [
                    {"message": {"content": "Failover OpenRouter answer"}}
                ]
            },
        )

    def gemini_handler(model: str, _contents: str) -> str:
        raise _StatusError(f"503 UNAVAILABLE on {model}", status_code=503)

    client, models = _make_fake_gemini_client(text_handler=gemini_handler)

    async def run_flow() -> str:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(transport_handler)
        ) as http_client:
            backup = OpenAICompatibleProvider(
                base_url="https://openrouter.ai/api/v1",
                api_key="test-openrouter-key",
                model="openrouter/free",
                timeout_seconds=5.0,
                client=http_client,
            )
            provider = GeminiProvider(
                client=client,
                models=["gemini-a", "gemini-b"],
                max_retries=1,
                base_delay=0.0,
                timeout_seconds=5.0,
                fallback_provider=backup,
            )
            return await provider.generate_text("Summarize study notes")

    result = asyncio.run(run_flow())
    assert result == "Failover OpenRouter answer"
    assert models.text_calls == ["gemini-a", "gemini-a", "gemini-b", "gemini-b"]
    assert len(captured_requests) == 1
    assert captured_requests[0]["url"] == "https://openrouter.ai/api/v1/chat/completions"
    assert captured_requests[0]["auth"] == "Bearer test-openrouter-key"
    assert captured_requests[0]["body"]["model"] == "openrouter/free"
    assert captured_requests[0]["body"]["messages"] == [
        {"role": "user", "content": "Summarize study notes"}
    ]


def test_openai_compatible_provider_raises_ai_provider_error_on_bad_http():
    def error_transport(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code=502, text="Bad Gateway")

    async def run_call():
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(error_transport)
        ) as http_client:
            provider = OpenAICompatibleProvider(
                base_url="https://openrouter.ai/api/v1",
                api_key="test-key",
                model="openrouter/free",
                client=http_client,
            )
            return await provider.generate_text("Hello")

    with pytest.raises(AIProviderError, match="HTTP 502"):
        asyncio.run(run_call())


def test_gemini_embedding_provider_recovers_from_transient_503_via_retry():
    sleep_delays: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleep_delays.append(delay)

    attempts = {"count": 0}

    def embed_handler(_model: str, _contents: str, _task_type: str) -> list[float]:
        attempts["count"] += 1
        if attempts["count"] == 1:
            raise _StatusError("503 UNAVAILABLE", status_code=503)
        return [0.25, 0.75, 0.5]

    client, models = _make_fake_gemini_client(embed_handler=embed_handler)
    provider = GeminiEmbeddingProvider(
        client=client,
        max_retries=2,
        base_delay=0.25,
        timeout_seconds=5.0,
        sleep_fn=fake_sleep,
    )

    vector = asyncio.run(provider.embed_query("What is RAG?"))
    assert vector == [0.25, 0.75, 0.5]
    assert len(models.embed_calls) == 2
    assert models.embed_calls[0][1] == "RETRIEVAL_QUERY"
    assert sleep_delays == [0.25]


def test_missing_gemini_api_key_still_raises_runtime_error(monkeypatch):
    monkeypatch.setattr(settings, "gemini_api_key", "")
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY is not set"):
        GeminiProvider()
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY is not set"):
        GeminiEmbeddingProvider()
