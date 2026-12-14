from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import get_current_identity
from app.db.database import get_db
from app.db.models import Document
from app.schemas.identity import Identity
from app.schemas.learn import (
    MAX_LEARN_DOCUMENT_IDS,
    LearnAction,
    LearnDepth,
    LearnOutlineRequest,
    LearnOutlineResponse,
    LearnTopicRequest,
    LearnTopicResponse,
)
from app.services import guest_limit_service, ownership_service
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.embedding_provider import EmbeddingProvider
from app.services.ai.embedding_provider_factory import get_embedding_provider
from app.services.ai.provider_factory import get_ai_provider
from app.services.guest_limit_service import GuestLimitExceededError, GuestLimitType
from app.services.learn_service import generate_learn_outline, generate_learn_topic
from app.services.study_cache_service import (
    build_study_cache_key,
    get_cached_artifact,
    upsert_cached_artifact,
)

router = APIRouter(prefix="/study/learn", tags=["learn"])


def _resolve_learn_documents(
    document_ids: list[str],
    db: Session,
    identity: Identity,
) -> tuple[list[Document], list[tuple[Document, str]]]:
    """
    Validates ownership and readiness across the requested document IDs.

    - Every document must exist and be accessible to the requesting identity (404 if not).
    - For single-document selections:
        - Must be 'ready' (400 if processing, uploading, or failed).
        - Must have non-blank extracted text (422 if empty/whitespace-only).
    - For multi-document selections:
        - Filters documents into contributing (ready + readable) and excluded (unready/empty).
        - If zero documents are readable, rejects with 400.
    """
    documents: list[Document] = []
    for doc_id in document_ids:
        document = db.query(Document).filter(Document.id == doc_id).first()
        if document is None or not ownership_service.is_owned_by(document, identity):
            raise HTTPException(status_code=404, detail=f"Document not found: {doc_id}.")
        documents.append(document)

    if len(documents) == 1:
        doc = documents[0]
        if doc.status != "ready":
            raise HTTPException(
                status_code=400,
                detail=f"Document is not ready for study (status: {doc.status}).",
            )
        if not (doc.extracted_text or "").strip():
            raise HTTPException(
                status_code=422,
                detail="No readable text was detected in this document. LearnFlow needs extractable text to generate study material.",
            )
        return [doc], []

    contributing: list[Document] = []
    excluded: list[tuple[Document, str]] = []

    for doc in documents:
        if doc.status != "ready":
            excluded.append((doc, f"status_{doc.status}"))
        elif not (doc.extracted_text or "").strip():
            excluded.append((doc, "no_readable_text"))
        else:
            contributing.append(doc)

    if not contributing:
        raise HTTPException(
            status_code=400,
            detail="No readable documents available for study. Please select at least one ready document with readable text.",
        )

    return contributing, excluded


def _deduplicate_document_ids(document_ids: list[str]) -> list[str]:
    seen: set[str] = set()
    deduplicated: list[str] = []
    for doc_id in document_ids:
        if doc_id not in seen:
            seen.add(doc_id)
            deduplicated.append(doc_id)
    if not deduplicated or len(deduplicated) > MAX_LEARN_DOCUMENT_IDS:
        raise HTTPException(
            status_code=422,
            detail=f"document_ids must contain 1 to {MAX_LEARN_DOCUMENT_IDS} items.",
        )
    return deduplicated


def _learn_topic_extra(
    topic_id: str,
    topic_title: str,
    action: Optional[str] = None,
    parent_topic_title: Optional[str] = None,
) -> dict:
    return {
        "topic_id": topic_id.strip(),
        "topic_title": topic_title.strip(),
        "action": action or None,
        "parent_topic_title": (parent_topic_title or "").strip() or None,
    }


