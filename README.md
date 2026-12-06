<div align="center">
  <img src="frontend/public/kinodoc-logo.png" alt="Kinodoc Logo" width="96" />
  <h1>Kinodoc</h1>
  <p><strong>AI-Assisted Civic Digital Locker, Deterministic Eligibility Engine &amp; Assisted Verification Platform</strong></p>
  <p>
    <a href="https://github.com/AnjaliSingh0212/kinodoc-app/blob/main/exports/product_video/kinodoc_demo_10mb.mp4?raw=true">
      <img src="exports/product_video/kinodoc_demo_poster.jpg" alt="Watch Kinodoc Product Demo (9.1 MB MP4)" width="760" />
    </a>
  </p>
  <p>
    <a href="https://github.com/AnjaliSingh0212/kinodoc-app/blob/main/exports/product_video/kinodoc_demo_10mb.mp4?raw=true"><strong>&#9654; Watch Product Demo (9.1 MB &middot; 88s MP4)</strong></a> &middot;
    <a href="docs/presentation.md">7-Slide Presentation</a>
  </p>
  <p>
    <a href="docs/SRS.md">SRS v2.0</a> ·
    <a href="docs/architecture.md">Architecture</a> ·
    <a href="docs/requirements.md">Requirements</a> ·
    <a href="docs/implementation_plan.md">Implementation Plan</a>
  </p>
</div>

---

## Overview

**Kinodoc** connects citizens, Common Service Centre (Seva Kendra) operators, and government officers on a unified platform designed to eliminate repetitive document uploads while keeping **deterministic eligibility rules** and **human officer decisions** strictly separated from AI assistance.

> **Demonstration Notice:** All citizen records, schemes, eligibility rules, and sample certificates in this repository are synthetic demonstration data (`app.db.seed`) and are not connected to official government identity registries.

---

## Portals & Core Capabilities

| Surface | Route | Key Features |
|---|---|---|
| **Public Landing & Credential Seal** | `/`, `/verify/:referenceNumber` | Product architecture overview and public **zero-PII verification seal** displaying scheme, department, masked holder initials, issuance/expiry dates, and integrity reference code. |
| **Citizen Portal** | `/citizen/*` | **4-step onboarding & Terms consent**, reusable Digital Locker with **SHA-256 duplicate protection**, hybrid **PyMuPDF + Tesseract + AI extraction**, 8-scheme eligibility checker, **1-Tap Prefilled Checkout**, consent revocation ledger, and **multilingual (`en`/`hi`/`mr`) AI Assistant**. |
| **Seva Kendra Counter Desk** | `/kendra` | CSC VLE assisted intake: citizen lookup, walk-in onboarding with counter consent, **Bento-filtered scheme readiness**, assisted document upload/confirmation, 1-tap submission, and printable tracking receipts. |
| **Officer Review Portal** | `/officer/*` | Workload KPIs, filterable review queue, Green-Lane batch approval, **3-pane review workbench** (Original Evidence, Citizen vs. OCR Provenance, Deterministic Rules + AI Co-Pilot + Decision Center), credential issuance, and immutable Audit Logs. |

---

## System Architecture & Governance

- **Deterministic Eligibility Engine** (`backend/app/services/eligibility.py`): Evaluates versioned predicates (`lte`, `gte`, `eq`, `in`, `age_gte`, `age_lte`, `issued_within_days`, `not_expired`) and non-expired vault proofs cleanly into `Eligible`, `Not Eligible`, or `Undetermined`.
- **Sandboxed AI Agents** (`backend/app/agents/`): Built with the Google Antigravity SDK (`google-antigravity`) using `gemini-3.1-flash-lite` (document extraction) and `gemini-3.5-flash-lite` (Citizen Assistant & Officer Co-Pilot), backed by a **3-account `GeminiKeyPool`** cooldown failover router and `policy.deny_all()` tool sandboxing.
- **6 Explicit Finite-State Machines** (`backend/app/core/state_machine.py`): Enforces valid transitions for `APPLICATION_SM`, `DOCUMENT_PROCESSING_SM`, `EXTRACTION_REVIEW_SM`, `WORKFLOW_EVENT_SM`, `CONSENT_SM`, and `KEY_SLOT_SM`.
- **Security & Privacy**: Salted **Argon2id** password hashing, HS256 JWT RBAC (`citizen`, `operator`, `officer`), HMAC-SHA256-signed `n8n` webhooks with idempotency keys, `PiiRedactingFilter` log masking, and private local/S3 document storage.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8, TypeScript, Astryx Design System (`@astryxdesign/core`, StyleX), `boneyard-js` DOM skeletons, Phosphor Icons |
| **Backend** | Python 3.11+, FastAPI, Uvicorn, SQLAlchemy 2.0 Async, Alembic, Pydantic v2 |
| **Database & Storage** | PostgreSQL 16 (5 Alembic migrations), Local Private Vault / Amazon S3 (SSE-S3) |
| **OCR & AI** | PyMuPDF (`fitz`), Pillow, Tesseract OCR (`eng`/`hin`/`mar`), Google Antigravity SDK (`gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`) |
| **Integrations & Testing** | Olostep (`OlostepCache`), n8n, Mailpit, Pytest (13 async suites), Keploy, `tsc -b`, `oxlint` |

---

## Quick Start (Local Development)

### Prerequisites
- Python `>= 3.11`, Node.js `>= 20`, Docker & Docker Compose
- Optional for local OCR/integrations: Tesseract OCR (`eng`, `hin`, `mar`), Gemini API keys, Olostep API key

### 1. Configure Environment
```bash
cp .env.example .env
# Populate JWT_SECRET_KEY and optional GEMINI_KEY_1..3 / OLOSTEP in .env (never commit .env)
```

### 2. One-Command Launch (Windows)
```powershell
.\start.bat
```
This starts PostgreSQL (`docker compose up -d postgres`), runs Alembic migrations (`alembic upgrade head`), seeds demo records (`python -m app.db.seed`), and starts FastAPI (`http://127.0.0.1:8000`) and Vite (`http://127.0.0.1:5173`).

### 3. Manual Setup (Cross-Platform)
```bash
# Database
docker compose up -d postgres

# Backend
cd backend
python -m venv .venv
# Activate .venv, then:
pip install -e ".[dev]"
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --host 127.0.0.1 --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

### Seeded Synthetic Demo Accounts

| Role | Email | Password |
|---|---|---|
| **Citizen (Verified Locker)** | `asha.demo@demo.kinodoc.in` | `DemoCitizen@123` |
| **Citizen (Onboarding)** | `rohan.demo@demo.kinodoc.in` | `DemoCitizen@123` |
| **Seva Kendra Operator (CSC)** | `kendra.demo@demo.kinodoc.in` | `DemoKendra@123` |
| **Revenue Officer** | `officer.demo@demo.kinodoc.in` | `DemoOfficer@123` |

---

## Verification & Documentation

- **Backend Tests (`13` suites)**: `cd backend && pytest -v`
- **Frontend Checks**: `cd frontend && npx tsc -b && npm run lint && npm run build`
- **Documentation**:
  - [Software Requirements Specification (`docs/SRS.md`)](docs/SRS.md)
  - [System Architecture (`docs/architecture.md`)](docs/architecture.md)
  - [Requirements Specification (`docs/requirements.md`)](docs/requirements.md)
  - [Modular Implementation Plan (`docs/implementation_plan.md`)](docs/implementation_plan.md)
  - [Visual Design System (`docs/dessign.md`)](docs/dessign.md)
