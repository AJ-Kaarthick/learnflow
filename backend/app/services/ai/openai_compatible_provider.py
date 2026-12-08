from typing import Any, Optional

import httpx

from app.core.config import settings
from app.services.ai.base_provider import AIProvider, AIProviderError


class OpenAICompatibleProvider(AIProvider):
    """
    Optional zero-cost / OpenAI-compatible HTTP chat-completions failover provider
    (for example, OpenRouter free tier). Inactive unless both `base_url` and
    `api_key` are configured.
    """

    def __init__(
        self,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
        timeout_seconds: Optional[float] = None,
        client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        resolved_base = (
            base_url if base_url is not None else settings.ai_fallback_base_url
        ).strip()
        resolved_key = (
            api_key if api_key is not None else settings.ai_fallback_api_key
        ).strip()
        resolved_model = (
            model if model is not None else settings.ai_fallback_model
        ).strip()

        if not resolved_base or not resolved_key:
            raise RuntimeError(
                "OpenAICompatibleProvider requires both AI_FALLBACK_BASE_URL and "
                "AI_FALLBACK_API_KEY to be configured."
            )

        self._base_url = resolved_base.rstrip("/")
        self._api_key = resolved_key
        self._model = resolved_model or "openrouter/free"
        self._timeout_seconds = (
            settings.ai_request_timeout_seconds
            if timeout_seconds is None
            else float(timeout_seconds)
        )
        self._injected_client = client

    async def generate_text(self, prompt: str) -> str:
        endpoint = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self._model,
            "messages": [{"role": "user", "content": prompt}],
        }

        try:
            if self._injected_client is not None:
                response = await self._injected_client.post(
                    endpoint,
                    json=payload,
                    headers=headers,
                    timeout=self._timeout_seconds,
                )
            else:
                async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
                    response = await client.post(
                        endpoint,
                        json=payload,
                        headers=headers,
                    )
        except Exception as error:
            raise AIProviderError(
                f"Fallback OpenAI-compatible request failed: {error}"
            ) from error

        if response.status_code < 200 or response.status_code >= 300:
            raise AIProviderError(
                f"Fallback provider returned HTTP {response.status_code}: "
                f"{response.text[:300]}"
            )

        try:
            data: Any = response.json()
        except Exception as error:
            raise AIProviderError(
                f"Fallback provider returned malformed JSON: {error}"
            ) from error

        if not isinstance(data, dict):
            raise AIProviderError("Fallback provider returned non-object JSON payload.")

        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise AIProviderError("Fallback provider returned no completion choices.")

        first_choice = choices[0]
        if not isinstance(first_choice, dict):
            raise AIProviderError("Fallback provider returned invalid choice shape.")

        message = first_choice.get("message")
        if not isinstance(message, dict):
            raise AIProviderError("Fallback provider returned invalid message shape.")

        content = message.get("content")
        if isinstance(content, list):
            parts = [
                part.get("text", "")
                for part in content
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            ]
            content = "".join(parts)

        if not isinstance(content, str) or not content.strip():
            raise AIProviderError("Fallback provider returned an empty response.")

        return content
