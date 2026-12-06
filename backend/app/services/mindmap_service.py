import asyncio
from contextlib import asynccontextmanager
from typing import Any
import weakref

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import Document, MindMap
from app.services.ai.base_provider import AIProvider, AIProviderError
from app.services.ai.structured_output import extract_json

MAX_CHARACTERS_FOR_PROMPT = 15000

# A soft cap matching what the prompt asks for. Also a safety valve
# against validating an unreasonably deep tree if a model ignores the
# instruction — not a hard error, just where we stop checking further.
MAX_TREE_DEPTH = 4


class _DocumentLockEntry:
    def __init__(self) -> None:
        self.lock = asyncio.Lock()
        self.waiters = 0


_mindmap_locks: weakref.WeakKeyDictionary[
    asyncio.AbstractEventLoop, dict[str, _DocumentLockEntry]
] = weakref.WeakKeyDictionary()


@asynccontextmanager
async def _acquire_document_lock(document_id: str):
    loop = asyncio.get_running_loop()
    loop_locks = _mindmap_locks.get(loop)
    if loop_locks is None:
        loop_locks = {}
        _mindmap_locks[loop] = loop_locks

    entry = loop_locks.get(document_id)
    if entry is None:
        entry = _DocumentLockEntry()
        loop_locks[document_id] = entry

    entry.waiters += 1
    try:
        async with entry.lock:
            yield
    finally:
        entry.waiters -= 1
        if entry.waiters == 0 and loop_locks.get(document_id) is entry:
            del loop_locks[document_id]


def build_mindmap_prompt(document_text: str) -> str:
    truncated = document_text[:MAX_CHARACTERS_FOR_PROMPT]
    return (
        "Create a mind map that organizes the key concepts in the "
        "document below into a hierarchy, from the single most central "
        "topic down to specific supporting details. Use at most 3 levels "
        "of nesting below the central topic, and keep each title short "
        "(a few words).\n\n"
        "Respond with ONLY a JSON object — no markdown code fences, no "
        "commentary before or after it. It must look exactly like this "
        'shape: {"title": "Central Topic", "children": [{"title": '
        '"Subtopic", "children": [{"title": "Detail", "children": []}]}]}'
        "\n\n"
        f"Document:\n{truncated}"
    )


def _validate_mindmap_node(node: Any, depth: int = 0) -> None:
    if not isinstance(node, dict):
        raise AIProviderError("Each mind map node must be a JSON object.")
    if not isinstance(node.get("title"), str) or not node["title"].strip():
        raise AIProviderError("Each mind map node needs a non-empty 'title'.")

    children = node.get("children", [])
    if not isinstance(children, list):
        raise AIProviderError("A mind map node's 'children' must be a list.")

    if depth >= MAX_TREE_DEPTH:
        return

    for child in children:
        _validate_mindmap_node(child, depth + 1)


async def generate_mindmap_for_document(
    document: Document, db: Session, provider: AIProvider
) -> tuple[MindMap, bool]:
    """
    Generates a hierarchical mind map for the given document and persists it.

    Concurrency protections:
    1. Ref-counted per-document asyncio lock stored in a WeakKeyDictionary
       per event loop prevents duplicate concurrent AI calls within the same
       worker and cleans up automatically when waiters finish.
    2. Atomic commit with IntegrityError rollback handles any multi-process
       race conditions, safely returning the already persisted record.

    Returns:
        tuple[MindMap, bool]: The persisted MindMap entity and a boolean flag
        indicating True if a brand new mind map was generated and persisted,
        or False if an existing mind map was reused.
    """
    async with _acquire_document_lock(document.id):
        db.expire_all()
        existing = db.query(MindMap).filter(MindMap.document_id == document.id).first()
        if existing is not None:
            return existing, False

        prompt = build_mindmap_prompt(document.extracted_text or "")
        raw_text = await provider.generate_text(prompt)

        structure = extract_json(raw_text)
        _validate_mindmap_node(structure)

        db.expire_all()
        existing = db.query(MindMap).filter(MindMap.document_id == document.id).first()
        if existing is not None:
            return existing, False

        mindmap = MindMap(document_id=document.id, structure=structure)
        try:
            db.add(mindmap)
            db.commit()
            db.refresh(mindmap)
            return mindmap, True
        except IntegrityError:
            db.rollback()
            existing = db.query(MindMap).filter(MindMap.document_id == document.id).first()
            if existing is not None:
                return existing, False
            raise