@router.get("/outline", response_model=LearnOutlineResponse)
def get_cached_learn_outline(
    document_ids: list[str] = Query(...),
    depth: LearnDepth = Query("standard"),
    db: Session = Depends(get_db),
    identity: Identity = Depends(get_current_identity),
) -> LearnOutlineResponse:
    """
    Non-generating, quota-free lookup returning a cached curriculum outline
    for the identity and canonical contributing document set, or 404.
    """
    deduped_ids = _deduplicate_document_ids(document_ids)
    contributing, _ = _resolve_learn_documents(deduped_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key("learn_outline", contributing_ids, depth=depth)

    cached_payload = get_cached_artifact(db, identity, "learn_outline", cache_key)
    if cached_payload is None:
        raise HTTPException(status_code=404, detail="No cached learn outline found.")

    try:
        return LearnOutlineResponse.model_validate(cached_payload)
    except ValidationError:
        raise HTTPException(status_code=404, detail="No cached learn outline found.")


@router.post("/outline", response_model=LearnOutlineResponse)
async def create_learn_outline(
    payload: LearnOutlineRequest,
    db: Session = Depends(get_db),
    ai_provider: AIProvider = Depends(get_ai_provider),
    identity: Identity = Depends(get_current_identity),
) -> LearnOutlineResponse:
    """
    Generates (or returns cached, unless force_refresh=True) a structured
    curriculum / study outline across 1 to 10 selected documents.
    Enforces server-side document ownership, document readiness, and guest AI quotas.
    """
    contributing, excluded = _resolve_learn_documents(payload.document_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key(
        "learn_outline", contributing_ids, depth=payload.depth
    )

    if not payload.force_refresh:
        cached_payload = get_cached_artifact(db, identity, "learn_outline", cache_key)
        if cached_payload is not None:
            try:
                return LearnOutlineResponse.model_validate(cached_payload)
            except ValidationError:
                pass

    try:
        guest_limit_service.enforce_limit(db, identity, GuestLimitType.AI_GENERATION)
    except GuestLimitExceededError as error:
        raise guest_limit_service.to_http_exception(error)

    try:
        response = await generate_learn_outline(
            requested_document_ids=payload.document_ids,
            contributing_documents=contributing,
            excluded_documents=excluded,
            ai_provider=ai_provider,
            depth=payload.depth,
        )
    except AIProviderError as error:
        raise HTTPException(status_code=502, detail=str(error))

    guest_limit_service.record_usage(db, identity, GuestLimitType.AI_GENERATION)
    upsert_cached_artifact(
        db=db,
        identity=identity,
        artifact_type="learn_outline",
        cache_key=cache_key,
        document_ids=contributing_ids,
        payload=response.model_dump(mode="json"),
    )
    return response


@router.get("/topic", response_model=LearnTopicResponse)
def get_cached_learn_topic(
    document_ids: list[str] = Query(...),
    topic_id: str = Query(...),
    topic_title: str = Query(...),
    depth: LearnDepth = Query("standard"),
    action: Optional[LearnAction] = Query(None),
    parent_topic_title: Optional[str] = Query(None),
    context: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    identity: Identity = Depends(get_current_identity),
) -> LearnTopicResponse:
    """
    Non-generating, quota-free lookup returning a cached topic deep-dive
    for the identity and canonical parameters, or 404.
    """
    del context  # accepted for parity with POST parameters
    if not topic_id.strip() or not topic_title.strip():
        raise HTTPException(status_code=422, detail="topic_id and topic_title cannot be blank.")

    deduped_ids = _deduplicate_document_ids(document_ids)
    contributing, _ = _resolve_learn_documents(deduped_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key(
        "learn_topic",
        contributing_ids,
        depth=depth,
        extra=_learn_topic_extra(topic_id, topic_title, action, parent_topic_title),
    )

    cached_payload = get_cached_artifact(db, identity, "learn_topic", cache_key)
    if cached_payload is None:
        raise HTTPException(status_code=404, detail="No cached learn topic found.")

    try:
        return LearnTopicResponse.model_validate(cached_payload)
    except ValidationError:
        raise HTTPException(status_code=404, detail="No cached learn topic found.")


@router.post("/topic", response_model=LearnTopicResponse)
async def create_learn_topic(
    payload: LearnTopicRequest,
    db: Session = Depends(get_db),
    ai_provider: AIProvider = Depends(get_ai_provider),
    embedding_provider: EmbeddingProvider = Depends(get_embedding_provider),
    identity: Identity = Depends(get_current_identity),
) -> LearnTopicResponse:
    """
    Generates (or returns cached, unless force_refresh=True) a RAG-grounded topic
    deep-dive explanation with source citations, key terms, key takeaways,
    and optional contextual actions (simplify, elaborate, example).
    """
    contributing, _ = _resolve_learn_documents(payload.document_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key(
        "learn_topic",
        contributing_ids,
        depth=payload.depth,
        extra=_learn_topic_extra(
            payload.topic_id,
            payload.topic_title,
            payload.action,
            payload.parent_topic_title,
        ),
    )

    if not payload.force_refresh:
        cached_payload = get_cached_artifact(db, identity, "learn_topic", cache_key)
        if cached_payload is not None:
            try:
                return LearnTopicResponse.model_validate(cached_payload)
            except ValidationError:
                pass

    try:
        guest_limit_service.enforce_limit(db, identity, GuestLimitType.AI_GENERATION)
    except GuestLimitExceededError as error:
        raise guest_limit_service.to_http_exception(error)

    try:
        response = await generate_learn_topic(
            requested_document_ids=payload.document_ids,
            readable_documents=contributing,
            topic_id=payload.topic_id,
            topic_title=payload.topic_title,
            db=db,
            ai_provider=ai_provider,
            embedding_provider=embedding_provider,
            action=payload.action,
            depth=payload.depth,
            parent_topic_title=payload.parent_topic_title,
            context=payload.context,
        )
    except AIProviderError as error:
        raise HTTPException(status_code=502, detail=str(error))

    guest_limit_service.record_usage(db, identity, GuestLimitType.AI_GENERATION)
    upsert_cached_artifact(
        db=db,
        identity=identity,
        artifact_type="learn_topic",
        cache_key=cache_key,
        document_ids=contributing_ids,
        payload=response.model_dump(mode="json"),
    )
    return response
