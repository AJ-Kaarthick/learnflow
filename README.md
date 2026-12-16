# LearnFlow

[![CI](https://github.com/AJ-Kaarthick/learnflow/actions/workflows/ci.yml/badge.svg)](https://github.com/AJ-Kaarthick/learnflow/actions/workflows/ci.yml)

LearnFlow is an AI-powered, local-first study workspace that transforms PDF, DOCX, PPTX, and image documents (with OCR) into structured curricula, interactive Concept Maps, flashcards, quizzes, adaptive Revision sessions, Progress analytics, and grounded RAG conversations with a side-mounted Flow Copilot.

> [Architecture & Trade-Offs](docs/architecture.md) · [Changelog](CHANGELOG.md) · [Development Log](docs/DEVLOG.md)

---

## Screenshots

> Visual walkthrough captures will be added under `docs/screenshots/` in the upcoming media update.
> Planned views: Home Cockpit (`#/home`), Study Concept Map & Learn Mode (`#/study`), Flow Copilot Drawer, Revision Results (`#/revision`), and Progress Analytics (`#/progress`).

---

## Quick Start

### Docker Compose (Recommended)

Run the full production stack — Nginx serving the code-split Vite bundle on port `5173` and proxying `/api/` + `/health` to FastAPI + OCR on port `8000` with persistent volumes (`learnflow_data`, `learnflow_uploads`):

```bash
GEMINI_API_KEY=your_api_key docker compose up --build
```

You can also place `GEMINI_API_KEY` (and optional fallback settings from [backend/.env.example](backend/.env.example)) inside `backend/.env` before running `docker compose up --build`, then open `http://localhost:5173`.

### Manual Local Development

#### Backend (`Python 3.12`)

For OCR on images and scanned PDFs, install the host OS binaries first (`sudo apt install tesseract-ocr poppler-utils` on Debian/Ubuntu or `brew install tesseract poppler` on macOS).

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env
# Add GEMINI_API_KEY (and optional AI_FALLBACK_* keys) to .env
uvicorn app.main:app --reload --port 8000
```

Run backend tests (`APP_ENV=test` / mock providers — no live API calls required):

```bash
cd backend && .venv/bin/python -m pytest -q
```

#### Frontend (`Node 24`)

```bash
cd frontend
npm ci
npm run dev
```

Run frontend tests and production build:

```bash
cd frontend && npm test && npm run build
```

---

## Core Capabilities

- **Document Ingestion & OCR:** Upload PDF, DOCX, PPTX, PNG, and JPG files (including scanned PDFs via `pytesseract` + `pdf2image`), with library search, sorting, rename validation, file metadata, and unreadable-text guards.
- **Multi-Document Study Workspace (`#/study`):** Study 1–10 selected documents across 5 consolidated tabs — **`Learn | Concept Map | Summary | Flashcards | Quiz`**:
  - **Learn Mode:** RAG-grounded structured curriculum outlines and topic deep-dives with contextual actions (`Explain`, `Simplify`, `Deep Dive`, `Example`) and depth presets (`Overview`, `Standard`, `In-Depth`).
  - **Concept Map:** NotebookLM-style click-to-expand horizontal tree canvas (`ExpandableMapCanvas`) with smooth 450 ms branch animations, per-branch hide/restore, and synchronized `ConceptNodeInspector` source citations.
  - **Artifact Caching:** SQLite + Alembic caching (`study_artifact_caches`) loads saved Concept Maps and Learn outlines/topics immediately without spending quota, with explicit `Regenerate` (`force_refresh`) support.
  - **Summary, Flashcards & Quiz:** Fast per-document study generation with persistent tab caching.
- **Portable Exports:** Export flashcards via the **Export** menu as Anki 2.1.54+ `.tsv` (HTML-formatted with `<br>` newlines and sanitized tags), RFC 4180 `.csv`, or `.md`; export completed Revision sessions as Markdown study sheets (**Export Study Sheet**); and download Summaries, Quizzes, and Concept Maps as `.md`.
- **Grounded RAG Chat & Flow Copilot (`#/chat` & `Ctrl/Cmd + J`):** Server-persisted multi-document conversations with history-aware query condensation, AI-generated titles, dynamic document attachment, the side-mounted **Flow Copilot** drawer synced to Study documents, and one-click context hooks from Concept Map nodes and Revision results.
- **Revision Workspace (`#/revision`):** Multi-document sessions (`MCQ`, `Open-Ended`, `Mixed`) with immutable attempt tracking (`Question != Attempt`), zero-quota deterministic MCQ scoring, rubric-guided AI open-ended evaluation, in-progress resume, and archived-document provenance retention.
- **Home Cockpit & Progress Analytics (`#/home`, `#/progress`):** Zero-quota read-only Home cockpit with Learning Pulse KPIs and Recent Activity timeline; Progress dashboard computing 14-day half-life recency-decayed mastery, struggle-index weak topics, SM-2 spaced repetition schedules, and 3-priority targeted practice recommendations.
- **Identity, Resilience & Theming:** Guest Mode cookies with usage quotas, local `bcrypt` email/password auth with transactional guest-to-account migration, multi-model Gemini fallback chain (`gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) with `404` circuit-breaking + optional OpenAI-compatible failover (`OpenRouter`), Light/Dark/System themes, 4 accent palettes, and Comfortable/Compact density modes.

---

## Tech Stack & Architecture

- **Frontend:** React 19, Vite 8 (route-level `React.lazy` + Rolldown vendor chunking), Tailwind CSS v4, `react-markdown`, `remark-gfm`
- **Backend:** FastAPI, Uvicorn, Python 3.12, SQLAlchemy 2.0, Alembic, `bcrypt`, `pypdf`, `python-docx`, `python-pptx`, `pytesseract`, `pdf2image`
- **Database:** SQLite default for zero-ops local/Docker setup, with full Alembic & PostgreSQL compatibility (`psycopg2-binary`) and migration CLI (`python -m app.db.cli migrate`)
- **AI:** Google Gemini (`google-genai`) with ordered model fallback & embedding retries (`httpx`), plus optional OpenAI-compatible failover

### Design Highlights & Trade-Offs

- **Zero-Ops SQLite Default + PostgreSQL Path:** Runs out of the box on a single SQLite file while sharing one Alembic migration chain and `psycopg2-binary` driver for PostgreSQL scaling.
- **Local Auth + Guest Mode:** Instant cookie-backed Guest exploration with optional email/password upgrade avoids external OAuth/SMTP credential setup.
- **Portable RAG & Synchronous Ingestion:** Stores embeddings cleanly in SQLite/PostgreSQL without requiring a separate vector DB or Celery/Redis broker, trading high-volume concurrency for simple single-container deployment.

See [docs/architecture.md](docs/architecture.md) for Mermaid system topology and AI fallback diagrams plus the full trade-offs matrix.

---

## Documentation

- [System Architecture, Diagrams & Trade-Offs](docs/architecture.md)
- [Release Changelog](CHANGELOG.md)
- [Engineering Development Log](docs/DEVLOG.md)
- [Backend Configuration Template](backend/.env.example)
