# Kinodoc — Modular Implementation Plan

## Goal Description

Build **Kinodoc**, a dual-portal AI-assisted government service and application platform implementing [SRS.md](file:///c:/Users/Admin/Downloads/homingo_B2/docs/SRS.md) using a **phase-by-phase, module-by-module** creation and integration workflow.

- **Citizen Portal**: Reusable verified digital profile with consent ledger, SHA-256 private document vault, PyMuPDF + Tesseract + multimodal AI standardization, service discovery across 3 synthetic demonstration schemes (**Income Certificate**, **Domicile Certificate**, **Senior Citizen Assistance Card**), deterministic eligibility evaluation (`Eligible` / `Not Eligible` / `Undetermined`), prefilled applications, and a multilingual (`en`/`hi`/`mr`) guide assistant.
- **Government Officer Portal**: Filterable application queue, split-pane verification workspace (original file beside standardized fields, deterministic rule results, and preliminary AI findings), correction requests (`Action Required`), formal `Approved` / `Rejected` decisions with mandatory remarks, and immutable audit logging.
- **AI Runtime**: **Google Antigravity SDK** (`google-antigravity`) restricted strictly to **`gemini-3.1-flash-lite`** and **`gemini-3.5-flash-lite`**, backed by a **3-account Gemini API key pool** (`GEMINI_KEY_1`, `GEMINI_KEY_2`, `GEMINI_KEY_3`) with workload routing and automatic `429`/quota failover.
- **Frontend UI**: **React 19 + Vite + TypeScript + Astryx Design System** (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`, `@astryxdesign/cli`), themed via `defineTheme` to carry the institutional visual tokens from [dessign.md](file:///c:/Users/Admin/Downloads/homingo_B2/docs/dessign.md).
- **Deployment Target**: Local development via **Docker Compose** (PostgreSQL + n8n + Keploy) and production deployment on **AWS Free Tier** (Amazon RDS PostgreSQL + private Amazon S3 + EC2/App Runner + S3/CloudFront).

---

## User Review Required

> [!IMPORTANT]
> **1. Strict Model Policy & Multi-Account Gemini Key Rotation**
> - Only two models are permitted across the entire codebase:
>   - `gemini-3.1-flash-lite` — low-latency document field extraction, OCR text normalization, and translation (`DocumentAgent`).
>   - `gemini-3.5-flash-lite` — multi-step tool-calling & sub-agent orchestration (`CitizenGuideAssistant`, `OfficerReviewCopilot`).
> - Because `GEMINI_KEY_1`, `GEMINI_KEY_2`, and `GEMINI_KEY_3` in `.env` belong to **three separate Google AI Studio accounts**, we will implement `GeminiKeyPool` in `backend/app/agents/key_pool.py`:
>   - Assigns dedicated primary keys per workload (`KEY_1` -> Extraction, `KEY_2` -> Citizen Assistant, `KEY_3` -> Officer Co-Pilot) to distribute rate limits across accounts.
>   - On `429` / quota exhaustion or transient key failure, places that key into a timed cooldown and automatically retries with the next healthy account key via `LocalAgentConfig(api_key=...)`.

> [!CAUTION]
> **2. AI Governance & Antigravity SDK Tool Sandboxing (`SRS §6.2`, `BR-007`)**
> - Deterministic Python rules calculate `Eligible` / `Not Eligible` / `Undetermined`. Antigravity agents never issue official eligibility verdicts or approve/reject applications.
> - Every backend-hosted Antigravity agent disables built-in filesystem/shell tools (`CapabilitiesConfig(disabled_tools=[RUN_COMMAND, CREATE_FILE, EDIT_FILE, VIEW_FILE, LIST_DIR, SEARCH_DIR, FIND_FILE, GENERATE_IMAGE])`) and enforces `policies=[policy.deny_all(), ...]` with only explicit safe domain Python tools allowlisted.

> [!WARNING]
> **3. Astryx UI Conventions & `dessign.md` Reconciliation**
> - All React UI will be built with **Astryx** (`@astryxdesign/core` + custom theme extending `theme-neutral` using `#0052ff` primary blue, `#0a0b0d` dark hero bands via `<Theme mode="dark">`, `#ffffff`/`#f7f7f7` light bands, Inter typography, `24px` cards, pill CTAs, `#05b169`/`#cf202f` status text).
> - Per Astryx guardrails: no raw `<div>`/`<span>` where Astryx primitives (`VStack`, `HStack`, `Grid`, `Section`, `Card`, `Heading`, `Text`) fit; strict `label` & `is*`/`has*` prop conventions; SVG icons only (zero emojis, zero purple/violet palettes); tabular numerals via CSS `font-variant-numeric: tabular-nums` and monospace reserved strictly for SHA-256 hashes & reference IDs.

> [!NOTE]
> **4. Tesseract OCR Setup**
> - `UB-Mannheim.TesseractOCR` (`5.4.0.20240606`) is being installed locally for Windows, and `tesseract-ocr` (+ `eng`, `hin`, `mar` language packs) will be included in `backend/Dockerfile` for Docker/AWS parity. The extraction pipeline combines PyMuPDF + Tesseract OCR + `gemini-3.1-flash-lite` multimodal validation.

---

## System Architecture

```mermaid
flowchart LR
    U["Citizen & Officer Browsers"] --> FE["React 19 + Astryx UI + Custom Kinodoc Theme"]
    FE -->|REST JSON + Multipart /api/v1| API["FastAPI Backend"]

    subgraph Core ["Deterministic Backend Core"]
        API --> AUTH["JWT Auth & RBAC"]
        API --> VAULT["Vault: PyMuPDF + Tesseract + SHA-256"]
        API --> RULES["Deterministic Eligibility Engine"]
        API --> STATE["Application State Machine + AuditLog"]
    end

    subgraph Agents ["Google Antigravity SDK (3-Account Key Pool)"]
        POOL["GeminiKeyPool (KEY_1 / KEY_2 / KEY_3)"]
        VAULT --> DOC_AG["Doc Standardization (gemini-3.1-flash-lite)"]
        API --> GUIDE_AG["Citizen Assistant (gemini-3.5-flash-lite)"]
        STATE --> COPILOT_AG["Officer Co-Pilot Workflow (gemini-3.5-flash-lite)"]
        POOL --> DOC_AG
        POOL --> GUIDE_AG
        POOL --> COPILOT_AG
    end

    Core --> PG[("PostgreSQL (Docker / AWS RDS)")]
    VAULT --> STORE["Private Storage (Local Disk / AWS S3)"]
    GUIDE_AG --> OLO["Olostep Public Info API"]
    STATE --> N8N["n8n Webhooks (Docker Compose)"]
    API -.-> KEP["Keploy Capture & Replay"]
```

---

## Phased Module-by-Module Implementation & Integration Plan

Each module is built, unit-tested, and integrated sequentially before moving to the next phase.

### Phase 1 — Infrastructure, Database & Auth Core (`Module 1`)
**Goal**: Stand up PostgreSQL, Docker Compose, Alembic migrations, environment config, and JWT/RBAC auth.

- **Files Created**:
  - `docker-compose.yml` (`postgres:16-alpine`, `n8n`, optional `backend` profile with Tesseract)
  - `.env.example` (`DATABASE_URL`, `STORAGE_BACKEND`, `GEMINI_KEY_1..3`, `OLOSTEP`, `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`, `JWT_SECRET_KEY`)
  - `backend/pyproject.toml` (FastAPI, SQLAlchemy async, asyncpg, Alembic, PyMuPDF, pytesseract, Pillow, boto3, `google-antigravity>=0.1.24`, pytest)
  - `backend/app/core/config.py` & `backend/app/core/security.py` (Argon2 hashing, JWT tokens, `get_current_user`, `require_citizen`, `require_officer`, PII log redaction)
  - `backend/alembic.ini`, `backend/alembic/env.py`, and initial migration covering all `SRS §8.1` models (`User`, `Officer`, `Citizen`, `CitizenProfile`, `ConsentRecord`, `Document`, `DocumentExtraction`, `Service`, `ServiceRule`, `Application`, `ApplicationDocument`, `ApplicationStatusHistory`, `EligibilityResult`, `AuditLog`, `Notification`, `WorkflowEventLog`)
  - `backend/app/api/v1/auth.py` (`register`, `login`, `logout`, `me`) & `backend/app/db/seed.py` (2 synthetic citizens, 1 officer, 3 synthetic schemes)
- **Integration**: Health check (`/api/v1/health`) verifies live PostgreSQL connectivity; Alembic migration + seed script populate demo users and schemes.
- **Verification Gate**: `pytest tests/test_auth_rbac.py` verifies registration, login, JWT expiry, role isolation (`AC-001`, `AC-014`).

---

### Phase 2 — Private Document Vault, Hashing & OCR Pipeline (`Module 2`)
**Goal**: Accept PDF/JPG/PNG uploads privately, enforce SHA-256 duplicate warnings, and extract raw text via PyMuPDF + Tesseract.

- **Dependencies**: Module 1 (`User`/`Citizen` models & auth).
- **Files Created**:
  - `backend/app/services/storage.py`: `StorageBackend` protocol with `LocalPrivateStorage` (dev) and `S3PrivateStorage` (AWS free tier `boto3`, server-side encryption, private ACL).
  - `backend/app/services/ocr_pipeline.py`:
    1. Validates MIME magic bytes + size (`<= 10 MB`), generates UUID storage key (`SRS §4.4`).
    2. Computes `SHA-256` from raw bytes and checks citizen's existing vault for exact-byte duplicates (`FR-015`, `FR-016`, `BR-004`).
    3. Extracts text via PyMuPDF (`fitz`) for digital PDFs and renders pages to PNG for scanned PDFs/images; runs `pytesseract` (`eng+hin+mar` when traineddata available) to capture raw OCR text.
  - `backend/app/api/v1/documents.py`: `POST /documents/upload`, `GET /documents`, `GET /documents/{id}`, `GET /documents/{id}/file` (authorized stream only).
- **Integration**: Wires storage + SHA-256 + raw OCR persistence into PostgreSQL `Document` and `DocumentExtraction` (`status=PROCESSING -> EXTRACTED_RAW`).
- **Verification Gate**: `pytest tests/test_documents_vault.py` tests valid/corrupt/oversized files, SHA-256 exact duplicate warning (`AC-003`), unauthorized cross-citizen download denial (`AC-014`), and PyMuPDF/Tesseract output.

---

### Phase 3 — Antigravity SDK Multi-Account Key Pool & Document Standardization Agent (`Module 3`)
**Goal**: Build the multi-account Gemini key rotator and `gemini-3.1-flash-lite` structured document extraction & normalization agent.

- **Dependencies**: Module 2 (raw uploaded file path + PyMuPDF/Tesseract text).
- **Files Created**:
  - `backend/app/agents/key_pool.py`: `GeminiKeyPool` managing `[GEMINI_KEY_1, GEMINI_KEY_2, GEMINI_KEY_3]` from distinct accounts, supporting workload-affinity primary key selection, thread/async-safe cooldown tracking on `429`/quota errors, and automatic failover across accounts.
  - `backend/app/agents/config.py` & `backend/app/agents/hooks.py`: Hardened `LocalAgentConfig` builder disabling shell/file built-in tools (`policy.deny_all()`), attaching `OnToolErrorHook`, and enforcing **only** `gemini-3.1-flash-lite` or `gemini-3.5-flash-lite`.
  - `backend/app/agents/document_agent.py`: Uses `gemini-3.1-flash-lite` with multimodal `Document.from_file` / `Image.from_file` + PyMuPDF/Tesseract raw text + Pydantic `StandardizedDocumentExtraction` `response_schema`. Normalizes ISO 8601 dates and `INR` currency amounts, computes field-level confidence, flags low-confidence (`< 0.75`) or expired documents (`FR-018`..`FR-022`), and leaves `review_status="PENDING"` (`NFR-021`).
  - `backend/app/api/v1/profile.py` & extended `documents.py`: `PATCH /documents/{id}/extraction` (citizen review/confirm), `POST /profile/apply-extraction/{doc_id}`, `GET/PUT /profile`, `POST /profile/consents`.
- **Integration**: Upload pipeline automatically triggers `DocumentAgent` (with non-destructive failure handling: if all 3 keys fail/timeout, original file remains intact and `processing_status="FAILED"` allows retry per `NFR-005`/`NFR-006`).
- **Verification Gate**: `pytest tests/test_document_agent.py` validates schema normalization, low-confidence flags, key-pool `429` failover across accounts 1->2->3, and policy denial of shell/file tools.

---

### Phase 4 — Deterministic Eligibility Engine & Service Catalogue (`Module 4`)
**Goal**: Implement versioned, deterministic rule evaluation and public service catalog with Olostep source enrichment.

- **Dependencies**: Module 1 (`Service`, `ServiceRule`) & Module 3 (`CitizenProfile`, confirmed `Document`s).
- **Files Created**:
  - `backend/app/services/eligibility.py`: Pure Python deterministic evaluator (`FR-030`..`FR-034`, `BR-005`..`BR-007`) checking numeric ceilings, residency years, age bounds, and mandatory document presence/non-expiry. Returns `Eligible`, `Not Eligible`, or `Undetermined` with rule-by-rule breakdown, `rule_version`, and `source_url`.
  - `backend/app/integrations/olostep.py`: Async Olostep client (`OLOSTEP` key) retrieving official public guidance snippets and source timestamps without transmitting any citizen PII (`SRS §6.5`), with graceful fallback (`NFR-025`).
  - `backend/app/api/v1/services.py` & `backend/app/api/v1/eligibility.py`: `GET /services`, `GET /services/{slug}`, `POST /services/{slug}/refresh-sources`, `POST /eligibility/check`.
- **Integration**: `EligibilityResult` snapshots are stored with exact `rule_version` used (`SRS §8.2`).
- **Verification Gate**: `pytest tests/test_eligibility.py` covers boundary values (`800000` vs `800001`), missing fields yielding `Undetermined` (`BR-005`), and Olostep fallback behavior.

---

### Phase 5 — Application Lifecycle, n8n Webhooks & Officer Review Backend (`Module 5`)
**Goal**: Wire prefilled applications, consent enforcement, status state machine, n8n event automation, Officer Co-Pilot (`gemini-3.5-flash-lite`), and Officer decisions/audit logs.

- **Dependencies**: Modules 1–4.
- **Files Created**:
  - `backend/app/services/applications.py`: Enforces state transitions (`Draft -> Submitted -> Processing -> Ready for Review / Action Required -> Under Review -> Approved / Rejected`), consent requirement (`FR-012`), pre-submission completeness check (`FR-038`), `KND-YYYY-XXXXXX` reference numbers (`FR-041`), `ApplicationStatusHistory`, and `Notification` records.
  - `backend/app/integrations/n8n.py` & `n8n/workflows/kinodoc_notifications.json`: Dispatches signed (`HMAC-SHA256`) webhook payloads with `X-Kinodoc-Idempotency-Key` and logs delivery/failures in `WorkflowEventLog` without mutating authoritative application status (`FR-065`, `FR-066`).
  - `backend/app/agents/officer_copilot.py`: Uses `gemini-3.5-flash-lite` (primary `GEMINI_KEY_3`) via `@beta.workflows.define` + `workflows.parallel` to run profile-vs-document consistency checks and expiry/missing-evidence summarization into `OfficerAIFindings` (`FR-056`).
  - `backend/app/api/v1/applications.py`, `officer.py`, `notifications.py`.
- **Integration**: Submitting an application runs deterministic completeness -> `Ready for Review` -> triggers Officer Co-Pilot & n8n `application.submitted` event; officer correction requests emit `application.correction_requested` and return application to citizen (`Action Required`).
- **Verification Gate**: `pytest tests/test_applications_officer.py` verifies illegal transitions blocked, rejection without remarks rejected (`FR-059`), audit logs recorded (`AC-013`), and n8n failure isolation (`AC-010`).

---

### Phase 6 — Citizen Guide Assistant (`Module 6`)
**Goal**: Provide a persistent, multilingual (`en`/`hi`/`mr`) citizen guide agent grounded in configured services, citizen context, and Olostep sources.

- **Dependencies**: Modules 3 & 4.
- **Files Created**:
  - `backend/app/agents/assistant_agent.py`: Uses `gemini-3.5-flash-lite` (primary `GEMINI_KEY_2`, failover to `KEY_3`/`KEY_1`), `save_dir` + `conversation_id` persistence (`persistence.md`), `policy.deny_all()` + explicit custom tools (`get_configured_services`, `get_citizen_application_context` scoped to `citizen_id`, `search_official_guidance` via Olostep). Enforces `FR-051` disclaimer (preliminary guidance only).
  - `backend/app/api/v1/assistant.py`: `POST /assistant/chat` & `GET /assistant/sessions`.
- **Integration**: Citizen UI assistant drawer streams or renders responses with source citation chips and language selector (`en`/`hi`/`mr`).
- **Verification Gate**: `pytest tests/test_assistant_agent.py` checks tenant isolation (tool only reads authenticated `citizen_id`), source citations (`AC-015`), and refusal to issue official approval claims (`FR-051`).

---

### Phase 7 — Frontend Foundation, Astryx Setup & Custom Kinodoc Theme (`Module 7`)
**Goal**: Initialize React 19 + Vite + TypeScript + Astryx UI library and encode the visual system from [dessign.md](file:///c:/Users/Admin/Downloads/homingo_B2/docs/dessign.md).

- **Astryx Workflow**:
  1. Run `npm create vite@latest frontend -- --template react-ts` (React 19).
  2. Install `@astryxdesign/core @astryxdesign/theme-neutral @stylexjs/stylex lucide-react react-router-dom` and dev `@astryxdesign/cli`.
  3. Initialize Astryx (`npx @astryxdesign/cli init`) and author `frontend/src/theme/kinodocTheme.ts` using Astryx `defineTheme` extending `neutral` + build via `astryx theme build`:
     - Brand primary `#0052ff`, active `#003ecc`, canvas `#ffffff`, soft surface `#f7f7f7`, strong `#eef0f3`, dark hero surface `#0a0b0d`, dark elevated card `#16181c`, hairline `#dee1e6`, semantic up `#05b169` & down `#cf202f`.
     - Inter (`400` display headings with negative tracking, `400`/`600` body) and tabular numerals (`tabular-nums`).
     - Pill button radius (`100px`), card radius (`24px`), input radius (`12px`).
  4. Build typed API client (`frontend/src/api/client.ts`), Auth context, and shared state components (`AccessDenied`, `NotFound`, `ErrorRetryCard`, `LoadingSkeleton`, `EmptyState`, `ConfirmDialog`).
- **Verification Gate**: `npm run build` succeeds with zero TypeScript/StyleX errors; Astryx theme renders both `<Theme mode="light">` and nested `<Theme mode="dark">` bands cleanly.

---

### Phase 8 — Public Landing, Citizen Portal & Officer Portal UI (`Module 8`)
**Goal**: Scaffold and customize every P0 screen (`SRS §7`) using Astryx templates (`astryx template`) and strict Astryx component primitives.

- **Sub-step 8A — Public Landing & Auth (`C-01`, `C-02`, `O-01`)**:
  - Scaffold `centered-hero` + `login-split` via `astryx template`:
    - `LandingPage.tsx`: Dark editorial hero (`<Theme mode="dark">` `#0a0b0d`) with floating layered UI mockup cards (`#16181c`), light `#f7f7f7` 3-up feature cards, live synthetic scheme preview rows, dark CTA band, and synthetic-demo footer (`BR-012`).
    - `LoginPage.tsx` & `RegisterPage.tsx`: Role-aware login with one-click synthetic demo credentials and consent capture.
- **Sub-step 8B — Citizen Portal (`C-03`..`C-17`)**:
  - Scaffold `shell-side-nav` (desktop persistent sidebar + `<768px` compact bottom nav):
    - `CitizenDashboard.tsx` (`C-04`, from `dashboard`)
    - `OnboardingProfilePage.tsx` (`C-03`/`C-19`, from `settings-sidebar`)
    - `DocumentVaultPage.tsx` (`C-05`..`C-08`, from `library` + `detail-page` side-by-side preview/extracted fields & duplicate SHA-256 alert)
    - `ServicesExplorerPage.tsx` (`C-09`..`C-11`, from `library` + interactive Eligibility Checker showing `Eligible`/`Not Eligible`/`Undetermined` & rule trace)
    - `ApplicationBuilderPage.tsx` (`C-12`, `C-13`, from `form-wizard` with profile prefill, explicit reuse consent, document attachments, reference number receipt)
    - `ApplicationsListPage.tsx` (`C-14`, from `table-page`) & `ApplicationDetailPage.tsx` (`C-15`, `C-16`, from `detail-page` with status timeline & correction response)
    - `KinodocAssistantDrawer.tsx` (`C-17`, from `ai-chat` with `en`/`hi`/`mr` selector & citation chips)
- **Sub-step 8C — Officer Portal (`O-02`..`O-06`, `O-10`)**:
  - Scaffold `dashboard` + `incident-console` / `work-item-detail` via `astryx template`:
    - `OfficerDashboardPage.tsx` (`O-02`) & `ApplicationQueuePage.tsx` (`O-03`)
    - `OfficerReviewWorkspace.tsx` (`O-04`, `O-05`, `O-06`): 3-column desktop split workspace (Original file preview | Standardized vs Citizen-entered fields with provenance badges | Deterministic Rules + Preliminary AI Findings + Decision Center with `AlertDialog` confirmation).
    - `OfficerAuditLogsPage.tsx` (`O-10`, from `table-page`).
- **Verification Gate**: `npm run build` passes; visual & functional inspection of all Citizen + Officer routes at `1440×900` desktop and `390×844` mobile.

---

### Phase 9 — Keploy API Suite, E2E Integration & AWS Free-Tier Packaging (`Module 9`)
**Goal**: Lock down end-to-end API contract tests, Keploy capture/replay, and AWS Free-Tier deployment artifacts.

- **Files Created**:
  - `keploy/` (`keploy.yml`, `README.md`, captured test cases for Citizen -> Document -> Eligibility -> Application -> Officer decision flows).
  - `backend/Dockerfile` (Python 3.13-slim + `tesseract-ocr` + `tesseract-ocr-hin` + `tesseract-ocr-mar` + PyMuPDF runtime).
  - `frontend/Dockerfile` & `infra/aws/DEPLOYMENT.md` (Amazon RDS PostgreSQL `db.t3.micro`/`db.t4g.micro`, Amazon S3 private document bucket, EC2 `t2.micro`/`t3.micro` Docker Compose + HTTPS Caddy/Nginx, S3 + CloudFront frontend).
- **Integration**: Full stack smoke test running `docker compose up -d` + FastAPI + Vite + n8n + Keploy replay.
- **Verification Gate**: Full `pytest` suite green, `keploy test` suite green, `npm run build` green, and complete manual E2E walkthrough verified.

---

## Verification Plan

### Automated Tests
1. **Per-Module Pytest Suites** (`cd backend; pytest -v`):
   - `test_auth_rbac.py`, `test_documents_vault.py`, `test_document_agent.py` (schema + 3-account key failover + tool policy denial), `test_eligibility.py`, `test_applications_officer.py`, `test_assistant_agent.py`.
2. **Keploy API Capture & Replay**:
   - Record E2E Citizen & Officer API workflows against `http://localhost:8000/api/v1` and replay via `keploy test`.
3. **Frontend Build & Astryx Audit**:
   - `cd frontend; npm run build` (TypeScript + StyleX + Vite bundle) and `npx @astryxdesign/cli` checks for Astryx primitive/token compliance.

### Manual End-to-End Verification
1. Start local stack (`docker compose up -d` for PostgreSQL + n8n, FastAPI backend, Vite frontend).
2. Verify Landing Page visual alignment with [dessign.md](file:///c:/Users/Admin/Downloads/homingo_B2/docs/dessign.md) via Astryx `<Theme mode="dark">` / `<Theme mode="light">` sections and synthetic demo disclaimer.
3. Citizen flow (`asha.demo@kinodoc.local`): upload sample PDF/image twice to confirm SHA-256 duplicate warning + PyMuPDF/Tesseract/`gemini-3.1-flash-lite` extraction -> confirm fields -> run Eligibility Checker -> submit prefilled application with consent -> verify `KND-...` reference and n8n webhook log.
4. Officer flow (`officer.demo@kinodoc.local`): inspect application in split workspace -> verify distinct labels for Citizen-Entered, AI-Extracted, Deterministic Rules, and AI Co-Pilot Findings -> issue Correction Request -> respond as Citizen -> approve with remarks -> verify `AuditLog`.
5. Assistant flow (`C-17`): query scheme rules in English and Hindi/Marathi via `gemini-3.5-flash-lite` and confirm source citations + non-official disclaimer.
