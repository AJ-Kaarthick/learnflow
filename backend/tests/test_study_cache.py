import json
from typing import Any

from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.database import SessionLocal
from app.db.models import Document, GuestSession
from app.main import app
from app.services.ai.base_provider import AIProvider
from app.services.ai.embedding_provider import EmbeddingProvider
from app.services.ai.embedding_provider_factory import get_embedding_provider
from app.services.ai.provider_factory import get_ai_provider
from app.services.study_cache_service import build_study_cache_key


class _FakeEmbeddingProvider(EmbeddingProvider):
    async def embed_document(self, text: str) -> list[float]:
        return [1.0, 0.0]

    async def embed_query(self, text: str) -> list[float]:
        return [1.0, 0.0]


class _CountingAIProvider(AIProvider):
    def __init__(self, doc_ids: list[str]) -> None:
        self.doc_ids = doc_ids
        self.call_count = 0
        self.mode = "visualize"
        self.version = 1

    async def generate_text(self, prompt: str) -> str:
        self.call_count += 1
        if "curriculum" in prompt.lower() or "outline" in prompt.lower():
            return json.dumps(
                {
                    "title": f"Outline v{self.version}",
                    "description": "Structured course outline",
                    "learning_objectives": ["Understand core topics"],
                    "topics": [
                        {
                            "id": "topic-1",
                            "title": "Virtual Memory",
                            "description": "Paging and address translation",
                            "learning_objectives": ["Explain page tables"],
                            "subtopics": [],
                        }
                    ],
                }
            )

        if "topic_title" in prompt or "knowledgeable tutor" in prompt.lower():
            return json.dumps(
                {
                    "explanation": f"Topic deep-dive v{self.version}",
                    "key_terms": [{"term": "Page Table", "definition": "Maps virtual pages"}],
                    "key_takeaways": ["Enables memory isolation"],
                }
            )

        return json.dumps(
            {
                "title": f"Concept Graph v{self.version}",
                "summary": "Core architecture concepts",
                "nodes": [
                    {
                        "id": "n1",
                        "label": "Memory Management",
                        "summary": "Coordinates RAM and virtual addressing",
                        "category": "Architecture",
                        "document_ids": self.doc_ids,
                        "importance": 2.5,
                    },
                    {
                        "id": "n2",
                        "label": "Paging",
                        "summary": "Fixed-size page allocation",
                        "category": "Mechanism",
                        "document_ids": self.doc_ids,
                        "importance": 1.8,
                    },
                ],
                "edges": [
                    {"id": "e1", "source": "n1", "target": "n2", "label": "uses"}
                ],
            }
        )


def _signup_user(client: TestClient, email: str) -> dict[str, Any]:
    resp = client.post(
        "/api/v1/auth/signup",
        json={"email": email, "password": "StrongPassword123!"},
    )
    assert resp.status_code in (200, 201), resp.text
    return resp.json()


def _seed_ready_doc(
    filename: str = "os_notes.pdf",
    owner_type: str | None = None,
    owner_id: str | None = None,
) -> str:
    db = SessionLocal()
    try:
        doc = Document(
            original_filename=filename,
            stored_filename=f"stored_{filename}",
            extracted_text=(
                "Virtual memory provides process isolation through page tables, "
                "translation lookaside buffers, and demand paging mechanisms. " * 6
            ),
            status="ready",
            owner_type=owner_type,
            owner_id=owner_id,
        )
        db.add(doc)
        db.commit()
        db.refresh(doc)
        return doc.id
    finally:
        db.close()


def test_build_study_cache_key_is_deterministic_and_sensitive_to_dimensions():
    k1 = build_study_cache_key("visualize_graph", ["doc-b", "doc-a"], depth="standard")
    k2 = build_study_cache_key("visualize_graph", ["doc-a", "doc-b", "doc-a"], depth="standard")
    k_depth = build_study_cache_key("visualize_graph", ["doc-a", "doc-b"], depth="in-depth")
    k_type = build_study_cache_key("learn_outline", ["doc-a", "doc-b"], depth="standard")
    k_topic_1 = build_study_cache_key(
        "learn_topic",
        ["doc-a"],
        depth="standard",
        extra={"topic_id": "t1", "action": None},
    )
    k_topic_2 = build_study_cache_key(
        "learn_topic",
        ["doc-a"],
        depth="standard",
        extra={"topic_id": "t1", "action": "simplify"},
    )

    assert len(k1) == 64
    assert k1 == k2
    assert k1 != k_depth
    assert k1 != k_type
    assert k_topic_1 != k_topic_2


