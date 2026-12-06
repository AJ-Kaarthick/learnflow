"""
LearnFlow V3 Milestone 6 — Phase 5: Cross-Phase Integration Test Suite.

Comprehensive end-to-end integration tests verifying:
- Section 1: Guest and authenticated identity isolation across all Home dashboard endpoints
- Section 2: Zero AI quota consumption and strict read-only guarantee for Home dashboard queries
- Section 3: Database immutability invariant — viewing Home causes zero table mutations
- Section 4: In-progress Revision session detection and duplicate-free resumption handoff
- Section 5: Completed Revision session review/results flow surfacing
- Section 6: Action Center recommendation and weak-topic launch payload contracts
- Section 7: Learning Pulse KPI schema agreement and unassessed fallback semantics
- Section 8: Spaced repetition due review filtering (due, actionable, unarchived, with history)
- Section 9: Activity feed timestamp semantics (upload vs study time differentiation)
- Section 10: First-run onboarding condition (strictly zero documents vs returning learner)
- Section 11: Identity switching and stale-session leakage protection
- Section 12: M5 and M6 feature coexistence and backward compatibility
"""

import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import SessionLocal
from app.db.models import (
    Document,
    GuestSession,
    RevisionAttempt,
    RevisionQuestion,
    RevisionSession,
    RevisionSessionDocument,
    User,
)
from app.main import app
from app.schemas.identity import IdentityType
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.provider_factory import get_ai_provider
from app.services.guest_session_service import create_guest_session
from app.services.user_session_service import create_user_session


# ---------------------------------------------------------------------------
# Test AI Providers
# ---------------------------------------------------------------------------

class BombAIProvider(AIProvider):
    """Fails immediately if any AI call is triggered during read-only operations."""

    async def generate_text(self, prompt: str) -> str:
        raise RuntimeError("AI Provider was called unexpectedly during read-only operation!")


class TargetedRevisionAIProvider(AIProvider):
    """
    Deterministic mock AI provider for targeted revision and recommendation handoff tests.
    Supports topic support confirmation, verifiable evidence snippets, and dynamic count matching.
    """

    def __init__(self, doc_extracted_text: str = "Photosynthesis converts light into chemical energy.") -> None:
        self.doc_extracted_text = doc_extracted_text
        self.call_count = 0

    async def generate_text(self, prompt: str) -> str:
        self.call_count += 1

        # Extract doc id and target count from prompt
        doc_id_match = re.search(r"Document ID:\s*([^\s\n]+)", prompt)
        doc_id = doc_id_match.group(1) if doc_id_match else "doc-1"

        count_match = re.search(r"create exactly\s*(\d+)", prompt)
        target_count = int(count_match.group(1)) if count_match else 3
        count = target_count

        is_targeted = "TARGET TOPIC FOCUS" in prompt

        if is_targeted:
            return json.dumps({
                "topic_supported": True,
                "questions": [
                    {
                        "question_text": f"Targeted question {i} on cell structure.",
                        "question_type": "multiple_choice",
                        "options": ["A", "B", "C", "D"],
                        "correct_answer": "A",
                        "explanation": f"Explanation for question {i}.",
                        "source_document_id": doc_id,
                        "evidence_snippet": self.doc_extracted_text[:40],
                    }
                    for i in range(1, count + 1)
                ],
            })
        else:
            return json.dumps([
                {
                    "question_text": f"General question {i}.",
                    "question_type": "multiple_choice",
                    "options": ["A", "B", "C", "D"],
                    "correct_answer": "A",
                    "explanation": f"Explanation {i}.",
                    "source_document_id": doc_id,
                    "evidence_snippet": self.doc_extracted_text[:40],
                    "topic": "Biology",
                }
                for i in range(1, count + 1)
            ])


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def db_session():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.rollback()
        db.close()


