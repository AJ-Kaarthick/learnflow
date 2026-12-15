# LearnFlow Architecture

## Goal

LearnFlow converts uploaded PDFs, DOCX, PPTX, and supported image documents with extractable text into AI-powered learning material and enables grounded question answering using Retrieval-Augmented Generation (RAG).

---

## Tech Stack

### Frontend
- React
- Vite
- Tailwind CSS

### Backend
- FastAPI

### Database

- PostgreSQL as the primary V3 persistent database architecture
- SQLite for development and legacy compatibility
- SQLAlchemy ORM
- Alembic migrations

### AI
- Gemini
- Provider abstraction layer

---

## Request Flow

User

↓

React UI

↓

Frontend API Layer

↓

FastAPI Route

↓

Business Services

├── Storage Service

├── Document Extraction Service
        ├── PDF Service
        └── DOCX Service
        └── PPTX Service
        └── OCR Service        
├── Summary Service

├── Flashcard Service

├── Quiz Service

└── MindMap Service

↓

AI Provider

↓

Structured Output Utilities

↓

Gemini

↓

Database / Storage

↓

JSON Response

↓

React UI

## Chat Request Flow (V2)

User

↓

React UI

↓

Frontend API Layer

↓

Chat Route

↓

Chat Service

↓

Conversation History
                │
                ▼
Grounded Prompt Builder

Question
        │
        ▼
Retrieval Service

↓

Embedding Provider

↓

Relevant Chunks

↓

Grounded Prompt Builder

↓

AI Provider

↓

Grounded Answer

↓

Supporting Sources

↓

JSON Response

---

## Folder Responsibilities

frontend/
- User interface

frontend/src/api/
- API communication layer

backend/app/api/
- HTTP endpoints

backend/app/services/
- Business logic
- Chat orchestration

backend/app/services/ai/
- AI provider abstraction
- Provider implementations
- Structured output utilities

backend/app/db/
- Database models

backend/app/schemas/
- API request/response schemas

backend/app/core/
- Configuration

backend/app/services/rag/
- Chunking
- Embedding orchestration
- Semantic retrieval


backend/app/services/document_extraction_service.py
- Dispatches extraction by document type

backend/app/services/docx_service.py
- DOCX text extraction

backend/app/services/pptx_service.py
- PPTX text extraction

backend/app/services/ocr/
- OCR processing for image documents and scanned PDF pages
- OCR dependency detection and diagnostics


---

## Design Principles

- Thin routes
- Business logic inside services
- Provider-swappable AI architecture
- Shared structured-output parsing
- Environment-based configuration
- Frontend communicates only through the API layer
- Database models are separated from API schemas
- Retrieval separated from generation
- Embedding-provider abstraction
- Idempotent document indexing
- Retrieval is performed before generation
- Answers are grounded in retrieved document context
- Chat does not implicitly trigger indexing
- Server-backed persistent chat conversations
- Conversation history is persisted server-side
- Recent conversation provides conversational context only
- Conversation history is never used as factual evidence
- Retrieval is performed using the current user query
- Prompt construction combines retrieved document context with recent conversation
- Documents remain the single source of truth

- Document extraction is format-agnostic and dispatches processing based on document type
- OCR is used when document content is image-based or requires text recognition
- OCR failures are logged with actionable diagnostics
- System-level OCR dependencies are checked at application startup
- Document readiness is validated before document-based AI generation
- Unreadable documents do not block readable documents in multi-document Chat
- Documents remain the single source of truth for document metadata and content


### Hallucination Prevention

LearnFlow prevents hallucinations by ensuring:

- Documents are the only factual source.
- Conversation history only resolves references.
- Retrieval always happens before generation.
- If retrieval finds no supporting content, the model returns a fixed "not found" response.


## UX Principles (V1.1)

The V1.1 update focuses on improving usability without changing the underlying architecture.

Implemented in V1.1 so far:

- Immediate client-side validation
- Loading feedback during long-running requests
- Disabled controls while requests are active
- Friendly error messages
- Empty states for AI panels
- Automatic reset of previous AI content after uploading a new document
- Improved visual hierarchy
- Consistent card layout
- Better responsive design
- Built-in copy and download actions for generated content
- Persistent document management
- Reopen previously uploaded documents
- Restore cached AI-generated content
- Document rename and delete support
- Original file extensions remain visible and are preserved during document renaming

## UX Principles (V1.2)

V1.2 focuses on making LearnFlow scale well as the number of uploaded documents grows.

Implemented:

- Scrollable Document Library
- Search by filename
- Sorting
- Recently Opened
- Better rename validation
- Inline validation errors
- Upload date display
- Last opened display
- File size display
- Page count display
- Compact responsive metadata layout
- Markdown export for summaries
- Markdown export for flashcards
- Markdown export for quizzes
- Markdown export for mind maps
- Shared frontend Markdown export utilities
- Consistent download workflow across all learning artifacts


## UX Principles (V2 — Legacy Chat Architecture)

V2 introduces conversational interaction while preserving the existing application architecture.

Implemented:

- Integrated Chat with PDF panel
- Automatic document indexing on first use
- Local conversation history
- Automatic conversation reset when switching documents
- Grounded AI responses
- Expandable supporting source references
- Consistent chat interface matching existing LearnFlow styling
- Multi-turn conversations
- Natural multi-turn conversations
- Conversation history preserved during active sessions
- Recent history automatically trimmed


---

## UX Principles (V2.1)

Implemented:

- Unified three-panel workspace
- Automatic single-document chat synchronization
- Multi-document selection workflow
- Independent scrolling for chat and study workspace
- Sticky chat composer
- Guided empty workspace
- Improved spacing and visual hierarchy
- Floating "Scroll to latest" action
- Better responsive flex layouts
- Browser page scroll prevention
- Search input overflow fixes
- Workspace session persistence
- Automatic workspace restoration
- Per-document conversation persistence
- Multi-document conversation persistence
- Persistent study tab selection
- Persistent library state
- Persistent document selection
- New Conversation workflow
- Theme customization
- Light / Dark / System themes
- Accent color system
- Workspace personalization
- Comfortable & Compact density modes
- Persistent appearance settings
- Reduced motion support
- Accessibility improvements
- GitHub-flavored Markdown rendering
- Keyboard shortcuts
- Keyboard shortcuts dialog
- Copy AI responses
- Regenerate responses
- Stop generation
- Chat timestamps
- Improved source presentation
- Shared modal infrastructure
- Improved loading indicators


## Workspace Persistence

Frontend workspace state is persisted locally where browser-level persistence
is appropriate, such as across page refreshes and browser restarts.

Persisted workspace state includes:

- Active document
- Active study tab
- Selected documents
- Search query
- Sort preference
- Library scroll position
- Appearance and workspace preferences
- Active conversation ID for Chat restoration

Conversation messages, conversation metadata, conversation titles, and
conversation-document associations are not stored in localStorage. They are
persisted through the server-backed conversation system.

The active conversation ID is retained as a minimal UI selection pointer only.
It does not contain conversation messages, document context, or other
conversation content.

The server/database remains the source of truth for persistent conversation
state.

---

## V3 — Identity & Guest Access

V3 introduces an identity layer that supports both temporary guest sessions
and persistent user accounts.

The identity model is:

IDENTITY
├── Guest Session
└── User Account

Guest sessions provide temporary access to LearnFlow without requiring
authentication. Guest data is temporary and is associated with the active
guest session.

Authenticated users receive persistent account-backed data and ownership.

The frontend communicates with the backend using the centralized API layer.
Credentialed requests allow the backend to associate requests with the
current guest session or authenticated user.

### Guest Session

Guest sessions are represented by a server-recognized session identity and
a browser cookie.

The guest session:

- persists across page refreshes while active
- has a defined expiration boundary
- provides a temporary identity for backend requests
- is isolated from other browser sessions
- does not represent a persistent user account

Guest session expiration is a real data-lifetime boundary. Guest data may be
migrated to a newly created account only while the guest session remains
active.

### Identity Resolution

The backend exposes an identity endpoint that resolves the current request
to its active identity.

The identity response distinguishes between guest and authenticated users.

The backend remains responsible for identity and authorization decisions.
The frontend must not be treated as the source of truth for ownership or
access control.

### Authentication

V3 authentication introduces persistent user accounts alongside temporary
guest identities.

Users can create accounts using email and password credentials and can sign
in using those credentials.

Authentication includes:

- User sign-up
- User sign-in
- Email validation
- Password validation and policy enforcement
- Credential verification
- Invalid-credential handling
- Authenticated session establishment
- Authenticated identity resolution
- Sign-out support

