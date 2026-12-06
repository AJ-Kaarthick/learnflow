import io
import json

from fastapi.testclient import TestClient
from reportlab.pdfgen import canvas

from app.db.database import SessionLocal
from app.db.models import Document, MindMap
from app.main import app
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.provider_factory import get_ai_provider

VALID_TREE = {
    "title": "Photosynthesis",
    "children": [
        {"title": "Light Reactions", "children": [{"title": "Chlorophyll", "children": []}]},
        {"title": "Calvin Cycle", "children": []},
    ],
}


class FakeMindMapProvider(AIProvider):
    async def generate_text(self, prompt: str) -> str:
        return json.dumps(VALID_TREE)


class FencedMindMapProvider(AIProvider):
    """Simulates a model wrapping the JSON object in markdown fences."""

    async def generate_text(self, prompt: str) -> str:
        return f"```json\n{json.dumps(VALID_TREE)}\n```"


class MissingTitleProvider(AIProvider):
    async def generate_text(self, prompt: str) -> str:
        return json.dumps({"children": [{"title": "Orphan node", "children": []}]})


class FailingAIProvider(AIProvider):
    async def generate_text(self, prompt: str) -> str:
        raise AIProviderError("Simulated provider failure.")


class CountingAIProvider(AIProvider):
    """Records how many times it was actually asked to generate text,
    so a test can assert the AI was never called for a textless
    document."""

    def __init__(self):
        self.call_count = 0

    async def generate_text(self, prompt: str) -> str:
        self.call_count += 1
        return json.dumps(VALID_TREE)


def _make_test_pdf(text: str) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer)
    pdf.drawString(100, 750, text)
    pdf.save()
    return buffer.getvalue()


def _upload_ready_document(client: TestClient) -> str:
    pdf_bytes = _make_test_pdf("Some content to map out.")
    response = client.post(
        "/api/v1/documents/upload",
        files={"file": ("test.pdf", pdf_bytes, "application/pdf")},
    )
    return response.json()["id"]


def _seed_ready_document_with_text(extracted_text: str) -> str:
    """
    Inserts a "ready" Document row directly, with whatever
    `extracted_text` the test needs — same pattern test_rag.py's
    _seed_ready_document_with_text uses; a document whose extraction
    succeeded but found nothing (or only whitespace) isn't something
    the upload endpoint can produce on demand with a real PDF.
    """
    db = SessionLocal()
    try:
        document = Document(
            original_filename="blank.pdf",
            stored_filename="blank.pdf",
            status="ready",
            extracted_text=extracted_text,
        )
        db.add(document)
        db.commit()
        db.refresh(document)
        return document.id
    finally:
        db.close()


def _seed_mindmap(document_id: str, structure: dict) -> None:
    """Inserts a MindMap row directly, bypassing generation — used to
    simulate one that was already persisted (e.g. generated before
    this guard existed)."""
    db = SessionLocal()
    try:
        db.add(MindMap(document_id=document_id, structure=structure))
        db.commit()
    finally:
        db.close()


def test_create_mindmap_returns_parsed_tree():
    app.dependency_overrides[get_ai_provider] = lambda: FakeMindMapProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 201
    body = response.json()
    assert body["structure"]["title"] == "Photosynthesis"
    assert len(body["structure"]["children"]) == 2

    app.dependency_overrides.clear()


def test_create_mindmap_strips_markdown_code_fences():
    app.dependency_overrides[get_ai_provider] = lambda: FencedMindMapProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 201
    assert response.json()["structure"]["title"] == "Photosynthesis"

    app.dependency_overrides.clear()


def test_create_mindmap_is_cached_on_second_call():
    app.dependency_overrides[get_ai_provider] = lambda: FakeMindMapProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    first = client.post(f"/api/v1/documents/{document_id}/mindmap")
    second = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert first.json()["id"] == second.json()["id"]

    app.dependency_overrides.clear()


def test_create_mindmap_returns_502_for_invalid_tree_shape():
    app.dependency_overrides[get_ai_provider] = lambda: MissingTitleProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 502

    app.dependency_overrides.clear()