def test_visualize_graph_cache_lifecycle_and_force_refresh():
    doc_a = _seed_ready_doc("doc_a.pdf")
    doc_b = _seed_ready_doc("doc_b.pdf")
    fake_ai = _CountingAIProvider([doc_a, doc_b])

    app.dependency_overrides[get_ai_provider] = lambda: fake_ai
    app.dependency_overrides[get_embedding_provider] = lambda: _FakeEmbeddingProvider()
    client = TestClient(app)

    try:
        # 1. GET before generation returns 404
        miss = client.get(
            "/api/v1/study/visualize/graph",
            params=[("document_ids", doc_a), ("document_ids", doc_b), ("depth", "standard")],
        )
        assert miss.status_code == 404

        # 2. First POST generates via AI & persists cache
        first_post = client.post(
            "/api/v1/study/visualize/graph",
            json={"document_ids": [doc_a, doc_b], "depth": "standard"},
        )
        assert first_post.status_code == 200
        assert first_post.json()["title"] == "Concept Graph v1"
        assert fake_ai.call_count == 1

        # 3. GET with reversed document order returns cached 200 without invoking AI
        hit_get = client.get(
            "/api/v1/study/visualize/graph",
            params=[("document_ids", doc_b), ("document_ids", doc_a), ("depth", "standard")],
        )
        assert hit_get.status_code == 200
        assert hit_get.json()["title"] == "Concept Graph v1"
        assert fake_ai.call_count == 1

        # 4. Second POST hits cache with 0 extra AI calls and 0 extra guest quota burned
        guest_id = client.cookies.get(settings.guest_session_cookie_name)
        assert guest_id is not None
        db = SessionLocal()
        try:
            quota_after_first = (
                db.query(GuestSession).filter(GuestSession.id == guest_id).first().ai_generation_count
            )
            assert quota_after_first == 1
        finally:
            db.close()

        second_post = client.post(
            "/api/v1/study/visualize/graph",
            json={"document_ids": [doc_b, doc_a], "depth": "standard"},
        )
        assert second_post.status_code == 200
        assert second_post.json()["title"] == "Concept Graph v1"
        assert fake_ai.call_count == 1

        db = SessionLocal()
        try:
            quota_after_cached_post = (
                db.query(GuestSession).filter(GuestSession.id == guest_id).first().ai_generation_count
            )
            assert quota_after_cached_post == 1
        finally:
            db.close()

        # 5. POST with force_refresh=True bypasses cache, calls AI, and overwrites stored cache
        fake_ai.version = 2
        refreshed_post = client.post(
            "/api/v1/study/visualize/graph",
            json={"document_ids": [doc_a, doc_b], "depth": "standard", "force_refresh": True},
        )
        assert refreshed_post.status_code == 200
        assert refreshed_post.json()["title"] == "Concept Graph v2"
        assert fake_ai.call_count == 2

        after_refresh_get = client.get(
            "/api/v1/study/visualize/graph",
            params=[("document_ids", doc_a), ("document_ids", doc_b), ("depth", "standard")],
        )
        assert after_refresh_get.status_code == 200
        assert after_refresh_get.json()["title"] == "Concept Graph v2"
        assert fake_ai.call_count == 2
    finally:
        app.dependency_overrides.clear()