The backend remains responsible for credential validation and authentication
state. The frontend communicates with authentication endpoints through the
centralized API layer and does not act as the source of truth for identity.

Authentication is built on top of the V3 identity layer established in Phase 1,
allowing temporary guest sessions and persistent authenticated accounts to
coexist.

### Guest Limits

Guest usage is enforced by the backend and associated with the active guest
session rather than frontend state.

Guest limits therefore remain effective across page refreshes and cannot be
bypassed by changing frontend state.

Authenticated users are not subject to guest usage limits.

### Guest → Account Migration

While a guest session remains active, a user may create an account and migrate
the guest-owned persistent data associated with that session into the newly
created account.

Migration transfers ownership of eligible guest data to the authenticated
user and is performed transactionally.

The migration boundary is the active guest session. Data belonging to other
guest sessions or authenticated users is never included.

After migration, the data is owned by the authenticated user and is protected
by backend ownership checks.

If the guest session has expired, guest data is no longer eligible for
migration.

### Ownership and Data Isolation

V3 introduces explicit ownership for persistent user data.

The backend resolves the current identity for every protected request and
enforces ownership before returning or modifying user-owned resources.

The ownership model distinguishes:

- temporary guest-session ownership
- authenticated user ownership

User-owned documents and conversations cannot be accessed by other
authenticated users or unrelated guest sessions.

### Database Compatibility and Migration

V3 Milestone 1 introduced ownership-related schema fields required by the
guest and authenticated-user ownership model.

Fresh databases created from the current schema are supported.

Existing SQLite databases created under the pre-Phase-3 schema are not
automatically migrated.

V3 Milestone 2 establishes the long-term database architecture and migration
strategy using Alembic.

M2 Phase 1 provides:

- authoritative schema migration history
- fresh database initialization through Alembic
- SQLite and PostgreSQL-compatible database configuration
- legacy schema drift detection
- safe handling of incompatible legacy databases
- preservation of legacy database data
- prevention of falsely stamping incompatible databases as current

An incompatible legacy database is not destructively modified or falsely
marked as being at the current migration head.

The actual SQLite → PostgreSQL data migration and legacy schema reconciliation
are provided in V3 Milestone 2, Phase 2 via the dedicated administrative migration
CLI (`python -m app.db.cli migrate`).

Key architectural properties:
- **Separation from Startup:** Application startup (`run_startup_migrations`) strictly
  initializes and validates the active database; it does not automatically migrate data
  across distinct database engines.
- **Read-Only Source:** The source SQLite database is accessed in read-only mode and is
  never modified, re-stamped, or mutated.
- **Authoritative Target:** Target PostgreSQL must be initialized to the current Alembic
  migration head (`alembic upgrade head`) prior to data transfer.
- **Explicit Legacy Ownership:** Legacy V2.4 databases lack ownership fields (`owner_type`,
  `owner_id`). Migrating legacy application data requires an explicit target user identity
  (`--target-user-email` or `--target-user-id`). Migrated records are attributed as
- **Modern V3 Preservation:** Modern V3 SQLite databases preserve their existing valid
  user and guest ownership tags, including full support for modern V3 revision tables
  (`revision_sessions`, `revision_session_documents`, `revision_questions`, `revision_attempts`)
  with composite primary key deduplication, timezone-aware UTC timestamps, and JSON/JSONB mapping.
- **Physical File Validation:** Document binaries (`stored_filename`) in storage are
  validated for existence before database commit. When source and target storage locations
  differ, files are safely copied.
- **Transactional Safety & Idempotency:** Target writes occur within a single database
  transaction. Failures trigger immediate rollback and cleanup of newly copied files.
  Rerunning migration against identical records is idempotent (skipping duplicates).
- **Dry-Run Planning:** `--dry-run` validates source schemas, records, foreign keys, and
  file existence without persisting changes.

### V3 — Database Architecture

V3 Milestone 2 establishes the database foundation required for persistent,
ownership-aware user data.

The database layer uses SQLAlchemy with environment-driven database
configuration and supports both SQLite for development and PostgreSQL for the
long-term persistent database architecture.

Alembic is the authoritative database migration framework.

The current schema includes ownership-aware persistent data for guest sessions
and authenticated users.

The migration architecture is designed to distinguish:

- fresh databases
- Alembic-managed databases
- legacy databases whose schema already matches the current schema
- legacy databases with schema drift

Incompatible legacy databases are detected rather than falsely treated as
current.

The database migration boundary preserves existing legacy data during application startup,
while actual data reconciliation and SQLite → PostgreSQL migration are performed via the
administrative migration tool (`python -m app.db.cli migrate`).

### V3 — Persistent Revision Data Model (M2 Phase 3)

V3 Milestone 2, Phase 3 establishes the persistent revision data foundation required for
spaced learning, multi-document review sessions, and long-term learning history.

#### Entity Hierarchy

The revision domain is structured into four relational models:

```
RevisionSession (owner_type, owner_id)
    │
    ├──< RevisionSessionDocument >── Document
    │
    └──< RevisionQuestion
              │
              └──< RevisionAttempt
```

1. **`RevisionSession`**: Represents a learning or review session. Owns the entire revision
   aggregate and carries top-level ownership (`owner_type`, `owner_id`). Supports metadata
   such as `title`, `session_type` (e.g. quick_review, deep_dive), and `status` (active,
   completed, abandoned).
2. **`RevisionSessionDocument`**: A composite join table `(session_id, document_id)` enabling
   multi-document revision sessions. A session can synthesize material from multiple documents,
   and a document can belong to multiple sessions.
3. **`RevisionQuestion`**: Represents a specific generated question or prompt within a session.
   Captures immutable prompt content, answer key, distractors, explanation, difficulty, and
   frozen evidence provenance (`source_document_id`, `evidence_snippet`, `evidence_metadata`).
4. **`RevisionAttempt`**: Represents a learner's actual submission against a question. Captures
   the learner's answer, correctness, numeric score, evaluation feedback, time spent, and
   submission timestamp.

#### Architectural Principles & Boundaries

- **Separation of Question and Attempt (`Question != Attempt`):**
  Questions are generated prompts and evidence definitions. Attempts are learner responses
  and evaluation outcomes. A learner may attempt a question multiple times over time (e.g.
  in spaced repetition or retry flows). Each attempt is tracked as an append-only row with a
  unique `(question_id, attempt_number)` constraint, preserving historical progression.
- **Top-Level Ownership Inheritance:**
  Ownership (`owner_type`, `owner_id`) is strictly enforced at the `RevisionSession` root.
  Child tables (`RevisionQuestion`, `RevisionAttempt`, `RevisionSessionDocument`) inherit
  ownership transitively through foreign keys. This avoids denormalized, redundant ownership
  columns while ensuring strict tenant isolation. New V3 revision sessions prohibit NULL
  ownership.
- **Document Deletion Decoupling & Historical Durability:**
  Deleting an underlying source document must not destroy past revision sessions or learner
  performance history. When a document is deleted:
  - `RevisionSessionDocument` associations for that document are cleanly removed.
  - `RevisionQuestion.source_document_id` is set to `NULL` (`ondelete="SET NULL"`).
  - The `RevisionSession`, `RevisionQuestion`, and `RevisionAttempt` records remain intact.
  - The question's frozen `evidence_snippet` and `evidence_metadata` preserve the exact text
    excerpt and grounding context used when the question was generated, ensuring historical
    review remains fully interpretable even if the source document no longer exists.
- **Guest-to-Account Migration Integration:**
  Guest revision sessions created during anonymous usage are seamlessly transferred to registered
  accounts during signup or login via `GuestMigrationService`, updating `owner_type = "user"` and
  `owner_id = user.id`.
- **Raw Evidence vs. Derived Intelligence Boundary:**
  Phase 3 intentionally limits its scope to storing raw historical evidence (questions, attempts,
  scores, timestamps, answers, and evidence snippets). It does not compute or persist derived
  mastery metrics, spaced repetition intervals, or adaptive recommendation logic. Those belong
  to future milestones and will be derived dynamically from the persistent attempt history.

### V3 — Integration, Isolation & Domain Decoupling (M2 Phase 4)

V3 Milestone 2, Phase 4 completes Milestone 2 by establishing and verifying end-to-end data
integrity, tenant isolation, and domain decoupling guarantees across the persistent database
architecture on both SQLite and PostgreSQL 16:

#### 1. End-to-End Guest-to-Account Lifecycle Guarantee
Anonymous guest usage is an upgrade path rather than an isolated silo:
- A guest session accumulates documents, conversations, and revision sessions.
- Upon signup (`POST /api/v1/auth/signup`), `GuestMigrationService` atomically updates
  ownership (`owner_type = "user"`, `owner_id = user.id`) across all documents, conversations,
  and revision sessions in a single transaction.
