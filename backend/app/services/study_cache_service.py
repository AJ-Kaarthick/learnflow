import hashlib
import json
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import StudyArtifactCache
from app.schemas.identity import Identity


def build_study_cache_key(
    artifact_type: str,
    document_ids: list[str],
    depth: str = "standard",
    extra: Optional[dict] = None,
) -> str:
    """
    Produces a deterministic SHA-256 hex digest from artifact type,
    sorted canonical document IDs, depth, and sorted extra parameters.
    """
    canonical_doc_ids = sorted(
        {str(doc_id).strip() for doc_id in document_ids if str(doc_id).strip()}
    )
    canonical_payload = {
        "artifact_type": str(artifact_type or "").strip(),
        "document_ids": canonical_doc_ids,
        "depth": str(depth or "standard").strip() or "standard",
        "extra": extra if extra is not None else {},
    }
    serialized = json.dumps(
        canonical_payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def get_cached_artifact(
    db: Session,
    identity: Identity,
    artifact_type: str,
    cache_key: str,
) -> Optional[dict]:
    """
    Returns the cached JSON payload scoped strictly to `identity`,
    or None if no cached artifact exists.
    """
    record = (
        db.query(StudyArtifactCache)
        .filter(
            StudyArtifactCache.owner_type == identity.type.value,
            StudyArtifactCache.owner_id == identity.id,
            StudyArtifactCache.artifact_type == artifact_type,
            StudyArtifactCache.cache_key == cache_key,
        )
        .first()
    )
    if record is None:
        return None
    return record.payload


def upsert_cached_artifact(
    db: Session,
    identity: Identity,
    artifact_type: str,
    cache_key: str,
    document_ids: list[str],
    payload: dict,
) -> StudyArtifactCache:
    """
    Inserts or updates a cached Study artifact for `identity`, handling
    concurrent unique-constraint races safely via rollback + update.
    """
    canonical_doc_ids = sorted(
        {str(doc_id).strip() for doc_id in document_ids if str(doc_id).strip()}
    )
    now = datetime.now(timezone.utc)

    existing = (
        db.query(StudyArtifactCache)
        .filter(
            StudyArtifactCache.owner_type == identity.type.value,
            StudyArtifactCache.owner_id == identity.id,
            StudyArtifactCache.artifact_type == artifact_type,
            StudyArtifactCache.cache_key == cache_key,
        )
        .first()
    )
    if existing is not None:
        existing.document_ids = canonical_doc_ids
        existing.payload = payload
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        return existing

    record = StudyArtifactCache(
        owner_type=identity.type.value,
        owner_id=identity.id,
        artifact_type=artifact_type,
        cache_key=cache_key,
        document_ids=canonical_doc_ids,
        payload=payload,
        created_at=now,
        updated_at=now,
    )
    try:
        db.add(record)
        db.commit()
        db.refresh(record)
        return record
    except IntegrityError:
        db.rollback()
        existing = (
            db.query(StudyArtifactCache)
            .filter(
                StudyArtifactCache.owner_type == identity.type.value,
                StudyArtifactCache.owner_id == identity.id,
                StudyArtifactCache.artifact_type == artifact_type,
                StudyArtifactCache.cache_key == cache_key,
            )
            .first()
        )
        if existing is None:
            raise
        existing.document_ids = canonical_doc_ids
        existing.payload = payload
        existing.updated_at = now
        db.commit()
        db.refresh(existing)
        return existing