def test_learn_outline_and_topic_cache_lifecycle_and_force_refresh():
    doc_id = _seed_ready_doc("learn_cache.pdf")
    fake_ai = _CountingAIProvider([doc_id])

    app.dependency_overrides[get_ai_provider] = lambda: fake_ai
    app.dependency_overrides[get_embedding_provider] = lambda: _FakeEmbeddingProvider()
    client = TestClient(app)

    try:
        # Outline GET -> 404 before generation
        outline_miss = client.get(
            "/api/v1/study/learn/outline",
            params=[("document_ids", doc_id), ("depth", "standard")],
        )
        assert outline_miss.status_code == 404

        # Topic GET -> 404 before generation
        topic_miss = client.get(
            "/api/v1/study/learn/topic",
            params=[
                ("document_ids", doc_id),
                ("topic_id", "topic-1"),
                ("topic_title", "Virtual Memory"),
                ("depth", "standard"),
            ],
        )
        assert topic_miss.status_code == 404

        # Outline POST -> generates v1
        post_outline = client.post(
            "/api/v1/study/learn/outline",
            json={"document_ids": [doc_id], "depth": "standard"},
        )
        assert post_outline.status_code == 200
        assert post_outline.json()["title"] == "Outline v1"
        assert fake_ai.call_count == 1

        # Outline GET & second POST both hit cache
        assert (
            client.get(
                "/api/v1/study/learn/outline",
                params=[("document_ids", doc_id), ("depth", "standard")],
            ).json()["title"]
            == "Outline v1"
        )
        assert (
            client.post(
                "/api/v1/study/learn/outline",
                json={"document_ids": [doc_id], "depth": "standard"},
            ).json()["title"]
            == "Outline v1"
        )
        assert fake_ai.call_count == 1

        # Topic POST -> generates v1
        post_topic = client.post(
            "/api/v1/study/learn/topic",
            json={
                "document_ids": [doc_id],
                "topic_id": "topic-1",
                "topic_title": "Virtual Memory",
                "depth": "standard",
            },
        )
        assert post_topic.status_code == 200
        assert post_topic.json()["explanation"] == "Topic deep-dive v1"
        assert fake_ai.call_count == 2

        # Topic GET & second POST hit cache
        topic_hit_get = client.get(
            "/api/v1/study/learn/topic",
            params=[
                ("document_ids", doc_id),
                ("topic_id", "topic-1"),
                ("topic_title", "Virtual Memory"),
                ("depth", "standard"),
            ],
        )
        assert topic_hit_get.status_code == 200
        assert topic_hit_get.json()["explanation"] == "Topic deep-dive v1"

        topic_hit_post = client.post(
            "/api/v1/study/learn/topic",
            json={
                "document_ids": [doc_id],
                "topic_id": "topic-1",
                "topic_title": "Virtual Memory",
                "depth": "standard",
            },
        )
        assert topic_hit_post.status_code == 200
        assert fake_ai.call_count == 2

        # force_refresh=True regenerates both outline & topic cleanly
        fake_ai.version = 2
        refreshed_outline = client.post(
            "/api/v1/study/learn/outline",
            json={"document_ids": [doc_id], "depth": "standard", "force_refresh": True},
        )
        assert refreshed_outline.status_code == 200
        assert refreshed_outline.json()["title"] == "Outline v2"
        assert fake_ai.call_count == 3

        refreshed_topic = client.post(
            "/api/v1/study/learn/topic",
            json={
                "document_ids": [doc_id],
                "topic_id": "topic-1",
                "topic_title": "Virtual Memory",
                "depth": "standard",
                "force_refresh": True,
            },
        )
        assert refreshed_topic.status_code == 200
        assert refreshed_topic.json()["explanation"] == "Topic deep-dive v2"
        assert fake_ai.call_count == 4
    finally:
        app.dependency_overrides.clear()


def test_cached_study_artifacts_enforce_owner_isolation():
    client_a = TestClient(app)
    user_a = _signup_user(client_a, "cache_owner_a@example.com")
    owned_doc_id = _seed_ready_doc(
        "user_a_doc.pdf", owner_type="user", owner_id=user_a["id"]
    )
    shared_legacy_doc_id = _seed_ready_doc("shared_legacy.pdf")

    fake_ai = _CountingAIProvider([owned_doc_id])
    app.dependency_overrides[get_ai_provider] = lambda: fake_ai
    app.dependency_overrides[get_embedding_provider] = lambda: _FakeEmbeddingProvider()

    try:
        # User A generates cached graphs for both their owned doc and a legacy unowned doc
        assert (
            client_a.post(
                "/api/v1/study/visualize/graph",
                json={"document_ids": [owned_doc_id], "depth": "standard"},
            ).status_code
            == 200
        )
        assert (
            client_a.post(
                "/api/v1/study/visualize/graph",
                json={"document_ids": [shared_legacy_doc_id], "depth": "standard"},
            ).status_code
            == 200
        )

        # Distinct User B and Guest B cannot read User A's cached graph for either document
        client_b = TestClient(app)
        _signup_user(client_b, "cache_owner_b@example.com")

        guest_b = TestClient(app)

        for other_client in (client_b, guest_b):
            assert (
                other_client.get(
                    "/api/v1/study/visualize/graph",
                    params=[("document_ids", owned_doc_id), ("depth", "standard")],
                ).status_code
                == 404
            )
            assert (
                other_client.get(
                    "/api/v1/study/visualize/graph",
                    params=[("document_ids", shared_legacy_doc_id), ("depth", "standard")],
                ).status_code
                == 404
            )
    finally:
        app.dependency_overrides.clear()