- Transitive children (messages, conversation-document joins, revision questions, revision attempts,
  revision-document joins) are preserved in place without id changes or entity duplication.
- The original guest session is revoked (`revoked_at` is set) to prevent replay or orphaned access.

#### 2. Multi-Tenant Revision Data Isolation
Revision data isolation is rooted strictly at the `RevisionSession` aggregate:
- Database queries are scoped using `ownership_service.scope_to_owner(query, RevisionSession, identity)`.
- Explicit authorization checks use `ownership_service.is_owned_by(session, identity)`.
- Users and guests can only access revision sessions they own; cross-tenant session enumeration
  or inspection is prevented at the database query level.
- Child revision entities (questions, attempts, document links) inherit isolation through the
  verified ownership of their parent session.

#### 3. Multi-Document Partial Document Deletion Durability
In multi-document study sessions, learners frequently manage their document library independently
of their historical revision records:
- When a document is deleted via the application service (`routes_documents.delete_document`),
  its `RevisionSessionDocument` join row is removed, and any referencing `RevisionQuestion.source_document_id`
  is set to `NULL` (`ondelete="SET NULL"`).
- Other documents associated with the same revision session remain fully intact in storage and database.
- The `RevisionSession` and all historical `RevisionAttempt` records remain completely unaffected.
- Frozen evidence snapshots (`evidence_snippet` and `evidence_metadata`) in `RevisionQuestion` ensure
  that the question remains completely legible and reviewable even when its original document is deleted.

#### 4. Conversation ↔ Revision Domain Decoupling
Conversations and Revision Sessions share underlying documents as independent consumers:
- Deleting a conversation removes its messages and document associations, leaving revision sessions,
  their questions, and their attempts completely untouched.
- Deleting a revision session cascades only to its child questions, attempts, and session-document joins,
  leaving conversations, messages, and the shared documents completely untouched.
- Neither domain cascades to the other or shares mutable state beyond foreign keys to common documents.

### Future Milestone Boundaries

To maintain clean architectural layering, capabilities belonging to subsequent milestones
are strictly decoupled from Milestone 2:

- **Milestone 3 (Study Experience 2.0):** Advanced structured study modes (Learn/Visualize),
  topic-focused study pipelines, and contextual study actions.
- **Milestone 4 (Revision Mode):** Revision UI, revision API endpoints (`/revision/*`),
  AI revision question generation services, and real-time answer evaluation.
- **Milestone 5 (Learning Intelligence & Progress):** Spaced repetition algorithms, mastery
  estimation, weak-area detection, and revision recommendations.
- **Milestone 6 (Personalized Dashboard):** Home dashboard, progress summaries, and activity feeds.
- **Milestone 7 (Sharing & Export):** Material sharing, export utilities, and privacy controls.
- **Milestone 8 (Production & Deployment):** Cloud object storage, containerization, and production ops.

### V3 Identity Direction

The identity layer is designed as a foundation for:

- authenticated user accounts
- user-owned documents
- user-owned conversations
- persistent revision history
- persistent learning progress
- guest-to-account migration
- backend-enforced data isolation

## Version

Current Version:

V3 — In Progress

Open Existing Document
        OR
Upload PDF / DOCX / PPTX

↓

Document Library

↓

Generate or Restore Cached AI Content

↓

Summary
Flashcards
Quiz
Mind Map
Chat with Documents


## RAG Foundation (V2.0)

LearnFlow now includes the foundational infrastructure required for Retrieval-Augmented Generation (RAG).

### Write Path

Document

↓

Chunking Service

↓

Embedding Provider

↓

DocumentChunk Table

### Read Path

User Query

↓

Embedding Provider

↓

Semantic Retrieval

↓

Relevant Chunks

The RAG foundation powers every conversational feature in LearnFlow, including single-document and multi-document grounded chat. Retrieved chunks are passed to the existing AI provider, which generates grounded answers while preventing responses that cannot be supported by the indexed document.


### Chat Pipeline

User Question
        │
        ▼
Conversation History
        │
        ▼
History-aware Query Rewriting (if needed)
        │
        ▼
Semantic Retrieval
        │
        ▼
Relevant Chunks
        │
        ▼
Grounded Prompt
        │
        ▼
Gemini
        │
        ▼
Grounded Answer
        │
        ▼
Supporting Sources


## Conversational Retrieval (V2 Milestone 6)

Traditional semantic retrieval only considers the user's current question.

Conversational Retrieval first rewrites follow-up questions into standalone queries using recent conversation history.

Example:

User:
What is ls?

↓

Explain it.

↓

Retrieval Query:

Explain the Linux "ls" command.

The rewritten query is used only for retrieval.

The original user question is still passed to the AI model.

Conversation history never becomes factual evidence.

Retrieved document chunks remain the only source of truth.



Workspace

┌──────────────┬──────────────────────┬───────────────┐
│ Library      │ Study Workspace      │ AI Assistant  │
│              │                      │               │
│ Upload       │ Summary              │ Chat          │
│ Search       │ Flashcards           │ Sources       │
│ Sort         │ Quiz                 │ Conversation  │
│ Documents    │ Mind Map             │               │
└──────────────┴──────────────────────┴───────────────┘


## Multi-format Document Pipeline (V2.3)

Uploaded Document

↓

Document Extraction Service

├── PDF
├── DOCX
├── PPTX
└── OCR
    ├── Image Documents
    └── Scanned PDF Pages

↓

Extracted Text

↓

Chunking

↓

Embeddings

↓

Semantic Retrieval

↓

AI Features

• Summary
• Flashcards
• Quiz
• Mind Map
• Chat


## V2.3 — OCR and Document Processing Improvements

V2.3 extends LearnFlow's document pipeline beyond text-native documents by adding OCR support for image documents and scanned PDFs.

OCR processing integrates with the existing document extraction pipeline, allowing OCR-extracted text to flow through the same chunking, embedding, retrieval, and AI-generation pipeline as normal document text.

The application checks for required system-level OCR dependencies at startup and logs actionable warnings when they are unavailable.

Document extraction failures are logged with the underlying exception and document context, making unsupported or incorrectly configured environments diagnosable without changing document status behavior.


## Generated Content Persistence

Generated summaries, flashcards, quizzes, and mind maps are synchronized with the workspace's cached content state after generation.

This ensures generated content survives study-tab switches, where individual study panels may be unmounted and remounted.

The existing backend persistence remains the source of truth across document reloads and refreshes.


## V2.4 — Document Readiness and Chat UX

V2.4 adds document-content validation and improved handling of documents that do not contain readable text.

Before document-based AI generation, the system now verifies that readable document content is available.

'''text
Document
   ↓
Document Readiness
   ↓
Readable text available?
   ├── NO  → No-readable-text state
   │
   └── YES → AI generation / Chat
'''
   
### Conversation Architecture

LearnFlow uses persistent conversations for AI chat.

V2.4 introduced server-backed persistent conversations. The conversation
architecture was implemented incrementally across multiple phases.

**Implemented so far:**

- Conversation and Message persistence
- Conversation-document associations
- Conversation CRUD APIs
- Persistent message/RAG endpoint
- Database-backed conversation history
- Persistent source and grounding metadata
- Frontend conversation management
- Conversation creation and switching
- Conversation deletion
- Conversation rename support
- Persistent conversation history restoration
- Chat document-selection synchronization
- Conversation timestamp handling
- Regression coverage for conversation lifecycle and persistence behavior
- AI-generated conversation title generation
- Semantic title generation using conversation intent and document context
- Protection of manually renamed conversations from automatic title replacement

The conversation persistence migration is now complete. Conversation messages,
metadata, titles, and document associations are server-backed. Only the minimal
active conversation ID is retained locally as a UI restoration pointer.

A conversation consists of:

Conversation
├── Messages
└── ConversationDocuments
        └── Documents


### V2.4 Conversation Persistence

The original V2 chat architecture used client-managed conversation history and
stateless chat requests.

V2.4 introduces server-backed persistent conversations and messages. The
conversation records, message history, titles, and conversation-document
associations are persisted through the backend database (SQLite or PostgreSQL in V3).

The migration from legacy conversation-specific localStorage state is complete.
The frontend retains only the active conversation ID as a minimal UI selection
pointer; conversation content and persistent document context remain
server-backed. 

### Chat Document Selection

Chat document selection is maintained independently from ordinary document
opening behavior.

Adding a document through the Chat upload workflow merges the newly uploaded
document into the current Chat selection rather than replacing the existing
selection.

Documents can be added to or removed from the current conversation without
creating a new conversation.

Changes to the selected document context are persisted to the conversation
through the conversation-document association.

