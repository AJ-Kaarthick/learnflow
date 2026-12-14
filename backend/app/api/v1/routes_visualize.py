from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.deps import get_current_identity
from app.db.database import get_db
from app.db.models import Document
from app.schemas.identity import Identity
from app.schemas.visualize import (
    MAX_VISUALIZE_DOCUMENT_IDS,
    VisualizeDepth,
    VisualizeGraphRequest,
    VisualizeGraphResponse,
)
from app.services import guest_limit_service, ownership_service
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.embedding_provider import EmbeddingProvider
from app.services.ai.embedding_provider_factory import get_embedding_provider
from app.services.ai.provider_factory import get_ai_provider
from app.services.guest_limit_service import GuestLimitExceededError, GuestLimitType
from app.services.study_cache_service import (
    build_study_cache_key,
    get_cached_artifact,
    upsert_cached_artifact,
)
from app.services.visualize_service import generate_visualize_graph

router = APIRouter(prefix="/study/visualize", tags=["visualize"])


def _resolve_visualize_documents(
    document_ids: list[str],
    db: Session,
    identity: Identity,
) -> tuple[list[Document], list[tuple[Document, str]]]:
    """
    Validates ownership and readiness across the requested document IDs for Visualize Mode.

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
                detail="No readable text was detected in this document. LearnFlow needs extractable text to generate visualization.",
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
    if not deduplicated or len(deduplicated) > MAX_VISUALIZE_DOCUMENT_IDS:
        raise HTTPException(
            status_code=422,
            detail=f"document_ids must contain 1 to {MAX_VISUALIZE_DOCUMENT_IDS} items.",
        )
    return deduplicated


@router.get("/graph", response_model=VisualizeGraphResponse)
def get_cached_visualize_graph(
    document_ids: list[str] = Query(...),
    depth: VisualizeDepth = Query("standard"),
    db: Session = Depends(get_db),
    identity: Identity = Depends(get_current_identity),
) -> VisualizeGraphResponse:
    """
    Non-generating, quota-free lookup returning a previously persisted
    Concept Map for the identity and canonical contributing document set,
    or 404 if not yet cached.
    """
    deduped_ids = _deduplicate_document_ids(document_ids)
    contributing, _ = _resolve_visualize_documents(deduped_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key("visualize_graph", contributing_ids, depth=depth)

    cached_payload = get_cached_artifact(db, identity, "visualize_graph", cache_key)
    if cached_payload is None:
        raise HTTPException(status_code=404, detail="No cached concept map found.")

    try:
        return VisualizeGraphResponse.model_validate(cached_payload)
    except ValidationError:
        raise HTTPException(status_code=404, detail="No cached concept map found.")


@router.post("/graph", response_model=VisualizeGraphResponse)
async def create_visualize_graph(
    payload: VisualizeGraphRequest,
    db: Session = Depends(get_db),
    ai_provider: AIProvider = Depends(get_ai_provider),
    embedding_provider: EmbeddingProvider = Depends(get_embedding_provider),
    identity: Identity = Depends(get_current_identity),
) -> VisualizeGraphResponse:
    """
    Generates (or returns cached, unless force_refresh=True) a structured concept
    network graph across 1 to 10 selected documents.
    Enforces server-side document ownership, document readiness, and guest AI quotas.
    """
    contributing, excluded = _resolve_visualize_documents(payload.document_ids, db, identity)
    contributing_ids = [doc.id for doc in contributing]
    cache_key = build_study_cache_key(
        "visualize_graph", contributing_ids, depth=payload.depth
    )

    if not payload.force_refresh:
        cached_payload = get_cached_artifact(db, identity, "visualize_graph", cache_key)
        if cached_payload is not None:
            try:
                return VisualizeGraphResponse.model_validate(cached_payload)
            except ValidationError:
                pass

    try:
        guest_limit_service.enforce_limit(db, identity, GuestLimitType.AI_GENERATION)
    except GuestLimitExceededError as error:
        raise guest_limit_service.to_http_exception(error)

    try:
        response = await generate_visualize_graph(
            requested_document_ids=payload.document_ids,
            contributing_documents=contributing,
            excluded_documents=excluded,
            db=db,
            ai_provider=ai_provider,
            embedding_provider=embedding_provider,
            depth=payload.depth,
        )
    except AIProviderError as error:
        raise HTTPException(status_code=502, detail=str(error))

    guest_limit_service.record_usage(db, identity, GuestLimitType.AI_GENERATION)
    upsert_cached_artifact(
        db=db,
        identity=identity,
        artifact_type="visualize_graph",
        cache_key=cache_key,
        document_ids=contributing_ids,
        payload=response.model_dump(mode="json"),
    )
    return response
