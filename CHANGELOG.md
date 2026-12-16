# Changelog

All notable releases and milestone additions for LearnFlow are summarized below. For commit-level engineering notes, design rationale, and verification metrics, see the [Development Log](docs/DEVLOG.md).

---

## v3.4.0 — Final Freeze: CI, Docker Deployment, Code-Splitting & Architecture Docs

- **Frontend Code-Splitting & Vendor Chunking:** Converted secondary routes (`StudyPage`, `ChatPage`, `RevisionPage`, `ProgressPage`) to `React.lazy` + `<Suspense>` while keeping `HomePage` eager, and configured Vite 8 Rolldown `codeSplitting.groups` (`vendor-react`, `vendor-markdown`) — shrinking the initial entry JS chunk to `140.00 kB` (`35.60 kB` gzip) with zero chunk-size warnings.
- **Docker Compose Production Stack:** Added `backend/Dockerfile` (`python:3.12-slim` with `tesseract-ocr` and `poppler-utils`), multi-stage `frontend/Dockerfile` (`node:24-alpine` -> `nginx:1.27-alpine` with `/api/` and `/health` reverse proxy), `.dockerignore`, and `docker-compose.yml` with persistent volumes; pinned `httpx==0.28.1` and supported relative same-origin `VITE_API_BASE_URL=""`.
- **GitHub Actions CI:** Added `.github/workflows/ci.yml` running backend `pytest` and frontend `npm test` + `npm run build` on pushes and pull requests to `main`.
- **Architecture Documentation Freeze:** Added Mermaid topology and AI resilience/caching diagrams plus an engineering trade-offs matrix in [docs/architecture.md](docs/architecture.md).

---

## v3.3.0 — Portable Study Exports & Legacy Markmap Cleanup

- **Portable Flashcards & Revision Exports:** Added an accessible **Export** dropdown menu in `FlashcardsPanel` for Anki 2.1.54+ `.tsv` decks (`#separator:tab`, `#html:true`, `#tags column:3`, escaped HTML, `<br>` newlines, normalized tabs, `learnflow` + document slug tags), RFC 4180 `.csv`, and Markdown; added **Export Study Sheet** (`.md`) on `RevisionResultsView` with session metrics, contributing documents, latest-attempt reviews, explanations, and evidence blockquotes.
- **Legacy Markmap / Graph Cleanup:** Removed unused `MindMapPanel.jsx`, `ConceptGraphCanvas.jsx`, `treeToMarkdown.js`, and `frontend/src/api/mindmap.js`; uninstalled `markmap-lib` and `markmap-view` (`-81` npm packages); and removed the unused `getMindMap` prefetch in `StudyPage.jsx` while keeping the `localStorage` `"mindmap" -> "visualize"` upgrade guard.

---

## v3.2.0 — AI Resilience, Study Artifact Caching & Deep Copilot Hooks

- **Backend AI Resilience:** Added an ordered multi-model Gemini fallback chain (`GEMINI_MODEL` -> `gemini-3.8-flash` -> `gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`), bounded exponential backoff retries on `503`/`429`/timeouts, `404` model circuit-breaking, hardened `GeminiEmbeddingProvider` retries, and optional OpenAI-compatible HTTP failover (`OpenRouter`).
- **SQLite + Alembic Artifact Persistence:** Added the `study_artifact_caches` table (`9c4f1e8a2b10`) for Concept Maps and Learn Mode outlines/topics with owner-scoped SHA-256 cache keys, quota-free `GET` hydration on mount, and explicit `force_refresh` regeneration.
- **Concept Map Branch Polish:** Added `450ms` cubic ease-out emerge/retract branch transitions with synchronized Bézier link interpolation, reduced-motion support, and per-branch hide (`×`) / parent `+N hidden` / `Show all` restore controls.
- **Deep Copilot Context Hooks:** Added **"Ask Copilot about this concept"** in `ConceptNodeInspector` and **"Explain with Copilot"** / **"Go deeper with Copilot"** in `RevisionResultsView`, automatically attaching source documents and focusing the pre-filled composer in `CopilotDrawer`.

---

## v3.1.0 — 5-Phase Workspace UI/UX Redesign

- **Phase 1 — Design System & Shell:** Added Tailwind CSS v4 semantic tokens, `.lf-display` + `JetBrains Mono` typography, frosted header navigation, portalized modals (`Modal.jsx`), theme-aware `FlowMascot`, and auth-synced boot splash (`IntroSplash.jsx`).
- **Phase 2 — Home Cockpit:** Redesigned `#/home` into an asymmetric 8/4 cockpit with state-driven `FlowMascot` companion, compact 2×2 `LearningPulseRibbon`, and vertical Recent Activity timeline.
- **Phase 3 — Unified Click-to-Expand Concept Map:** Consolidated Study's `Visualize` and `Mind Map` tabs into a single horizontal NotebookLM-style expandable **Concept Map** (`ExpandableMapCanvas.jsx`) paired with `ConceptNodeInspector`.
- **Phase 4 — Flow Copilot Drawer:** Added the side-mounted **Flow Copilot** drawer (`Ctrl/Cmd + J`) reusing `<ChatPanel />` with Study document synchronization and `#/chat` handoff.
- **Phase 5 — Polish & Contrast Sweep:** Refined Revision, Progress, Study reading tabs, Auth, and Settings across Light/Dark modes and all 4 accents (`blue`, `purple`, `green`, `orange`), adding `FlowMascot` feedback in `RevisionResultsView`.