Updating document context does not clear or replace the existing conversation
message history.

Duplicate document selections are prevented.

Unreadable documents are identified and do not prevent readable documents from
being used for Chat.

### Frontend Conversation Management

The Chat workspace provides a persistent conversation interface backed by
server-side conversation records.

User
 ↓
Chat Sidebar
 ↓
Conversation Selection
 ↓
Conversation API
 ↓
Persistent Conversation
 ↓
Persistent Messages
 ↓
Chat Workspace

The frontend supports:

- Creating conversations
- Listing conversations
- Switching conversations
- Renaming conversations
- Deleting conversations
- Restoring conversation history
- Maintaining the selected document context

### AI Conversation Titles

LearnFlow generates an initial conversation title after the first meaningful user
message.

Title generation uses the conversation's user prompt as the primary signal and may
use the selected document filenames as contextual information when needed.

Titles are generated semantically rather than by mechanically concatenating
document filenames or copying the full user prompt.

For multi-document conversations, document context can be used to identify the
subjects being compared when the user asks a comparison-oriented question.

Automatic title generation is performed only for conversations that still have the
default title. A manually renamed conversation is marked as custom and is never
overwritten by automatic title generation.

Title generation is best-effort. A title-generation failure does not prevent the
underlying Chat request from succeeding.

Titles are generated only for the initial conversation title and are not
regenerated after subsequent messages.

#### Conversation

Stores conversation metadata such as:
- id
- title
- title_is_custom
- created_at
- updated_at

#### Message

Stores:
- id
- conversation_id
- role
- content
- position
- sources_json
- grounded
- created_at

#### ConversationDocument

Associates conversations with documents through a many-to-many relationship.

A document can belong to multiple conversations, and a conversation can contain multiple documents.

The association uses a composite primary key:

(conversation_id, document_id)


### Conversation API

POST   /conversations
GET    /conversations
GET    /conversations/{id}
PATCH  /conversations/{id}
DELETE /conversations/{id}
PUT    /conversations/{id}/documents


Conversation persistence was introduced incrementally.

The backend foundation was followed by message persistence and RAG integration,
frontend conversation management, AI conversation title generation, dynamic
conversation document context, and migration away from legacy
conversation-specific localStorage state.

The server/database is now the source of truth for persistent conversation
state.


### Persistent Conversation Message Flow

User Question
      ↓
Conversation
      ↓
Conversation Documents
      ↓
Persistent Conversation History
      ↓
History-aware Retrieval
      ↓
Semantic Retrieval
      ↓
Grounded Answer Generation
      ↓
Persist User + Assistant Messages
      ↓
Update Conversation Activity


Message persistence occurs only after successful AI generation. This
prevents failed AI requests from creating incomplete or misleading
conversation history.

Retrieved source references and grounding metadata are stored with the
assistant message so previous responses remain interpretable even if
document state changes later.


## V3 — Milestone 3: Study Experience 2.0

V3 Milestone 3 expands LearnFlow from a single-document study utility into an intelligent, multi-document learning workspace featuring structured curriculum design (Learn Mode) and conceptual knowledge visualization (Visualize Mode).

### 1. Multi-Document Selection & Readiness Architecture

The Study workspace supports concurrent selection of 1 to 10 documents while preserving 100% backward compatibility for single-document tools.

```text
Selected Documents (1–10)
         ↓
Readiness Classification (Frontend)
   ├── Readable (ready + chars > 0)
   ├── Unreadable (scanned/empty)
   ├── Processing / Uploading
   └── Failed
         ↓
Authoritative Backend Partitioning
   ├── Contributing Documents → RAG Retrieval & Prompt Synthesis
   └── Excluded Documents    → Preserved in Provenance with Exclusion Reasons
```

- **Readiness Classification**: Documents are classified into `readable`, `unreadable`, `processing`, and `failed`.
- **Authoritative Backend Partitioning**: The frontend transmits the complete list of selected document IDs. The backend validates accessibility/ownership and authoritatively partitions documents into contributing vs. excluded subsets, returning explicit provenance metadata.
- **Single-Document Tool Compatibility**: When multiple documents are selected, single-document tools (Summary, Flashcards, Quiz, Mind Map) operate on the currently focused active document. If the active document is unready, informative guidance is shown while leaving the tab strip and multi-document modes accessible.

### 2. Study Workspace Tab Layout

The Study workspace organizes features into a cohesive pedagogical sequence:

`Learn` (1st) | `Summary` | `Flashcards` | `Quiz` | `Mind Map` | `Visualize` (6th)

- **Learn Mode**: Positioned as the primary first tab for guided, top-down curriculum study.
- **Visualize Mode**: Positioned alongside Mind Map as a complementary graphical tool for cross-document concept networks.

### 3. Learn Mode Architecture

Learn Mode provides an interactive, structured curriculum synthesized across all contributing documents.

```text
POST /api/v1/study/learn/outline
   ↓
Structured Curriculum Outline (Topics & Subtopics with Learning Objectives)
   ↓
User selects Topic / Subtopic & Action (Explain / Simplify / Deep Dive / Example)
   ↓
POST /api/v1/study/learn/topic
   ↓
Multi-Document Chunk Retrieval (RAG)
   ↓
Grounded Explanation + Key Terms + Key Takeaways + Source Citations
```

- **Curriculum Outline (`POST /api/v1/study/learn/outline`)**: Synthesizes a structured study outline across contributing documents, bounded to prevent context window overflow.
- **Topic Explanation (`POST /api/v1/study/learn/topic`)**: Generates deep-dive explanations using semantic vector search over selected document chunks. Includes key term definitions, actionable takeaways, and chunk-level source citations.
- **Contextual Actions**:
  - `explain`: Standard grounded tutorial explanation.
  - `simplify`: Plain-language explanation with analogies.
  - `elaborate`: Technical deep-dive into mechanisms and nuances.
  - `example`: Concrete realistic examples grounded in the text.
- **Pedagogical Depths**: `overview`, `standard`, and `in-depth` calibrate detail level.

### 4. Visualize Mode Architecture

Visualize Mode constructs an interactive knowledge graph mapping conceptual relationships across documents.

```text
POST /api/v1/study/visualize/graph
   ↓
AI Provider: Concept Extraction & Relationship Mapping
   ↓
Bounded Graph Schema (Nodes: id, label, summary, category, importance; Edges: source, target, label)
   ↓
RAG Source Citation Retrieval for Central Concepts
   ↓
Frontend D3 Force-Directed Simulation & Interactive Canvas
```

- **Bounded Complexity**: Node and edge limits scale with requested depth:
  - *Overview*: Max 10 nodes / 15 edges
  - *Standard*: Max 16 nodes / 26 edges
  - *In-depth*: Max 22 nodes / 36 edges
- **Concept Node Inspector**: Selecting a node displays its summary, category, importance, incident relationship edges, and grounded chunk citations.
- **Interactive Controls**: Canvas supports zoom, pan, category filtering, search, and reset.

### 5. Ownership, Quotas & State Boundaries

- **Ownership & Isolation**: All study requests validate that requested document IDs belong to the current authenticated user or active guest session (`ownership_service.scope_to_owner`).
- **Guest Usage Accounting**: Guest AI limits are enforced *before* generation. Generation counts are incremented atomically *only after* successful generation.
- **Ephemeral AI State**: Generated Learn curricula and Visualize graphs are retained in memory during the active session and discarded on page reload/document switch. Only lightweight navigation state (`selectedStudyDocumentIds`, `activeDocumentId`, `activeStudyTab`) is persisted in `localStorage`.
- **Stale State Detection**: When the user adds or removes documents from an active study selection, Learn and Visualize modes detect the change and display an unobtrusive prompt offering to regenerate content for the updated selection.


## V3 — Milestone 4: Revision Experience 2.0

V3 Milestone 4 establishes a dedicated, persistent learning evaluation system for active recall, practice, and test readiness across 1 to 10 documents. It replaces ephemeral in-memory quiz states with persistent revision sessions, immutable attempt histories, deterministic MCQ scoring, and rubric-guided AI evaluation.

### 1. Domain Model: Question != Attempt Separation

Milestone 4 strictly separates generated learning prompts from student response attempts to preserve auditability, enable multiple attempts per question, and prevent prompt corruption.

```text
RevisionSession (1)
    │
    ├── RevisionSessionDocument (*) ── Join Table (session_id, document_id)
    │
    ├── RevisionQuestion (*) ───────── Immutable Generated Prompt
    │       │                           (position, question_type, text, options,
    │       │                            correct_answer, explanation, evidence_snippet)
    │       │
    │       └── RevisionAttempt (*) ── Immutable Learner Submission
    │                                   (attempt_number, submitted_answer,
    │                                    is_correct, score, feedback, metadata)
```

