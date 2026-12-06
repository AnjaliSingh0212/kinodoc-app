---
marp: true
theme: default
paginate: true
size: 16:9
style: |
  section {
    background-color: #FBFAF6;
    color: #0F172A;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  h1, h2 {
    color: #0052FF;
  }
  section.lead {
    display: flex;
    flex-direction: column;
    justify-content: center;
    text-align: center;
  }
  code {
    background: #EFF3FF;
    color: #0052FF;
    padding: 0.12em 0.35em;
    border-radius: 4px;
  }
---

<!-- Slide 1: Title & Subtitle -->
<!-- _class: lead -->
<!-- _paginate: false -->

# Kinodoc

### Verify Once. Reuse Everywhere. — AI-Assisted Civic Digital Locker, Deterministic Eligibility Engine & Assisted Verification Platform

---

<!-- Slide 2 -->
## 01 · The Problem — Civic Verification Friction

Citizens and public counters lose time repeating the same manual paperwork for every scheme:

- **Repetitive Uploads**: Re-submitting the exact same Identity, Income, and Domicile proofs across multiple portals.
- **Unstructured & Multilingual Scans**: Blurred PDFs, multi-page annexures, and regional documents (`EN / HI / MR`) trigger manual rejects.
- **Opaque Rules**: Applicants guess scheme cutoffs (income limits, age bounds, residency years, expiry windows) with zero upfront clarity.
- **Zero Portability**: Approved physical/PDF certificates stay siloed per counter instead of unlocking future applications.

> **Core Question:** *Why verify the exact same citizen twice?*

---

<!-- Slide 3 -->
## 02 · The Solution — Unified Civic Verification Loop

Kinodoc connects citizens, Seva Kendra operators, and government officers around **reusable verified facts**:

| Step | Stage | Outcome |
|---|---|---|
| **1** | **Onboard & Consent** | Guided 4-step intake + explicit revocable consent (`account_terms`, `profile_reuse`). |
| **2** | **Smart Vault Ingest** | Upload once -> `SHA-256` dedupe + hybrid `PyMuPDF` + `Tesseract` (`eng`/`hin`/`mar`) + `DocumentAgent`. |
| **3** | **Deterministic Check** | Pure Python rules compute `Eligible`, `Not Eligible`, or `Undetermined` upfront. |
| **4** | **1-Tap Prefill & Sign-Off** | Verified locker facts pre-fill forms; officers approve in a 3-pane workbench. |
| **5** | **Reusable Public Trust** | Issued certificates feed back into the locker with a Zero-PII `/verify/:ref` seal. |

---

<!-- Slide 4 -->
## 03 · Core Capabilities — Citizen Locker & Seva Kendra Desk

- **Citizen Portal (`/citizen/*`)**
  - **Private Digital Vault**: Deduplicates files by `SHA-256`; extracts structured fields into Pydantic schemas with anomalies & confidence scores (`review_status="PENDING"` until confirmed).
  - **8-Scheme Explorer & 1-Tap Checkout**: Pre-fills applications automatically from verified facts, swaps attached proofs per requirement, and tracks timeline updates.
  - **Multilingual Assistant**: Answers scheme questions in `en`, `hi`, and `mr` grounded strictly in official guidelines.

- **Seva Kendra Assisted Desk (`/kendra`)**
  - Built for CSC Village Level Entrepreneurs (VLEs) serving walk-in citizens without smartphones.
  - Citizen lookup & counter onboarding -> Bento readiness filtering -> assisted upload -> 1-tap submission & printable receipt.

![Citizen 1-Tap Apply & Verified Prefill w:520](../exports/linkedin_demo/screens/06_one_tap_apply.png) ![Seva Kendra Bento Desk w:520](../exports/linkedin_demo/screens/08_seva_kendra_desk.png)

---

<!-- Slide 5 -->
## 04 · Governance & Safety — Determinism Over Hallucination

Kinodoc strictly separates **AI assistance** from **binding eligibility and legal sign-off**:

- **Pure Python Rule Engine (`eligibility.py`)**: Evaluates versioned predicates (`lte`, `gte`, `eq`, `in`, `age_gte`, `age_lte`, `issued_within_days`, `not_expired`) plus non-expired vault proofs—AI never computes eligibility verdicts.
- **Sandboxed Antigravity SDK Agents (`backend/app/agents/`)**:
  - `DocumentAgent` (`gemini-3.1-flash-lite`), `CitizenGuideAssistant` & `OfficerReviewCopilot` (`gemini-3.5-flash-lite`).
  - Enforced `policy.deny_all()` sandboxing, citizen-scoped read-only tools, and 3-slot `GeminiKeyPool` cooldown failover.
- **6 Explicit Finite-State Machines (`state_machine.py`)**: `APPLICATION_SM`, `DOCUMENT_PROCESSING_SM`, `EXTRACTION_REVIEW_SM`, `WORKFLOW_EVENT_SM`, `CONSENT_SM`, `KEY_SLOT_SM` — rejecting invalid transitions with HTTP `409 Conflict`.
- **Officer Control & Zero-PII Seal**: 3-pane evidence diff + Green-Lane batch approval + immutable `AuditLog` + public `/verify/:referenceNumber` hiding home address, DOB, and PII.

![Officer Review Workbench w:520](../exports/linkedin_demo/screens/09_officer_review_workspace.png) ![Public Zero-PII Seal w:520](../exports/linkedin_demo/screens/10_public_verify_seal.png)

---

<!-- Slide 6 -->
## 05 · Production Tech Stack & Ecosystem

| Layer | Technologies Implemented |
|---|---|
| **Frontend** | React 19, Vite 8, TypeScript, Astryx Design System (`@astryxdesign/core`, StyleX), `boneyard-js`, Phosphor Icons |
| **Backend & Security** | Python 3.11+, FastAPI, SQLAlchemy 2.0 Async, Pydantic v2, Argon2id + HS256 JWT RBAC, `PiiRedactingFilter` |
| **Database & Vault** | PostgreSQL 16 (19 ORM models, 5 Alembic migrations), Private Vault Storage / AWS S3 (`SSE-S3 AES256`) |
| **OCR & AI** | `PyMuPDF` (`fitz`), Pillow, Tesseract OCR (`eng`/`hin`/`mar`), Google Antigravity SDK + Gemini Flash-Lite |
| **Integrations & QA** | **Olostep** (`OlostepCache` official guideline retrieval) · **n8n** (`HMAC-SHA256` idempotent alerts) · **Keploy** (FastAPI + `:5432` API replay) + `13` Pytest async suites |

---

<!-- Slide 7 -->
## 06 · Verification Readiness & Impact

- **End-to-End Reproducibility**: Single-command local startup (`start.bat` / `docker-compose.yml`), `13` backend `pytest` suites, TypeScript/Vite build (`tsc -b`), Keploy API regression coverage, and AWS deployment blueprint (`infra/aws/DEPLOYMENT.md`).
- **Privacy & Auditability by Default**: Explicit revocable user consent, server-side PII log redaction, signed webhooks, and cryptographic integrity references (`KND-YYYY-XXXXXX`).
- **Four Connected Portals, One Source of Truth**: Citizens own their verified identity facts; Seva Kendras bridge offline access; officers retain 100% decision authority.

### **Verify once. Reuse everywhere.**
*Showcase Video:* `exports/product_video/kinodoc_youtube_1080p.mp4` · *Architecture:* `docs/architecture.md` · *Spec:* `docs/SRS.md`