def test_create_mindmap_returns_502_when_provider_fails():
    app.dependency_overrides[get_ai_provider] = lambda: FailingAIProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 502

    app.dependency_overrides.clear()


def test_create_mindmap_404_for_missing_document():
    app.dependency_overrides[get_ai_provider] = lambda: FakeMindMapProvider()
    client = TestClient(app)

    response = client.post("/api/v1/documents/does-not-exist/mindmap")

    assert response.status_code == 404

    app.dependency_overrides.clear()


def test_get_mindmap_404_before_generation():
    client = TestClient(app)
    document_id = _upload_ready_document(client)

    response = client.get(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 404


def test_create_mindmap_422_for_document_with_no_readable_text():
    """
    A document can reach "ready" (extraction completed without
    raising) while extracted_text is still blank — e.g. a scanned or
    image-only file OCR found no readable characters in. Generating a
    mind map for it should say so clearly rather than sending an empty
    document to the AI, which would otherwise invent a generic
    structure with no real relationship to the document.
    """
    provider = CountingAIProvider()
    app.dependency_overrides[get_ai_provider] = lambda: provider
    client = TestClient(app)
    document_id = _seed_ready_document_with_text("")

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 422
    assert "no readable text" in response.json()["detail"].lower()
    assert provider.call_count == 0

    app.dependency_overrides.clear()


def test_create_mindmap_422_for_whitespace_only_text():
    provider = CountingAIProvider()
    app.dependency_overrides[get_ai_provider] = lambda: provider
    client = TestClient(app)
    document_id = _seed_ready_document_with_text("   \n\t  ")

    response = client.post(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 422
    assert "no readable text" in response.json()["detail"].lower()
    assert provider.call_count == 0

    app.dependency_overrides.clear()


def test_get_mindmap_422_for_document_with_no_readable_text():
    client = TestClient(app)
    document_id = _seed_ready_document_with_text("")

    response = client.get(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 422
    assert "no readable text" in response.json()["detail"].lower()


def test_get_mindmap_422_even_with_a_stale_cached_mindmap():
    """
    A mind map that already exists for a document (e.g. generated
    before this guard existed) must not be served back once the
    document itself has no readable text — GET must refuse the same
    way POST does, not quietly return the stale structure as if it
    were valid, document-derived content.
    """
    document_id = _seed_ready_document_with_text("")
    _seed_mindmap(document_id, {"title": "Stale Root", "children": []})

    client = TestClient(app)
    response = client.get(f"/api/v1/documents/{document_id}/mindmap")

    assert response.status_code == 422
    assert "no readable text" in response.json()["detail"].lower()


class DelayedCountingAIProvider(AIProvider):
    def __init__(self, delay: float = 0.05):
        self.call_count = 0
        self.delay = delay

    async def generate_text(self, prompt: str) -> str:
        self.call_count += 1
        if self.delay > 0:
            import asyncio
            await asyncio.sleep(self.delay)
        return json.dumps(VALID_TREE)


def test_concurrent_create_mindmap_deduplicates_and_persists_single_record():
    import asyncio
    from httpx import ASGITransport, AsyncClient
    from app.core.config import settings

    provider = DelayedCountingAIProvider(delay=0.05)
    app.dependency_overrides[get_ai_provider] = lambda: provider

    client = TestClient(app)
    document_id = _upload_ready_document(client)
    guest_cookie = client.cookies.get(settings.guest_session_cookie_name)
    assert guest_cookie is not None

    async def _make_concurrent_requests():
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            cookies={settings.guest_session_cookie_name: guest_cookie},
        ) as async_client:
            tasks = [
                async_client.post(f"/api/v1/documents/{document_id}/mindmap"),
                async_client.post(f"/api/v1/documents/{document_id}/mindmap"),
            ]
            return await asyncio.gather(*tasks)

    try:
        responses = asyncio.run(_make_concurrent_requests())
        assert len(responses) == 2
        for r in responses:
            assert r.status_code == 201
            assert r.json()["structure"]["title"] == "Photosynthesis"

        assert responses[0].json()["id"] == responses[1].json()["id"]
        assert provider.call_count == 1

        db = SessionLocal()
        try:
            records = db.query(MindMap).filter(MindMap.document_id == document_id).all()
            assert len(records) == 1
        finally:
            db.close()
    finally:
        app.dependency_overrides.clear()


def test_concurrent_create_mindmap_deducts_guest_quota_only_once():
    import asyncio
    from httpx import ASGITransport, AsyncClient
    from app.core.config import settings
    from app.db.models import GuestSession

    provider = DelayedCountingAIProvider(delay=0.05)
    app.dependency_overrides[get_ai_provider] = lambda: provider

    client = TestClient(app)
    document_id = _upload_ready_document(client)
    guest_cookie = client.cookies.get(settings.guest_session_cookie_name)
    assert guest_cookie is not None

    async def _make_concurrent_guest_requests():
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            cookies={settings.guest_session_cookie_name: guest_cookie},
        ) as async_client:
            tasks = [
                async_client.post(f"/api/v1/documents/{document_id}/mindmap"),
                async_client.post(f"/api/v1/documents/{document_id}/mindmap"),
            ]
            return await asyncio.gather(*tasks)

    try:
        responses = asyncio.run(_make_concurrent_guest_requests())
        assert len(responses) == 2
        for r in responses:
            assert r.status_code == 201

        # Check that guest's ai_generation_count was incremented by exactly 1
        db = SessionLocal()
        try:
            guest = db.query(GuestSession).filter(GuestSession.id == guest_cookie).first()
            assert guest is not None
            assert guest.ai_generation_count == 1
        finally:
            db.close()
    finally:
        app.dependency_overrides.clear()


def test_create_mindmap_recovers_gracefully_from_integrity_error():
    from sqlalchemy.exc import IntegrityError
    from app.core.config import settings
    from app.db.database import get_db
    from app.db.models import GuestSession

    client = TestClient(app)
    document_id = _upload_ready_document(client)
    guest_cookie = client.cookies.get(settings.guest_session_cookie_name)
    assert guest_cookie is not None

    winner_id = None
    integrity_error_triggered = False

    def _raced_get_db():
        db = SessionLocal()
        orig_commit = db.commit

        def _raced_commit():
            nonlocal winner_id, integrity_error_triggered
            if any(isinstance(obj, MindMap) for obj in db.new):
                winner_db = SessionLocal()
                try:
                    winner = MindMap(document_id=document_id, structure=VALID_TREE)
                    winner_db.add(winner)
                    winner_db.commit()
                    winner_db.refresh(winner)
                    winner_id = winner.id
                finally:
                    winner_db.close()
                try:
                    return orig_commit()
                except IntegrityError:
                    integrity_error_triggered = True
                    raise
            return orig_commit()

        db.commit = _raced_commit
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_ai_provider] = lambda: FakeMindMapProvider()
    app.dependency_overrides[get_db] = _raced_get_db
    try:
        response = client.post(f"/api/v1/documents/{document_id}/mindmap")
        assert integrity_error_triggered is True
        assert winner_id is not None
        assert response.status_code == 201
        body = response.json()
        assert body["id"] == winner_id
        assert body["structure"]["title"] == "Photosynthesis"

        db = SessionLocal()
        try:
            records = db.query(MindMap).filter(MindMap.document_id == document_id).all()
            assert len(records) == 1
            assert records[0].id == winner_id

            guest = db.query(GuestSession).filter(GuestSession.id == guest_cookie).first()
            assert guest is not None
            assert guest.ai_generation_count == 0
        finally:
            db.close()
    finally:
        app.dependency_overrides.clear()