- **`RevisionSession`**: Represents a discrete learning event. Stores ownership (`owner_type`, `owner_id`), state (`in_progress` | `completed`), configuration (`difficulty`, `mode`, `question_type`), total questions, final score, and completion timestamp.
- **`RevisionQuestion`**: Immutable generated question row. Stores question prompt, options (for MCQ), reference answer, rubric explanation, source document ID, and frozen evidence citation.
- **`RevisionAttempt`**: Immutable learner answer submission. Stores attempt number (1-indexed per question), submitted answer, evaluation result (`is_correct`, `score`), feedback, and evaluation metadata. Enforced by unique constraint `(question_id, attempt_number)`.

### 2. Dual Evaluation Engine

Milestone 4 separates multiple-choice and open-ended evaluation pathways to optimize performance, prevent unnecessary LLM costs, and enforce strict quota conservation:

```text
Student Submits Answer
          ↓
Question Type Check
    ├── Multiple Choice (`multiple_choice`)
    │       ↓
    │   Deterministic Python Evaluation (evaluate_mcq_answer)
    │       ├── Case-insensitive string matching
    │       ├── Option letter/number prefix matching ('A', 'B', '1', '2')
    │       └── ZERO AI calls, ZERO guest quota consumed
    │
    └── Open-Ended (`open_ended`)
            ↓
        Empty / Trivial Check
            ├── Empty / Sub-threshold → Deterministic 0.0 rejection (ZERO AI calls, ZERO quota)
            └── Non-trivial Answer →
                    ├── Check Guest Quota Pre-Call (403 if exhausted)
                    ├── AI Evaluation via Structured Prompt Rubric
                    │       (Score 0.0–1.0, is_correct >= 0.7, feedback, reasoning)
                    └── Record 1 Guest AI Generation on Success
```

### 3. Authoritative Session Scoring & Completion

- **Authoritative Backend Scoring**: The official session score is computed exclusively on the backend upon completion:
  $$\text{Score} = \frac{\sum_{i=1}^{N} \text{score}(\text{latest\_attempt}(Q_i))}{N}$$
  Unattempted questions contribute $0.0$ to the numerator, with $N$ representing `total_questions`.
- **Completion Invariants**: Calling `POST /api/v1/revision/sessions/{session_id}/complete` transitions status to `completed`, records `completed_at`, and finalizes `score`. Completed sessions strictly reject subsequent attempt submissions (HTTP 400).

### 4. Multi-Document Grounding & Provenance Isolation

- **Character Budgeting**: Input text is proportionally budgeted across contributing documents (`max(1000, 30000 // len(documents))`) to ensure balanced representation without exceeding context windows.
- **Per-Question Provenance**: Every generated question is explicitly attributed to a specific `source_document_id` and carries a verbatim `evidence_snippet`. Multi-document bindings in `RevisionSessionDocument` remain distinct from per-question grounding citations.

### 5. Document Deletion Durability

Revision history remains durable when source documents are deleted from the library:
- Foreign key `RevisionQuestion.source_document_id` uses `ON DELETE SET NULL`.
- Deleting a document removes its association from `RevisionSessionDocument` and clears `source_document_id` on affected questions, but leaves `RevisionSession`, `RevisionQuestion`, and `RevisionAttempt` rows fully intact.
- The frozen `evidence_snippet` text and `evidence_metadata` survive document deletion.
- Serialization layer gracefully represents deleted documents as `"Archived Document"` with `status="archived"`.

### 6. Guest Lifecycle & Data Migration

- **Guest Quota Rules**: Revision session creation consumes 1 AI generation. Deterministic MCQ attempts consume 0 quota. Open-ended evaluation consumes 1 AI generation only on successful evaluation. Quota exhaustion blocks new session creation and open-ended evaluation (HTTP 403 `guest_limit_reached`), while allowing deterministic MCQ practice to proceed unimpeded.
- **Guest-to-Account Migration**: When a guest signs up via `POST /api/v1/auth/signup` with an active guest session cookie, `guest_migration_service.migrate_guest_data_to_user` atomically transfers all `RevisionSession` ownership rows (`owner_type="user"`, `owner_id=user.id`) alongside documents and conversations. Questions, attempts, and scores are preserved verbatim.

### 7. Frontend Revision Workspace Architecture

The frontend provides a dedicated workspace route (`#/revision`) structured into four coordinated states:
- **Setup Launcher**: Multi-document selector (1–10 documents), mode picker (`practice`, `quiz`, `flashcards`), difficulty selector, question count slider, and question type selector (`multiple_choice`, `open_ended`, `mixed`).
- **Active Runner**: Focused question presentation, option selector, open-ended textarea, instant submission feedback, retry mechanism, and keyboard navigation.
- **Session History**: Owner-scoped list of past sessions displaying scores, completion badges, and document chips.
- **Results Review & Resume**: In-progress sessions can be resumed directly at the first unattempted question without question regeneration. Completed sessions render official backend scores, attempt timelines, and source document provenance citations with archived document resilience.

---

## Learning Intelligence & Progress (V3 Milestone 5)

Milestone 5 adds a persistent learning analytics and adaptive recommendation engine to LearnFlow, transforming completed Revision sessions into actionable diagnostic insights, weak-topic detection, and spaced repetition schedules without consuming AI quota or requiring database schema mutations.

### 1. Architectural Invariants & Zero-Quota Design

All progress intelligence is derived deterministically from persisted Revision sessions, questions, and attempts:
- **Zero Schema Migrations**: Operates directly on Milestone 4 tables (`RevisionSession`, `RevisionSessionDocument`, `RevisionQuestion`, `RevisionAttempt`) with single Alembic head `74eb271ec556`.
- **Zero AI Quota Consumption**: All five Progress API endpoints are read-only, execute zero LLM calls, and consume zero guest or user AI quotas.
- **Zero Database Mutations on Read**: GET requests to Progress endpoints perform strictly read-only aggregations and analytics without mutating session or schedule state.

### 2. Progress REST API Endpoints

The progress intelligence layer is exposed via five dedicated endpoints under `/api/v1/progress`:
1. `GET /api/v1/progress/summary`: Returns overall mastery tier, completed session counts, attempt accuracy, continuous 7-, 14-, and 30-day activity timelines, difficulty distributions, and flashcard recall rates.
2. `GET /api/v1/progress/topics`: Returns topic-level mastery evaluations with document provenance, distinct question counts, and assessment tiers.
3. `GET /api/v1/progress/weak-topics`: Detects areas of learner difficulty, calculates the continuous struggle index, and flags actionable topics.
4. `GET /api/v1/progress/spaced-repetition`: Computes document-level review intervals, review urgency, and due dates based on historical performance.
5. `GET /api/v1/progress/recommendations`: Produces a prioritized 3-priority recommendation feed (`spaced_review`, `weak_topic_practice`, `unrevised_document`) with pre-configured action payloads for seamless one-click Revision launching.

### 3. Recency-Decayed Mastery Estimation

Mastery estimation utilizes a continuous exponential decay function with a 14-day half-life to weight recent practice more heavily than past performance:

$$\lambda = \frac{\ln(2)}{14 \times 86400} \approx 5.7302 \times 10^{-7} \text{ s}^{-1}$$

For each attempted question, the score $s_i \in [0.0, 1.0]$ from its most recent attempt is weighted by elapsed time $\Delta t_i = \max(0, t_{\text{ref}} - t_i)$:

$$w_i = e^{-\lambda \Delta t_i}$$

$$\text{Mastery Score} = \frac{\sum_{i=1}^{N} w_i \cdot s_i}{\sum_{i=1}^{N} w_i}$$

- **Assessment Threshold**: A minimum of 3 distinct attempted questions ($N \ge 3$) is strictly required for assessed status (`is_assessed = True`). Entities with fewer than 3 questions remain `unassessed`.
- **Mastery Tiers**:
  - `mastered`: $\text{Score} \ge 0.85$ ($N \ge 3$)
  - `proficient`: $0.70 \le \text{Score} < 0.85$ ($N \ge 3$)
  - `needs_practice`: $\text{Score} < 0.70$ ($N \ge 3$)
  - `unassessed`: $N < 3$ (score defaults to $0.0$, tier is `unassessed`)

### 4. Topic Identity Scoping & Provenance

Topics are extracted from question `evidence_metadata` and normalized using Unicode NFKD normalization and casefolding.
To prevent topic collision across unrelated documents, topic identity is strictly scoped by the composite key:

$$\text{Topic Identity} = (\text{source\_document\_identity}, \text{normalized\_topic\_key})$$