---

## v3.0.0 — Core V3 Platform (Milestones 1–6)

- **Milestone 6 — Home Dashboard (`v3.0.0-m6`):** Read-only, zero-quota Home dashboard (`#/home` / `#`) with time-aware greeting, quick actions, Continue Studying, in-progress/completed Revision handoffs, 3-priority Action Center, weak-topic Focus Areas, Learning Pulse KPIs, first-run onboarding, and strict identity isolation.
- **Milestone 5 — Learning Intelligence & Progress (`v3.0.0-m5`):** Dedicated `#/progress` workspace backed by 5 zero-quota analytics endpoints featuring 14-day half-life recency-decayed mastery, topic mastery scoped by `(document, normalized_topic)`, weak-topic struggle index, SM-2 spaced repetition scheduling, 3-priority adaptive recommendations, and verifiable `topic_focus` Revision targeting.
- **Milestone 4 — Revision Experience 2.0:** Multi-document revision workspace (`#/revision`) supporting 1–10 documents, `Question != Attempt` immutable tracking, zero-quota deterministic MCQ grading, rubric-guided AI open-ended grading, session history/resume/retake, and `ON DELETE SET NULL` archived document durability.
- **Milestone 3 — Study Experience 2.0:** Multi-document Study workspace (`1–10` documents) with readiness classification, Learn Mode (`POST /api/v1/study/learn/outline`, `POST /api/v1/study/learn/topic`) with pedagogical depth and contextual actions, and Visualize Mode (`POST /api/v1/study/visualize/graph`).
- **Milestone 2 — Database & User Data Architecture:** Alembic migration infrastructure (`alembic/`), PostgreSQL + SQLite dialect compatibility, timezone-aware timestamps, owner isolation (`owner_type`, `owner_id`), legacy SQLite drift detection, and `sqlite_to_postgres` data migration CLI (`python -m app.db.cli migrate`).
- **Milestone 1 — Authentication & Guest Access:** Signed guest session cookies, server-enforced guest usage quotas, `bcrypt` email/password signup/signin/logout, and transactional guest-to-account data migration.

---

## v2.4.0 — Document Readiness & Persistent Conversations

- **Milestone 2 — Persistent Conversations:** Server-backed conversation CRUD, message and citation persistence, AI-generated semantic titles (preserving manual renames), dynamic per-conversation document context, and `localStorage` message-cache removal.
- **Milestone 1 — Chat UX Polish:** Readability-aware multi-document Chat handling, zero-readable-text guards preventing fabricated AI outputs, and upload synchronization.

---

## v2.3.0 — OCR & Document Extraction Reliability

- Added OCR text extraction for PNG/JPG image uploads and scanned PDFs via `pytesseract` (`tesseract-ocr`) and `pdf2image` (`poppler-utils`), startup dependency warnings, and cross-tab Study cache persistence.

---

## v2.2.0 — Multi-Format Support & Balanced Retrieval

- Added DOCX and PPTX extraction alongside PDF in the unified document pipeline, plus adaptive per-document RAG chunk budgeting, deduplication, and comparison-aware multi-document retrieval.

---

## v2.1.0 — Workspace UX, Persistence & Personalization

- Redesigned three-panel layout, workspace session restoration, Light/Dark/System themes, accent color palettes, Comfortable/Compact density modes, reduced-motion support, GitHub-flavored Markdown chat rendering, keyboard shortcuts, and stop/copy/regenerate controls.

---

## v2.0.0 — RAG Foundation & Conversational Chat

- Added document chunking, semantic embeddings, vector indexing/search, grounded single- and multi-document RAG chat with source citations, multi-turn memory, and history-aware query condensation.

---

## v1.2.0 — Library Search, Metadata & Markdown Exports

- Added document library search, sorting, rename validation, file metadata (upload date, last opened, file size, PDF page count), and Markdown export helpers.

---

## v1.1.0 — Persistent Library & Cached Study Content

- Added persistent document reopening, server-cached AI artifacts, and Copy/Download actions.

---

## v1.0.0 — Initial Release

- Delivered foundational PDF upload, text extraction, and AI-generated Summaries, Flashcards, Quizzes, and Mind Maps.
