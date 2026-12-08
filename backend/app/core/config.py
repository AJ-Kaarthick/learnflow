from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """
    Typed application settings.

    Every value here can be overridden by an environment variable of the
    same name (case-insensitive), which pydantic-settings reads from a
    .env file automatically. This means secrets (like API keys) never
    get hardcoded into the source code, so they never end up on GitHub.
    """

    app_env: str = "development"
    database_url: str = "sqlite:///./learnflow.db"

    # Which AI provider to use. The factory in services/ai/provider_factory.py
    # reads this to decide which provider class to instantiate.
    ai_provider: str = "gemini"
    gemini_api_key: str = ""
    # Google regularly retires older Gemini model IDs — this exact
    # error (a working model suddenly 404ing) will happen again. When
    # it does: check https://ai.google.dev/gemini-api/docs/models for
    # the current lineup, or call provider.list_models() (see note in
    # gemini_provider.py) to see what your specific key can access.
    gemini_model: str = "gemini-3.1-flash-lite"

    # Ordered comma-separated Gemini fallback models tried after `gemini_model`
    # when transient failures or retired 404 models occur.
    gemini_fallback_models: str = "gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"

    # Resilience controls for upstream AI calls (timeouts, bounded retries, backoff).
    ai_request_timeout_seconds: float = 45.0
    ai_max_retries: int = 2
    ai_retry_base_delay_seconds: float = 0.75

    # Optional OpenAI-compatible backup failover (e.g., OpenRouter free tier).
    # Remains inactive unless both base URL and API key are configured.
    ai_fallback_base_url: str = ""
    ai_fallback_api_key: str = ""
    ai_fallback_model: str = "openrouter/free"

    # Separate from gemini_model because embedding models and text
    # generation models are different product lines that version on
    # their own schedules — Gemini has shipped many generations of
    # chat models against a single stable embedding model. See
    # gemini_embedding_provider.py for how this is used.
    gemini_embedding_model: str = "gemini-embedding-001"

    # Which OCR engine to use for scanned PDFs and images. The factory
    # in services/ocr/ocr_engine_factory.py reads this to decide which
    # engine class to instantiate — same "typed setting picks a class
    # out of a small registry" pattern as ai_provider above.
    ocr_engine: str = "tesseract"

    # The frontend's origin, used to configure CORS below.
    frontend_origin: str = "http://localhost:5173"

    # V3 Milestone 1 Phase 1: guest identity/session foundation (see
    # app/api/deps.py and app/services/guest_session_service.py).
    #
    # How long a guest session stays valid with no activity before
    # it's treated as expired. 30-60 minutes is a reasonable range for
    # a study session someone might step away from briefly; 45 splits
    # the difference. Sliding: any request that resolves to a session
    # bumps its clock back to zero (see
    # guest_session_service.touch_guest_session), so this is "minutes
    # since last activity", not "minutes since the session started".
    guest_session_inactivity_minutes: int = 45

    # The cookie name the guest session token is stored under. Kept
    # configurable (rather than a bare string literal at each call
    # site) for the same reason every other cross-cutting value in
    # this file is a setting -- one place to change it, e.g. if a
    # later environment needs to namespace it further.
    guest_session_cookie_name: str = "learnflow_guest_session"

    # Whether the guest session cookie requires HTTPS to be sent.
    # False by default so local development (plain http://localhost)
    # keeps working with zero setup, matching this file's existing
    # "safe default value consistent with the existing configuration
    # architecture" convention. Should be set True (via the
    # GUEST_SESSION_COOKIE_SECURE env var) in any real deployment --
    # see the `samesite` setting below, which forces this in practice
    # once frontend and backend are on different sites.
    guest_session_cookie_secure: bool = False

    # "lax" is correct for local dev, where the frontend
    # (localhost:5173) and backend (localhost:8000) are different
    # origins but the same *site* (SameSite is computed from the
    # registrable domain, not the full origin, and "localhost" has
    # none to register) -- Lax cookies are still sent on these
    # cross-origin, same-site requests. A production deployment on two
    # genuinely different domains is cross-*site*, which needs "none"
    # here -- and per the cookie spec, SameSite=None is only honored
    # by browsers when `Secure` is also set, so
    # guest_session_cookie_secure must be switched to True alongside
    # this.
    guest_session_cookie_samesite: str = "lax"

    # V3 Milestone 1 Phase 2: account authentication (see
    # app/services/user_session_service.py and app/api/v1/routes_auth.py).
    #
    # How long an authenticated session stays valid with no activity.
    # Much longer than a guest session's 45 minutes on purpose: an
    # authenticated session's entire point is "stay signed in across a
    # normal browser refresh, and across coming back tomorrow" --
    # forcing a re-login on the same short inactivity window as a
    # guest would defeat that. 30 days, sliding on activity (see
    # user_session_service.touch_user_session), matches the "remember
    # me by default" behavior most account-based products use.
    user_session_inactivity_days: int = 30

    # The cookie name the authenticated session token is stored under.
    # Deliberately a different cookie from guest_session_cookie_name
    # (not a shared one with a "type" field) -- see UserSession's
    # docstring in db/models.py for why these are two separate
    # credentials with two separate lifetimes.
    user_session_cookie_name: str = "learnflow_user_session"

    # V3 Milestone 1 Phase 3: guest usage limits (see
    # app/services/guest_limit_service.py). Centralized here rather
    # than scattered as magic numbers across routes, per this phase's
    # brief -- changing a limit is a one-line edit (or an env var) in
    # exactly one place. Nothing here is a deeply-researched product
    # number -- the brief is explicit that if exact limits aren't
    # already defined elsewhere in the project (they aren't: nothing
    # before this phase counted or capped guest usage at all), a
    # "minimal sensible" default is fine as long as it's centralized
    # and clearly reported. These three are that: enough for someone
    # to genuinely try LearnFlow as a guest, small enough that there's
    # a real reason to create an account.
    #
    # Every limit here applies only to guest identities -- see
    # guest_limit_service.enforce_limit, which is a no-op for an
    # authenticated User -- so none of these ever throttle a signed-in
    # account.
    guest_max_documents: int = 3
    guest_max_ai_generations: int = 5
    guest_max_chat_messages: int = 15

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


# A single shared instance. Other modules import `settings` from here
# rather than constructing their own Settings() — that way the .env
# file is only read once, and every part of the app sees the same values.
settings = Settings()