Two different documents with similarly named topics (e.g., "Introduction" in Biology vs. "Introduction" in History) maintain completely separate mastery histories, struggle indices, and recommendation streams.

### 5. Weak-Topic Detection & Struggle Index

A topic is flagged as weak when:
1. It is assessed ($N \ge 3$ distinct attempted questions).
2. Its recency-decayed mastery score is $< 0.70$, OR its incorrect attempt ratio is $> 0.40$.

The struggle index quantifies learner difficulty using an unbounded logarithmic formulation:

$$\text{Struggle Index} = (1.0 - \text{Mastery Score}) \times \ln(1 + \text{Total Attempts}) \times \text{Incorrect Ratio}$$

- **Properties**: Unbounded above, non-negative, reaches $0.0$ on perfect mastery, and scales smoothly with both volume of failures and low mastery.
- **Actionability Safeguards**: A weak topic is flagged as actionable (`is_actionable = True`) only when its source document is live, ready (`status == "ready"`), not archived, and possesses non-empty extracted text.

### 6. Spaced Repetition Review Engine

Spaced repetition computes review intervals for contributing documents based on SM-2 progression:
- **Review Scores**: Average score across all question attempts within a completed session. Raw session review averages determine success using the $\ge 0.70$ threshold before any reporting rounding.
- **Interval Progression**:
  - Success ($\ge 0.70$): Success streak increments ($S \leftarrow S + 1$). Intervals advance:
    - Streak 1: 1 day
    - Streak 2: 3 days
    - Streak 3: 7 days
    - Streak 4: 14 days
    - Streak 5+: 30 days
  - Sub-threshold ($< 0.70$): Streak resets to $0$, next interval resets to 1 day.
- **Review Urgency**:
  $$\text{Urgency} = \frac{\Delta t_{\text{since}}}{\text{interval\_days}}$$
  A document is due for review when $\text{Urgency} \ge 1.0$ (or overdue if $> 1.0$).

### 7. Adaptive Recommendation Priority Hierarchy

The recommendation engine evaluates all learner history and surfaces recommendations strictly ordered by the 3-priority educational hierarchy:
1. **Priority 1 (`spaced_review`)**: Active, actionable documents with revision history where review urgency $\ge 1.0$. Sorted by highest urgency first, earliest due date, document title, and document ID.
2. **Priority 2 (`weak_topic_practice`)**: Actionable weak topics on active documents. Sorted by highest struggle index first, lowest mastery score, document title, topic, and document ID.
3. **Priority 3 (`unrevised_document`)**: Active, ready documents that have never been revised in a completed session. Sorted by document title alphabetically, and document ID.

### 8. Targeted Revision Practice & Atomic Rollback

When a learner accepts a weak-topic recommendation, the system invokes targeted Revision generation:
- **`topic_focus` Constraint**: Passes explicit topic focus to `POST /api/v1/revision/sessions`.
- **Strict Grounding Contract**: Prompt instructs the LLM to verify that document excerpts contain sufficient evidence for the topic.
- **Explicit Support Confirmation**:
  - If supported: LLM returns `{"topic_supported": true, "questions": [...]}` where every question cites a verifiable verbatim evidence snippet.
  - If unsupported: LLM returns `{"topic_supported": false, "questions": []}`, and the backend rejects the request with HTTP 422 (`UnsupportedTopicError`).
- **Atomic Rollback**: If the LLM generates invalid JSON, count mismatch, or unverifiable evidence quotes, the entire transaction rolls back atomically with zero orphaned sessions or questions created (HTTP 502).

### 9. Frontend Learner Progress Workspace (`#/progress`)

The frontend workspace provides an accessible, responsive dashboard structured around five independent resource panels:
- **Metric Cards**: Display overall mastery tier, attempt accuracy, total sessions, and questions attempted. Unavailable metrics render `--` rather than fabricated zeros.
- **Continuous SVG Activity Chart**: Renders dual metrics (questions attempted volume bars and average attempt score polyline). Missing-data days (null average score) render as visible gaps in the SVG path. Score marker circles are strictly anchored to computed SVG data coordinates without coordinate-displacing CSS transforms (`hover:scale`), using non-displacing color transitions on hover to maintain visual stability and prevent boundary overflow.
- **Independent Loading & Retry**: Progress resources load independently via `loadAll`. A network failure on one section retains successful responses from others and provides a localized retry action.
- **Identity Isolation & Generation Guard**: When user identity changes (login, logout, guest transition), in-flight requests are aborted, refresh state is reset, and a generation counter ensures out-of-order responses are discarded.
- **One-Click Launch Handoff**: Recommendations emit authoritative `action_payload` dictionaries stored with the learner's identity scope. Revision mounts safely, verifies document readiness, and launches the pre-configured targeted session.

### 10. Cross-Phase Integration, Guest Migration & Durability Guarantees

- **End-to-End Analytics Pipeline**: The entire intelligence loop is verified across all five endpoints against realistic multi-session learning history (`backend/tests/test_m5_integration.py`).
- **Guest-to-Account Migration**: When a guest learner signs up or authenticates, `migrate_guest_data_to_user` transfers all revision sessions, questions, and attempts to the authenticated user ID. The Progress workspace updates instantly with full learning history without manual recalculation.
- **Document Deletion Durability**: Relies on relational `ON DELETE SET NULL` foreign keys on `RevisionQuestion.source_document_id` and frozen question metadata (`evidence_snippet`, `evidence_metadata`). When an underlying source document is removed, historical mastery scores, question attempts, and review schedules remain intact while active launch recommendations for that document are safely suppressed.
- **Strict Read-Only & Zero-Quota Invariant**: Zero LLM calls and zero database mutations occur during analytics fetching, preserving guest and user AI quotas exclusively for interactive generation features.

---

## Home Dashboard & Unified Learning Hub (V3 Milestone 6)

The Home Dashboard (`frontend/src/pages/HomePage.jsx`, mounted at `#/home` and the default root route `#`) serves as the central operational hub of LearnFlow. It connects all four top-level workspaces—Study (`#/study`), Revision (`#/revision`), Chat (`#/chat`), and Progress (`#/progress`)—into a personalized, action-oriented experience for both guest and authenticated learners.

### 1. Architectural Overview & Component Structure

The Home Dashboard orchestrates six independent data streams without introducing any new backend endpoints, database models, or schema migrations:
1. `GET /api/v1/documents`: Fetches learner documents sorted by `recently_opened` to populate the Continue Studying list (`last_opened_at`), Recent Activity feed, total library size, and onboarding eligibility.
2. `GET /api/v1/revision/sessions`: Surfaces the most recent `in_progress` revision session for duplicate-free resumption and completed sessions for Recent Activity results review.
3. `GET /api/v1/progress/summary`: Provides core high-level metrics (`total_attempted_questions`, `overall_attempt_accuracy`, `total_attempts`, `total_completed_sessions`).
4. `GET /api/v1/progress/spaced-repetition`: Identifies overdue document reviews based on historical SM-2 intervals.
5. `GET /api/v1/progress/recommendations`: Provides prioritized next actions (`spaced_review`, `weak_topic_practice`, `unrevised_document`); Home requests and renders up to 2 recommendations (`limit: 2`).
6. `GET /api/v1/progress/weak-topics`: Fetches weak topics; Home filters and displays up to 2 practice-ready weak topics (`getTopWeakTopics(data, 2)`).

```mermaid
graph TD
    subgraph Home_Dashboard ["Home Dashboard (#/home)"]
        H_GREET["Greeting & 4-Way Quick Actions Grid"]
        H_RESUME["In-Progress Revision Resume Card"]
        H_ACTION["Action Center (Up to 2 Recs & 2 Weak Topics)"]
        H_PULSE["Learning Pulse Ribbon (4 KPIs)"]
        H_RECENT["Recent Activity & Continue Studying"]
        H_ONBOARD["First-Run Onboarding (0 Docs)"]
    end

    subgraph Workspaces ["Destination Workspaces"]
        STUDY["Study Workspace (#/study)"]
        REVISION["Revision Workspace (#/revision)"]
        CHAT["Chat Workspace (#/chat)"]
        PROGRESS["Progress Workspace (#/progress)"]
    end

    H_GREET -->|Quick Actions| STUDY
    H_GREET -->|Quick Actions| REVISION
    H_GREET -->|Quick Actions| CHAT
    H_GREET -->|Quick Actions| PROGRESS
    H_RESUME -->|Resume In-Progress Session| REVISION
    H_ACTION -->|Prefill Setup Handoff| REVISION
    H_PULSE -->|View Full Analytics| PROGRESS
    H_RECENT -->|Open Doc / Review Results| STUDY
    H_RECENT -->|Review Completed Session| REVISION
    H_ONBOARD -->|Upload First Document CTA| STUDY
```