def test_generate_mindmap_reraises_integrity_error_when_requery_returns_none():
    import asyncio
    import pytest
    from sqlalchemy.exc import IntegrityError
    from app.services.mindmap_service import generate_mindmap_for_document

    document_id = _seed_ready_document_with_text("Mitochondria generate ATP cleanly.")
    db = SessionLocal()
    try:
        document = db.query(Document).filter(Document.id == document_id).first()
        assert document is not None

        orig_rollback = db.rollback
        rollback_called = False

        def _spied_rollback():
            nonlocal rollback_called
            rollback_called = True
            return orig_rollback()

        def _failing_commit():
            raise IntegrityError("INSERT INTO mind_maps ...", {}, Exception("simulated constraint"))

        db.rollback = _spied_rollback
        db.commit = _failing_commit

        with pytest.raises(IntegrityError):
            asyncio.run(generate_mindmap_for_document(document, db, FakeMindMapProvider()))

        assert rollback_called is True
        assert db.query(MindMap).filter(MindMap.document_id == document_id).first() is None
    finally:
        db.close()


def test_mindmap_document_lock_cleans_up_after_concurrent_waiters():
    import asyncio
    from httpx import ASGITransport, AsyncClient
    from app.core.config import settings
    from app.services import mindmap_service

    client = TestClient(app)
    document_id = _upload_ready_document(client)
    guest_cookie = client.cookies.get(settings.guest_session_cookie_name)
    assert guest_cookie is not None

    observed_max_waiters = 0
    observed_entry_id = None
    first_entered = None
    second_waiting_checked = False

    class LockInspectingProvider(AIProvider):
        async def generate_text(self, prompt: str) -> str:
            nonlocal observed_max_waiters, observed_entry_id, second_waiting_checked
            loop = asyncio.get_running_loop()
            if first_entered is not None:
                first_entered.set()
            # Yield cleanly until concurrent waiter has incremented entry.waiters
            for _ in range(100):
                loop_locks = mindmap_service._mindmap_locks.get(loop, {})
                entry = loop_locks.get(document_id)
                if entry is not None:
                    observed_entry_id = id(entry)
                    observed_max_waiters = max(observed_max_waiters, entry.waiters)
                    if entry.waiters >= 2:
                        second_waiting_checked = True
                        break
                await asyncio.sleep(0.005)
            return json.dumps(VALID_TREE)

    provider = LockInspectingProvider()
    app.dependency_overrides[get_ai_provider] = lambda: provider

    async def _run_concurrent():
        nonlocal first_entered
        first_entered = asyncio.Event()
        loop = asyncio.get_running_loop()
        transport = ASGITransport(app=app)
        async with AsyncClient(
            transport=transport,
            base_url="http://test",
            cookies={settings.guest_session_cookie_name: guest_cookie},
        ) as async_client:
            task1 = asyncio.create_task(async_client.post(f"/api/v1/documents/{document_id}/mindmap"))
            await first_entered.wait()
            task2 = asyncio.create_task(async_client.post(f"/api/v1/documents/{document_id}/mindmap"))
            responses = await asyncio.gather(task1, task2)

        # Verify cleanup inside the same running loop
        remaining_loop_locks = mindmap_service._mindmap_locks.get(loop, {})
        assert document_id not in remaining_loop_locks
        return responses

    try:
        responses = asyncio.run(_run_concurrent())
        assert len(responses) == 2
        assert all(r.status_code == 201 for r in responses)
        assert second_waiting_checked is True
        assert observed_max_waiters == 2
        assert observed_entry_id is not None
    finally:
        app.dependency_overrides.clear()


def test_create_mindmap_502_provider_failure_consumes_zero_guest_quota():
    from app.core.config import settings
    from app.db.models import GuestSession

    app.dependency_overrides[get_ai_provider] = lambda: FailingAIProvider()
    client = TestClient(app)
    document_id = _upload_ready_document(client)
    guest_cookie = client.cookies.get(settings.guest_session_cookie_name)
    assert guest_cookie is not None

    try:
        response = client.post(f"/api/v1/documents/{document_id}/mindmap")
        assert response.status_code == 502

        db = SessionLocal()
        try:
            guest = db.query(GuestSession).filter(GuestSession.id == guest_cookie).first()
            assert guest is not None
            assert guest.ai_generation_count == 0
            assert db.query(MindMap).filter(MindMap.document_id == document_id).count() == 0
        finally:
            db.close()
    finally:
        app.dependency_overrides.clear()