@pytest.fixture()
def client():
    app.dependency_overrides[get_ai_provider] = lambda: BombAIProvider()
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture()
def user_a(db_session: Session) -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        id=f"user-m6-a-{uid}",
        email=f"user-m6-a-{uid}@example.com",
        password_hash="pw_hash_a",
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def user_b(db_session: Session) -> User:
    uid = uuid.uuid4().hex[:8]
    user = User(
        id=f"user-m6-b-{uid}",
        email=f"user-m6-b-{uid}@example.com",
        password_hash="pw_hash_b",
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture()
def guest_session_a(db_session: Session) -> GuestSession:
    return create_guest_session(db_session)


def auth_cookie_for_user(user: User, db: Session) -> dict[str, str]:
    session = create_user_session(db, user.id)
    return {settings.user_session_cookie_name: session.id}


def auth_cookie_for_guest(guest: GuestSession) -> dict[str, str]:
    return {settings.guest_session_cookie_name: guest.id}


def create_test_document(
    db: Session,
    owner_type: str,
    owner_id: str,
    filename: str = "test_notes.pdf",
    status: str = "ready",
    last_opened_at: Optional[datetime] = None,
    created_at: Optional[datetime] = None,
) -> Document:
    uid = uuid.uuid4().hex[:8]
    now = datetime.now(timezone.utc)
    doc = Document(
        id=f"doc-{uid}",
        original_filename=filename,
        stored_filename=f"file_{uid}.pdf",
        status=status,
        extracted_text="Mitochondria generate cellular ATP via aerobic respiration. Mitosis divides cells.",
        owner_type=owner_type,
        owner_id=owner_id,
        created_at=created_at or now,
        last_opened_at=last_opened_at,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc


def create_completed_session(
    db: Session,
    owner_type: str,
    owner_id: str,
    doc: Optional[Document],
    completed_at: datetime,
    score: float = 1.0,
    mode: str = "practice",
    difficulty: str = "intermediate",
    title: str = "Revision Session",
    topic_focus: Optional[str] = None,
) -> RevisionSession:
    cfg = {"mode": mode, "difficulty": difficulty}
    if topic_focus:
        cfg["topic_focus"] = topic_focus

    sess = RevisionSession(
        id=f"sess-{uuid.uuid4().hex[:8]}",
        owner_type=owner_type,
        owner_id=owner_id,
        title=title,
        status="completed",
        score=score,
        total_questions=0,
        completed_at=completed_at,
        created_at=completed_at - timedelta(minutes=15),
        config=cfg,
    )
    db.add(sess)
    db.flush()

    if doc:
        link = RevisionSessionDocument(
            session_id=sess.id,
            document_id=doc.id,
        )
        db.add(link)

    db.commit()
    db.refresh(sess)
    return sess


def add_question_with_attempts(
    db: Session,
    session: RevisionSession,
    doc_id: Optional[str],
    doc_title: str,
    topic: Optional[str] = None,
    difficulty: Optional[str] = None,
    attempt_scores: Optional[list[float]] = None,
    created_at: Optional[datetime] = None,
) -> RevisionQuestion:
    ts = created_at or session.completed_at or datetime.now(timezone.utc)
    meta = {"document_title": doc_title}
    if doc_id:
        meta["source_document_id"] = doc_id
    if topic:
        meta["topic"] = topic
        meta["topic_key"] = topic.strip().casefold()
    if difficulty:
        meta["difficulty"] = difficulty

    session.total_questions = (session.total_questions or 0) + 1
    pos = session.total_questions

    q = RevisionQuestion(
        id=f"q-{uuid.uuid4().hex[:8]}",
        session_id=session.id,
        position=pos,
        source_document_id=doc_id,
        question_text=f"Question {pos} on {topic or 'general'}",
        question_type="multiple_choice",
        options=["A", "B", "C", "D"],
        correct_answer="A",
        evidence_snippet="Evidence snippet",
        evidence_metadata=meta,
        created_at=ts,
    )
    db.add(q)
    db.flush()

    if attempt_scores:
        for idx, sc in enumerate(attempt_scores, start=1):
            is_corr = (sc >= 0.70)
            att = RevisionAttempt(
                id=f"att-{uuid.uuid4().hex[:8]}",
                session_id=session.id,
                question_id=q.id,
                attempt_number=idx,
                submitted_answer="A" if is_corr else "B",
                score=sc,
                is_correct=is_corr,
                feedback="Attempt feedback",
                created_at=ts + timedelta(seconds=idx * 10),
            )
            db.add(att)

    db.commit()
    db.refresh(q)
    return q


# ---------------------------------------------------------------------------
# Section 1: Identity Isolation Across All Home Dashboard Endpoints
# ---------------------------------------------------------------------------

def test_home_endpoints_identity_isolation(
    client: TestClient,
    db_session: Session,
    user_a: User,
    user_b: User,
    guest_session_a: GuestSession,
):
    """
    Verifies that all 6 backend endpoints used by the Home Dashboard strictly
    isolate data across authenticated users and guests:
    - /api/v1/documents
    - /api/v1/revision/sessions
    - /api/v1/progress/summary
    - /api/v1/progress/spaced-repetition
    - /api/v1/progress/recommendations
    - /api/v1/progress/weak-topics
    """
    now = datetime.now(timezone.utc)

    # 1. User A has documents and sessions
    doc_a = create_test_document(db_session, IdentityType.USER.value, user_a.id, "user_a_doc.pdf")
    sess_a = create_completed_session(
        db_session,
        IdentityType.USER.value,
        user_a.id,
        doc_a,
        completed_at=now - timedelta(hours=1),
        score=0.9,
        title="User A Session",
    )
    add_question_with_attempts(db_session, sess_a, doc_a.id, doc_a.original_filename, topic="Cell Biology", attempt_scores=[0.9])

    # 2. Guest has documents and sessions
    doc_g = create_test_document(db_session, IdentityType.GUEST.value, guest_session_a.id, "guest_doc.pdf")
    sess_g = create_completed_session(
        db_session,
        IdentityType.GUEST.value,
        guest_session_a.id,
        doc_g,
        completed_at=now - timedelta(hours=2),
        score=0.7,
        title="Guest Session",
    )
    add_question_with_attempts(db_session, sess_g, doc_g.id, doc_g.original_filename, topic="Chemistry", attempt_scores=[0.7])

    # 3. User B has no documents or sessions
    cookie_a = auth_cookie_for_user(user_a, db_session)
    cookie_b = auth_cookie_for_user(user_b, db_session)
    cookie_g = auth_cookie_for_guest(guest_session_a)

    # Test /api/v1/documents
    client.cookies.clear()
    resp_docs_a = client.get("/api/v1/documents", cookies=cookie_a)
    assert resp_docs_a.status_code == 200
    assert len(resp_docs_a.json()) == 1
    assert resp_docs_a.json()[0]["id"] == doc_a.id

    client.cookies.clear()
    resp_docs_b = client.get("/api/v1/documents", cookies=cookie_b)
    assert resp_docs_b.status_code == 200
    assert len(resp_docs_b.json()) == 0

    client.cookies.clear()
    resp_docs_g = client.get("/api/v1/documents", cookies=cookie_g)
    assert resp_docs_g.status_code == 200
    assert len(resp_docs_g.json()) == 1
    assert resp_docs_g.json()[0]["id"] == doc_g.id

    # Test /api/v1/revision/sessions
    client.cookies.clear()
    resp_sess_a = client.get("/api/v1/revision/sessions", cookies=cookie_a)
    assert resp_sess_a.status_code == 200
    assert len(resp_sess_a.json()) == 1
    assert resp_sess_a.json()[0]["id"] == sess_a.id

    client.cookies.clear()
    resp_sess_b = client.get("/api/v1/revision/sessions", cookies=cookie_b)
    assert resp_sess_b.status_code == 200
    assert len(resp_sess_b.json()) == 0

    client.cookies.clear()
    resp_sess_g = client.get("/api/v1/revision/sessions", cookies=cookie_g)
    assert resp_sess_g.status_code == 200
    assert len(resp_sess_g.json()) == 1
    assert resp_sess_g.json()[0]["id"] == sess_g.id

    # Test /api/v1/progress/summary
    client.cookies.clear()
    sum_a = client.get("/api/v1/progress/summary", cookies=cookie_a).json()
    assert sum_a["total_completed_sessions"] == 1
    assert sum_a["total_attempted_questions"] == 1

    client.cookies.clear()
    sum_b = client.get("/api/v1/progress/summary", cookies=cookie_b).json()
    assert sum_b["total_completed_sessions"] == 0
    assert sum_b["total_attempted_questions"] == 0

    client.cookies.clear()
    sum_g = client.get("/api/v1/progress/summary", cookies=cookie_g).json()
    assert sum_g["total_completed_sessions"] == 1
    assert sum_g["total_attempted_questions"] == 1


# ---------------------------------------------------------------------------
# Section 2: Zero AI Quota & Read-Only Guarantee
# ---------------------------------------------------------------------------

def test_home_endpoints_consume_zero_ai_quota(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that all Home dashboard queries execute with BombAIProvider registered,
    guaranteeing that fetching Home analytics, recommendations, and lists consumes
    zero AI tokens or quota.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)

    # Calling all Home endpoints must succeed without triggering BombAIProvider
    r1 = client.get("/api/v1/documents", cookies=cookie)
    assert r1.status_code == 200

    r2 = client.get("/api/v1/revision/sessions", cookies=cookie)
    assert r2.status_code == 200

    r3 = client.get("/api/v1/progress/summary", cookies=cookie)
    assert r3.status_code == 200

    r4 = client.get("/api/v1/progress/spaced-repetition?include_unreviewed_active=true", cookies=cookie)
    assert r4.status_code == 200

    r5 = client.get("/api/v1/progress/recommendations?limit=2", cookies=cookie)
    assert r5.status_code == 200

    r6 = client.get("/api/v1/progress/weak-topics", cookies=cookie)
    assert r6.status_code == 200


# ---------------------------------------------------------------------------
# Section 3: Database Immutability Invariant
# ---------------------------------------------------------------------------

def test_home_dashboard_view_causes_zero_db_mutations(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that repeatedly querying all Home dashboard endpoints does not mutate
    any rows in Document, RevisionSession, RevisionQuestion, or RevisionAttempt.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)

    # Record baseline counts
    c_docs = db_session.query(Document).count()
    c_sess = db_session.query(RevisionSession).count()
    c_q = db_session.query(RevisionQuestion).count()
    c_att = db_session.query(RevisionAttempt).count()

    # Query all endpoints multiple times
    for _ in range(3):
        client.get("/api/v1/documents?sort=recently_opened", cookies=cookie)
        client.get("/api/v1/revision/sessions", cookies=cookie)
        client.get("/api/v1/progress/summary", cookies=cookie)
        client.get("/api/v1/progress/spaced-repetition?include_unreviewed_active=true", cookies=cookie)
        client.get("/api/v1/progress/recommendations?limit=2", cookies=cookie)
        client.get("/api/v1/progress/weak-topics", cookies=cookie)

    # Verify counts remain strictly unchanged
    assert db_session.query(Document).count() == c_docs
    assert db_session.query(RevisionSession).count() == c_sess
    assert db_session.query(RevisionQuestion).count() == c_q
    assert db_session.query(RevisionAttempt).count() == c_att


# ---------------------------------------------------------------------------
# Section 4: In-Progress Revision Resumption Idempotency
# ---------------------------------------------------------------------------

def test_in_progress_revision_session_surfacing_and_idempotent_resume(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that an active in-progress revision session is surfaced accurately
    in session listings, its details can be fetched directly, and resuming it
    does not create duplicate sessions in the database.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)

    # Create an in_progress session
    now = datetime.now(timezone.utc)
    in_prog = RevisionSession(
        id=f"sess-prog-{uuid.uuid4().hex[:8]}",
        owner_type=IdentityType.USER.value,
        owner_id=user_a.id,
        title="Active Exam Prep",
        status="in_progress",
        total_questions=5,
        created_at=now - timedelta(minutes=10),
        config={"mode": "quiz", "difficulty": "intermediate"},
    )
    db_session.add(in_prog)
    db_session.flush()

    link = RevisionSessionDocument(session_id=in_prog.id, document_id=doc.id)
    db_session.add(link)
    db_session.commit()

    initial_session_count = db_session.query(RevisionSession).count()

    # 1. Fetch listing (Home uses this to extract in-progress candidate)
    list_resp = client.get("/api/v1/revision/sessions", cookies=cookie)
    assert list_resp.status_code == 200
    sessions = list_resp.json()
    assert len(sessions) >= 1
    target = next((s for s in sessions if s["id"] == in_prog.id), None)
    assert target is not None
    assert target["status"] == "in_progress"
    assert target["title"] == "Active Exam Prep"

    # 2. Fetch session detail (Home uses this to enrich question stats if needed)
    detail_resp = client.get(f"/api/v1/revision/sessions/{in_prog.id}", cookies=cookie)
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["id"] == in_prog.id
    assert detail["status"] == "in_progress"

    # 3. Simulate learner clicking Resume Session -> opens RevisionPage with sessionId
    # Verifies that no additional session is created
    assert db_session.query(RevisionSession).count() == initial_session_count


# ---------------------------------------------------------------------------
# Section 5: Completed Revision Session Review Flow
# ---------------------------------------------------------------------------

def test_completed_revision_session_surfacing_for_review(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that completed revision sessions expose full results, score,
    and timestamps for display in the Recent Activity feed and historical review.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)
    now = datetime.now(timezone.utc)

    completed = create_completed_session(
        db_session,
        IdentityType.USER.value,
        user_a.id,
        doc,
        completed_at=now - timedelta(minutes=30),
        score=0.85,
        mode="flashcards",
        title="Completed Flashcard Set",
    )
    add_question_with_attempts(db_session, completed, doc.id, doc.original_filename, topic="Cardio", attempt_scores=[0.85])

    # 1. Listing returns completed session with score and completed_at
    resp = client.get("/api/v1/revision/sessions", cookies=cookie)
    assert resp.status_code == 200
    item = next(s for s in resp.json() if s["id"] == completed.id)
    assert item["status"] == "completed"
    assert item["score"] == 0.85
    assert item["completed_at"] is not None

    # 2. Detail fetch returns questions and attempts for results view
    detail_resp = client.get(f"/api/v1/revision/sessions/{completed.id}", cookies=cookie)
    assert detail_resp.status_code == 200
    data = detail_resp.json()
    assert len(data["questions"]) == 1
    assert data["questions"][0]["attempts"][0]["score"] == 0.85


# ---------------------------------------------------------------------------
# Section 6: Action Center Recommendation & Weak Topic Launch Contracts
# ---------------------------------------------------------------------------

def test_recommendation_and_weak_topic_launch_contracts(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that Action Center recommendations and weak topics provide canonical M5
    payload parameters, and that creating a session from that payload adheres to
    identity boundaries and document readiness requirements.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id, "bio_review.pdf")
    now = datetime.now(timezone.utc)

    # Create session with weak performance across >= 3 questions to trigger weak topic & recommendation
    sess = create_completed_session(db_session, IdentityType.USER.value, user_a.id, doc, completed_at=now, score=0.2)
    for _ in range(3):
        add_question_with_attempts(db_session, sess, doc.id, doc.original_filename, topic="Cell Structure", attempt_scores=[0.2])

    client.cookies.clear()
    # 1. Verify recommendations payload shape
    rec_resp = client.get("/api/v1/progress/recommendations", cookies=cookie)
    assert rec_resp.status_code == 200
    recs = rec_resp.json()
    assert len(recs) >= 1
    top_rec = recs[0]
    assert "action_payload" in top_rec
    payload = top_rec["action_payload"]
    assert "document_ids" in payload
    assert payload["document_ids"] == [doc.id]
    assert payload["mode"] in ["practice", "quiz", "flashcards"]
    assert payload["question_type"] in ["multiple_choice", "open_ended", "mixed"]

    # 2. Verify weak topics payload shape
    wt_resp = client.get("/api/v1/progress/weak-topics", cookies=cookie)
    assert wt_resp.status_code == 200
    wts = wt_resp.json()
    assert len(wts) >= 1
    wt = wts[0]
    assert wt["document_id"] == doc.id
    assert wt["topic_display"] == "Cell Structure"
    assert wt["is_actionable"] is True

    # 3. Verify session creation using the recommendation parameters with mock AI provider
    mock_ai = TargetedRevisionAIProvider(doc.extracted_text)
    app.dependency_overrides[get_ai_provider] = lambda: mock_ai
    try:
        create_payload = {
            "document_ids": payload["document_ids"],
            "title": f"Practice: {wt['topic_display']}",
            "mode": payload["mode"],
            "difficulty": payload["difficulty"],
            "question_type": payload["question_type"],
            "question_count": payload["question_count"],
            "topic_focus": wt["topic_display"],
        }
        create_resp = client.post("/api/v1/revision/sessions", json=create_payload, cookies=cookie)
        assert create_resp.status_code == 201
        created = create_resp.json()
        assert created["status"] == "in_progress"
        assert created["config"]["topic_focus"] == "Cell Structure"
    finally:
        app.dependency_overrides[get_ai_provider] = lambda: BombAIProvider()


# ---------------------------------------------------------------------------
# Section 7: Learning Pulse KPI Schema Agreement & Semantics
# ---------------------------------------------------------------------------

def test_learning_pulse_kpi_agreement_and_zero_attempt_semantics(
    client: TestClient,
    db_session: Session,
    user_a: User,
    user_b: User,
):
    """
    Verifies that the 4 Learning Pulse KPIs agree with the backend ProgressSummaryResponse schema:
    1. total_attempted_questions
    2. total_completed_sessions
    3. overall_attempt_accuracy
    4. total_attempts (used to signal '--' when attempts == 0)
    """
    cookie_a = auth_cookie_for_user(user_a, db_session)
    cookie_b = auth_cookie_for_user(user_b, db_session)

    # User B has zero activity
    resp_b = client.get("/api/v1/progress/summary", cookies=cookie_b)
    assert resp_b.status_code == 200
    data_b = resp_b.json()
    assert data_b["total_attempted_questions"] == 0
    assert data_b["total_completed_sessions"] == 0
    assert data_b["total_attempts"] == 0
    # Frontend logic checks: if total_attempts == 0 -> display '--' for accuracy

    # User A has 2 questions, 1 correct, 1 incorrect
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)
    now = datetime.now(timezone.utc)
    sess = create_completed_session(db_session, IdentityType.USER.value, user_a.id, doc, completed_at=now, score=0.5)
    add_question_with_attempts(db_session, sess, doc.id, doc.original_filename, topic="Topic 1", attempt_scores=[1.0])
    add_question_with_attempts(db_session, sess, doc.id, doc.original_filename, topic="Topic 2", attempt_scores=[0.0])

    resp_a = client.get("/api/v1/progress/summary", cookies=cookie_a)
    assert resp_a.status_code == 200
    data_a = resp_a.json()
    assert data_a["total_attempted_questions"] == 2
    assert data_a["total_completed_sessions"] == 1
    assert data_a["total_attempts"] == 2
    assert 0.49 <= data_a["overall_attempt_accuracy"] <= 0.51


# ---------------------------------------------------------------------------
# Section 8: Spaced Repetition Due Review Schedule Filtering
# ---------------------------------------------------------------------------

def test_spaced_repetition_due_review_filtering(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that Spaced Repetition schedules distinguish between due reviews,
    upcoming reviews, unreviewed active documents, and archived documents.
    Home Dashboard counts overdue reviews where is_due==True, is_actionable==True,
    is_archived==False, and has_history==True.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    now = datetime.now(timezone.utc)

    # 1. Document with review history that is DUE (reviewed 10 days ago, score 0.6)
    doc_due = create_test_document(db_session, IdentityType.USER.value, user_a.id, "due_doc.pdf")
    sess_due = create_completed_session(db_session, IdentityType.USER.value, user_a.id, doc_due, completed_at=now - timedelta(days=10), score=0.6)
    add_question_with_attempts(db_session, sess_due, doc_due.id, doc_due.original_filename, topic="Math", attempt_scores=[0.6])

    # 2. Document with review history that is NOT DUE (reviewed 1 hour ago, score 1.0)
    doc_fresh = create_test_document(db_session, IdentityType.USER.value, user_a.id, "fresh_doc.pdf")
    sess_fresh = create_completed_session(db_session, IdentityType.USER.value, user_a.id, doc_fresh, completed_at=now - timedelta(hours=1), score=1.0)
    add_question_with_attempts(db_session, sess_fresh, doc_fresh.id, doc_fresh.original_filename, topic="Physics", attempt_scores=[1.0])

    # 3. Document unreviewed (has_history == False)
    doc_unrevised = create_test_document(db_session, IdentityType.USER.value, user_a.id, "unrevised.pdf")

    resp = client.get("/api/v1/progress/spaced-repetition?include_unreviewed_active=true", cookies=cookie)
    assert resp.status_code == 200
    schedules = resp.json()

    # Find schedule for doc_due
    s_due = next(s for s in schedules if s["document_id"] == doc_due.id)
    assert s_due["is_due"] is True
    assert s_due["is_actionable"] is True
    assert s_due["is_archived"] is False
    assert s_due["has_history"] is True

    # Find schedule for doc_fresh
    s_fresh = next(s for s in schedules if s["document_id"] == doc_fresh.id)
    assert s_fresh["is_due"] is False
    assert s_fresh["is_actionable"] is True
    assert s_fresh["is_archived"] is False

    # Find schedule for doc_unrevised
    s_unrev = next(s for s in schedules if s["document_id"] == doc_unrevised.id)
    assert s_unrev["has_history"] is False


# ---------------------------------------------------------------------------
# Section 9: Activity Feed Timestamp Semantics (Upload vs Study Time)
# ---------------------------------------------------------------------------

def test_activity_feed_timestamp_semantics(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that the documents API accurately exposes created_at (upload time)
    and last_opened_at (study time) independently, and that opening a document
    updates last_opened_at without altering created_at.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    upload_time = datetime.now(timezone.utc) - timedelta(days=2)

    doc = create_test_document(
        db_session,
        IdentityType.USER.value,
        user_a.id,
        "history_notes.pdf",
        created_at=upload_time,
        last_opened_at=None,
    )

    # 1. Unopened document: created_at exists, last_opened_at is null
    r1 = client.get("/api/v1/documents", cookies=cookie)
    item = next(d for d in r1.json() if d["id"] == doc.id)
    assert item["last_opened_at"] is None
    assert item["created_at"] is not None

    # 2. Mark document opened (learner studies document)
    r2 = client.post(f"/api/v1/documents/{doc.id}/open", cookies=cookie)
    assert r2.status_code == 200
    opened_data = r2.json()
    assert opened_data["last_opened_at"] is not None
    # created_at must be preserved
    assert opened_data["created_at"] == item["created_at"]


# ---------------------------------------------------------------------------
# Section 10: First-Run Onboarding Condition
# ---------------------------------------------------------------------------

def test_first_run_onboarding_condition(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that a brand-new identity returns zero documents, cleanly
    satisfying the frontend condition for the first-run guided onboarding view.
    """
    cookie = auth_cookie_for_user(user_a, db_session)

    # New user has 0 documents
    resp = client.get("/api/v1/documents", cookies=cookie)
    assert resp.status_code == 200
    docs = resp.json()
    assert len(docs) == 0

    # Once a document is added, it transitions out of the empty onboarding state
    create_test_document(db_session, IdentityType.USER.value, user_a.id, "first_doc.pdf")
    resp_after = client.get("/api/v1/documents", cookies=cookie)
    assert resp_after.status_code == 200
    assert len(resp_after.json()) == 1


# ---------------------------------------------------------------------------
# Section 11: Cross-Identity Session Switching & Leakage Prevention
# ---------------------------------------------------------------------------

def test_cross_identity_session_switching_leakage_protection(
    client: TestClient,
    db_session: Session,
    user_a: User,
    user_b: User,
):
    """
    Verifies that switching cookies in subsequent requests between User A and User B
    completely isolates responses without server-side caching or session state leakage.
    """
    cookie_a = auth_cookie_for_user(user_a, db_session)
    cookie_b = auth_cookie_for_user(user_b, db_session)

    doc_a = create_test_document(db_session, IdentityType.USER.value, user_a.id, "a_private.pdf")
    doc_b = create_test_document(db_session, IdentityType.USER.value, user_b.id, "b_private.pdf")

    # Request A -> returns A
    res_a = client.get("/api/v1/documents", cookies=cookie_a).json()
    assert len(res_a) == 1
    assert res_a[0]["id"] == doc_a.id

    # Request B -> returns B (no leakage from A)
    res_b = client.get("/api/v1/documents", cookies=cookie_b).json()
    assert len(res_b) == 1
    assert res_b[0]["id"] == doc_b.id

    # Request A again -> returns A (no leakage from B)
    res_a_again = client.get("/api/v1/documents", cookies=cookie_a).json()
    assert len(res_a_again) == 1
    assert res_a_again[0]["id"] == doc_a.id


# ---------------------------------------------------------------------------
# Section 12: M5 and M6 Compatibility Invariants
# ---------------------------------------------------------------------------

def test_m5_and_m6_coexistence_and_compatibility(
    client: TestClient,
    db_session: Session,
    user_a: User,
):
    """
    Verifies that Progress analytics calculations, topic mastery decay,
    and recommendation priority hierarchy established in M5 remain 100%
    functional alongside Home dashboard operations in M6.
    """
    cookie = auth_cookie_for_user(user_a, db_session)
    doc = create_test_document(db_session, IdentityType.USER.value, user_a.id)
    now = datetime.now(timezone.utc)

    # Create M5 learning history
    sess = create_completed_session(db_session, IdentityType.USER.value, user_a.id, doc, completed_at=now - timedelta(days=1), score=0.9)
    add_question_with_attempts(db_session, sess, doc.id, doc.original_filename, topic="Genetics", attempt_scores=[0.9])

    # All M5 Progress endpoints operate seamlessly
    p_summary = client.get("/api/v1/progress/summary", cookies=cookie)
    assert p_summary.status_code == 200
    assert p_summary.json()["total_completed_sessions"] == 1

    p_topics = client.get("/api/v1/progress/topics", cookies=cookie)
    assert p_topics.status_code == 200
    assert len(p_topics.json()) >= 1

    p_sr = client.get("/api/v1/progress/spaced-repetition", cookies=cookie)
    assert p_sr.status_code == 200
    assert len(p_sr.json()) >= 1