### 2. Greeting, Identity Banner & 4-Way Quick Actions Grid

- **Identity-Aware Greeting**: `formatGreetingTitle(identity)` and `getGreetingSubtitle(identity)` render an identity-tailored welcome header (supporting optional hour-based time-of-day greetings).
- **Guest Session Callout**: Unauthenticated guest learners see a non-intrusive callout explaining browser-local persistence with `Create Account` and `Sign In` modal triggers.
- **4-Way Quick Actions Grid**: Driven by `QUICK_ACTIONS` (`frontend/src/utils/homeState.js`), providing keyboard-accessible direct links to all four workspaces:
  - **Study** (`#/study`): Summaries, flashcards, quizzes & visual concept maps.
  - **Revision** (`#/revision`): Targeted practice sessions, exam quizzes & attempt history.
  - **Chat** (`#/chat`): Grounded Q&A across one document or your entire library.
  - **Progress** (`#/progress`): Topic mastery tracking, weak areas & spaced repetition schedules.

### 3. Continue Where You Left Off & Revision Resumption / Review

To minimize friction when returning to LearnFlow, Home highlights ongoing work cleanly:
- **Continue Studying List**: Displays up to 5 documents with non-null `last_opened_at` timestamps. Clicking an item saves the active document ID via `saveActiveDocumentId(doc.id)` (`localStorage`) and navigates to `#/study`.
- **In-Progress Revision Detection**: `extractInProgressSession(sessions)` scans `listRevisionSessions()` for the newest session where `status === "in_progress"`, enriching `answeredQuestions` via `getRevisionSession(candidate.id)` when needed and rendering an amber resume card with difficulty/mode badges and progress bar.
- **Identity-Scoped Resumption Handoff**: Clicking `Resume Session` calls `savePendingRevisionResume(sessionId, identity)`, persisting an identity-scoped token under `learnflow_pending_revision_resume_v3` in `window.sessionStorage` (with in-memory fallback). `RevisionPage.jsx` delegates handoff coordination to `createRevisionHandoffController` (`frontend/src/utils/revisionHandoff.js`), which verifies identity scope, prevents StrictMode double-mount token loss or stuck loaders, uses generation counters + `AbortController` + a 15-second safety timeout, and routes `in_progress` sessions directly into `RevisionActiveRunner` without duplicating sessions.
- **Completed Session Review via Recent Activity**: Completed revision sessions surfaced in the **Recent Activity** feed link to `#/revision` and invoke `savePendingRevisionResume(item.id, identity)`. When `RevisionPage.jsx` loads the session and detects `session.status === "completed"`, it routes via `handleReviewSession(session)` directly to `RevisionResultsView` (`viewMode === "results"`). Missing or failing session fetches set `resumeError` and fall back cleanly to Session History.

### 4. Home Action Center: Adaptive Recommendations & Weak Areas

Home integrates M5's 3-priority recommendation engine and weak-topic detection into a unified Action Center:
- **Priority Recommendations Section**:
  - Fetches and displays **up to 2** prioritized recommendations (`limit: 2`, `getTopRecommendations(data, 2)`) from `GET /api/v1/progress/recommendations` (`spaced_review`, `weak_topic_practice`, `unrevised_document`), prioritizing actionable items ahead of non-actionable ones.
  - Normalizes both snake_case and camelCase keys and supports `action_payload` / `actionPayload` (`document_ids`, `mode`, `difficulty`, `question_count`, `question_type`, optional `topic_focus`).
- **Focus Areas (Practice-Ready Weak Topics)**:
  - Displays **up to 2** actionable weak topics (`getTopWeakTopics(data, 2)`) sorted by backend struggle ordering, scoped by `(document_id, topic_key)`.
  - Empty State Copy: If no practice-ready weak topics qualify, displays truthful action-oriented copy: *"No practice-ready weak topics right now. Review your complete topic history and learning insights in Progress."*
- **Targeted Revision Setup Handoff**:
  - Clicking a recommendation (`Review Now`, `Practice Topic`, `Start Revision`) or weak-topic CTA (`Practice Topic →`) builds a canonical launch payload via `createLaunchPayloadFromRecommendation` / `createLaunchPayloadFromWeakTopic`, saves it via `savePendingRevisionLaunch(payload, identity)`, and navigates to `#/revision` (or surfaces an accessible `role="alert"` launch error banner if invalid).
  - `#/revision` prefills setup (`viewMode === "launcher"`), validates hydrated documents strictly via `validateHydratedDocumentsForLaunch`, and waits for explicit user confirmation before calling `POST /api/v1/revision/sessions`.

### 5. Learning Pulse KPI Ribbon & Source Schema Contracts

The Learning Pulse ribbon (`frontend/src/components/LearningPulseRibbon.jsx`, `frontend/src/utils/homePulse.js`) provides four core metrics using existing read-only Progress endpoints:

| KPI Metric | Frontend Label | Source API & Field / Derivation | Unassessed / Zero Fallback |
| :--- | :--- | :--- | :--- |
| **Questions Attempted** | Questions Attempted | `GET /api/v1/progress/summary` &rarr; `total_attempted_questions` | `0` when zero; `--` if null/undefined/negative |
| **Overdue Reviews** | Overdue Reviews | `GET /api/v1/progress/spaced-repetition` &rarr; count of schedules where `is_due === true && is_actionable === true && !is_archived && has_history !== false` | `0` when array has no due items; `--` if null/non-array |
| **Attempt Accuracy** | Attempt Accuracy | `GET /api/v1/progress/summary` &rarr; `overall_attempt_accuracy` | `--` when `total_attempts <= 0` or value is null/non-finite |
| **Completed Sessions** | Completed Sessions | `GET /api/v1/progress/summary` &rarr; `total_completed_sessions` | `0` when zero; `--` if null/undefined/negative |

- **Truthful Unassessed Fallback**: When `total_attempts <= 0`, Attempt Accuracy renders `--` rather than a misleading `0%`.
- **Section Cohesion & Resilience**: Loads `getProgressSummary` and `getSpacedRepetitionSchedules({ includeUnreviewedActive: true })` via `Promise.all` with identity-scoped cancellation and a unified Retry banner.

### 6. Recent Activity Feed & Timestamp Semantics

The Recent Activity feed (`mergeRecentLearningActivity` in `frontend/src/utils/homePulse.js`) merges up to 5 chronological items across completed revision sessions and learner documents:
- **Timestamp Semantics Invariant**:
  - Documents with `doc.last_opened_at` appear labeled **`Studied`** using `doc.last_opened_at`.
  - Documents without `last_opened_at` that have `doc.created_at` appear labeled **`Uploaded`** using `doc.created_at`—never mislabeled as studied (whereas **Continue Studying** separately filters strictly to `doc.last_opened_at`).
  - Completed revision sessions (`status === "completed"` with `completed_at`) use `session.completed_at`.
- **Calendar Date Formatting**: `formatActivityDate` formats timestamps into short UTC/locale calendar dates (`toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })`, e.g., `"Oct 22, 2026"`).

### 7. First-Run Onboarding State

When a new user or guest learner has an empty library:
- **Activation Rule**: Renders **only when** `loadingDocs === false`, `docsError === null`, and `allDocuments.length === 0`.
- **Onboarding Guide**: Displays a 3-step introductory walkthrough (`Upload a document`, `Study & generate`, `Test knowledge`) with an `Upload First Document` CTA to `#/study`.
- **State Suppression**: Never displayed when `allDocuments.length > 0`, during loading, or when document loading errors occur.

### 8. Strict Read-Only & Zero-Quota Invariant

- Navigating to or refreshing Home issues only read-only `GET` requests (`/documents`, `/revision/sessions`, `/progress/summary`, `/progress/spaced-repetition`, `/progress/recommendations`, `/progress/weak-topics`).
- Zero AI provider calls and zero database mutations occur from viewing Home.

### 9. Identity Isolation, Concurrency & Lifecycle Safety

- **Generation Counters & Identity Binding**: `HomePage.jsx` binds `currentScope = getIdentityScope(identity)` and increments per-section generation refs (`recGenRef`, `weakTopicsGenRef`, `pulseGenRef`), validating `isRequestCurrent` before committing async responses and aborting old requests via `AbortController` on identity transitions.
- **SessionStorage Handoff Tokens**: One-shot handoff tokens are stored in `window.sessionStorage` (with in-memory fallback) under `learnflow_pending_revision_launch_v3` and `learnflow_pending_revision_resume_v3`, keyed by identity scope.
- **StrictMode-Safe Revision Handoff**: `createRevisionHandoffController` (`frontend/src/utils/revisionHandoff.js`) preserves unsettled tokens across StrictMode simulated unmount → remount, aborts stale fetches on real identity changes, clears spinners reliably, and rejects stale `hydrateDocumentIds` completions.
- **Concurrent MindMap Protection**: `generate_mindmap_for_document` (`backend/app/services/mindmap_service.py`) uses a ref-counted per-document `asyncio.Lock` stored in a `WeakKeyDictionary` per event loop (`_acquire_document_lock`) plus `IntegrityError` rollback and re-query recovery so concurrent MindMap requests persist a single record and deduct guest quota at most once (`routes_mindmap.py`).

### 10. Cross-Phase Integration Verification (`test_m6_integration.py`)

A dedicated integration test suite (`backend/tests/test_m6_integration.py`, 12 tests) verifies cross-phase contracts and invariants:
1. `test_home_endpoints_identity_isolation`: Strict guest vs user resource isolation across all 6 Home endpoints.
2. `test_home_endpoints_consume_zero_ai_quota`: Guarantees zero AI provider calls using `BombAIProvider`.
3. `test_home_dashboard_view_causes_zero_db_mutations`: Snapshot row-count verification across `Document`, `RevisionSession`, `RevisionQuestion`, and `RevisionAttempt`.
4. `test_in_progress_revision_session_surfacing_and_idempotent_resume`: Detection and idempotent detail fetch.
5. `test_completed_revision_session_surfacing_for_review`: Results review data availability.
6. `test_recommendation_and_weak_topic_launch_contracts`: Payload validation, `topic_focus` propagation, and 201 targeted session creation.
7. `test_learning_pulse_kpi_agreement_and_zero_attempt_semantics`: Schema adherence (`total_attempted_questions`, `total_completed_sessions`, `total_attempts`, `overall_attempt_accuracy`) and 0-attempt fallback contract.
8. `test_spaced_repetition_due_review_filtering`: Exclusion of unreviewed active docs and non-due schedules.
9. `test_activity_feed_timestamp_semantics`: Preservation of `created_at` vs `last_opened_at` semantics.
10. `test_first_run_onboarding_condition`: Zero documents vs returning learners.
11. `test_cross_identity_session_switching_leakage_protection`: Cookie switching isolation.
12. `test_m5_and_m6_coexistence_and_compatibility`: Coexistence across M5 progress endpoints and M6 Home queries.

---

## V3.2 – V3.4: Resilience, Caching, Performance & Deployment Architecture

### 1. High-Level System & Deployment Topology

```mermaid
flowchart LR
    Browser["Browser (React 19 + Vite 8 Lazy-Split SPA)"]
    Nginx["Nginx Reverse Proxy (frontend:80 · /api/* & /health · 25 MB upload cap · 120s read timeout)"]
    FastAPI["FastAPI Application (backend:8000 · Uvicorn)"]
    DB["SQLite / PostgreSQL (SQLAlchemy 2.0 + Alembic)"]
    Uploads["Persistent Uploads Volume (/app/uploads)"]
    OCR["OCR Pipeline (tesseract-ocr + poppler-utils)"]
    AI["Resilient AI Chain (Gemini Fallback Models + Optional OpenAI-Compatible Failover)"]

    Browser -->|"HTTP / Cookies"| Nginx
    Nginx -->|"Static Assets (dist/)"| Browser
    Nginx -->|"/api/* & /health"| FastAPI
    FastAPI --> DB
    FastAPI --> Uploads
    FastAPI --> OCR
    FastAPI --> AI
```

### 2. AI Resilience & Artifact Caching Flow

```mermaid
flowchart TD
    Req["Study Request (Concept Map or Learn Outline/Topic)"]
    Lookup["Owner-Scoped SHA-256 Lookup (study_artifact_caches · Alembic 9c4f1e8a2b10)"]
    Hit["Cache Hit: Return Stored JSON (Zero Quota, Instant Hydration)"]
    Primary["Attempt Primary Model (GEMINI_MODEL)"]
    Transient{"Transient 503 / 429 / Timeout?"}
    Backoff["Bounded Exponential Backoff Retries"]
    NotFound{"404 Model Not Found?"}
    CircuitBreak["Circuit-Break Model ID for Process"]
    FallbackChain["Traverse Gemini Fallbacks (gemini-3.8-flash -> gemini-3.5-flash-lite -> gemini-3.1-flash-lite)"]
    OpenRouter{"Optional OpenAI-Compatible Failover Configured?"}
    FailoverCall["Call Backup HTTP Provider (e.g. OpenRouter)"]
    Persist["Upsert study_artifact_caches & Return Response"]
    Err502["Raise AIProviderError (HTTP 502)"]

    Req -->|"Cache Read / force_refresh = false"| Lookup
    Lookup -->|"Found"| Hit
    Lookup -->|"Miss or force_refresh = true"| Primary
    Primary -->|"Success"| Persist
    Primary -->|"Error"| Transient
    Transient -->|"Yes, retries left"| Backoff
    Backoff --> Primary
    Transient -->|"No / Exhausted"| NotFound
    NotFound -->|"Yes"| CircuitBreak
    CircuitBreak --> FallbackChain
    NotFound -->|"No"| FallbackChain
    FallbackChain -->|"Success"| Persist
    FallbackChain -->|"All Gemini Models Failed"| OpenRouter
    OpenRouter -->|"Yes"| FailoverCall
    FailoverCall -->|"Success"| Persist
    FailoverCall -->|"Failure"| Err502
    OpenRouter -->|"No"| Err502
```

### 3. Frontend Performance & Modular Architecture

- **Route Code-Splitting & Vendor Chunking:** [App.jsx](../frontend/src/App.jsx) keeps `HomePage` eagerly loaded for fast initial paint and lazily loads `StudyPage`, `ChatPage`, `RevisionPage`, and `ProgressPage` via `React.lazy` + `<Suspense>`. Paired with Vite 8 / Rolldown `codeSplitting.groups` (`vendor-react` and `vendor-markdown`) in [vite.config.js](../frontend/vite.config.js), the former single `707.36 kB` JS bundle drops to a `140.00 kB` (`35.60 kB` gzip) entry chunk with zero chunk-size warnings (`0` chunks > 500 kB).
- **Event-Driven Copilot Context Handoff:** [shortcutEvents.js](../frontend/src/utils/shortcutEvents.js) emits `learnflow:ask-copilot` custom window events so `ConceptNodeInspector` and `RevisionResultsView` pre-populate and focus `CopilotDrawer` (and attach relevant source documents via `mergeCopilotRequestDocuments`) without prop drilling across page boundaries.
- **Client-Side Portable Exports:** Pure formatters in [markdownExport.js](../frontend/src/utils/markdownExport.js) generate Anki 2.1.54+ `.tsv` decks, RFC 4180 `.csv` spreadsheets, and Revision `.md` study sheets entirely client-side with zero external dependencies.

### 4. Engineering Trade-Offs, Design Decisions & Known Bottlenecks

| Area | Choice Made | Alternative Considered | Why Chosen | Known Trade-Off / Scaling Bottleneck |
| :--- | :--- | :--- | :--- | :--- |
| **Database** | SQLite default + Alembic + PostgreSQL driver (`psycopg2-binary`) | Mandatory standalone PostgreSQL container | Enables zero-ops local setup and instant CI testing while supporting production PostgreSQL migrations cleanly | SQLite exhibits single-writer locking under high concurrent write load; switch `DATABASE_URL` to PostgreSQL for multi-worker production |
| **Authentication** | Local email/password (`bcrypt`) + Guest Mode cookies | Google OAuth + Email OTP | Eliminates external OAuth/SMTP credential setup for local-first study workflows and instant guest onboarding | No federated SSO or automated email verification out of the box |
| **Document Ingestion & OCR** | Synchronous in-process FastAPI extraction (`pypdf`, `pytesseract`, `pdf2image`) | Celery / Redis background worker queue | Keeps deployment to a single backend container with deterministic error reporting | Large scanned PDFs occupy Uvicorn worker threads during OCR; mitigated by 120s Nginx `proxy_read_timeout`, scalable later via task queues |
| **Vector Retrieval (RAG)** | Lightweight local chunking + Gemini embeddings stored in relational DB | Dedicated vector database (Qdrant / `pgvector`) | Zero extra infrastructure and simple cross-DB portability across SQLite and PostgreSQL | Linear in-process similarity scan degrades as document libraries reach tens of thousands of chunks |
| **AI Reliability** | Ordered multi-model fallback chain + SQLite artifact caching | Single-model direct API calls | Survives free-tier rate limits, retired model `404`s, and transient `503` spikes while serving cached artifacts at zero quota | Worst-case request latency increases when traversing retries across multiple fallback models before failover |
