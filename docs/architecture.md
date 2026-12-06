# Kinodoc — System Architecture

**Version:** 2.0 (Implemented Architecture)  
**Stack:** React 19 + Vite + TypeScript + Astryx UI + `boneyard-js` | FastAPI + SQLAlchemy Async + Alembic + PostgreSQL 16 | Google Antigravity SDK (`gemini-3.1-flash-lite` / `gemini-3.5-flash-lite`)

---

## 1. High-Level System Topology

```mermaid
flowchart LR
    subgraph Clients ["Web Portals (React 19 + Astryx + Boneyard)"]
        PUB["Public Landing & Zero-PII Verify (/ /verify/:ref)"]
        CIT["Citizen Portal (/citizen/*)"]
        KEN["Seva Kendra Counter Desk (/kendra)"]
        OFF["Officer Review Portal (/officer/*)"]
    end

    Clients -->|REST JSON & Multipart /api/v1| API["FastAPI App (backend/app/main.py)"]

    subgraph Core ["Deterministic Application Core"]
        AUTH["JWT Auth & RBAC (security.py / deps.py)"]
        VAULT["Vault + PyMuPDF + Tesseract + SHA-256"]
        RULES["Deterministic Eligibility Engine (eligibility.py)"]
        SM["6 Finite-State Machines (state_machine.py)"]
        ISSUER["Verified Issuance & Facts Reuse (certificate_issuer.py / approval.py)"]
    end

    API --> Core

    subgraph AI ["Google Antigravity SDK (Sandboxed Agents)"]
        POOL["GeminiKeyPool (GEMINI_KEY_1..3 Cooldown Failover)"]
        DOC_AG["DocumentAgent (gemini-3.1-flash-lite)"]
        GUIDE_AG["CitizenGuideAssistant (gemini-3.5-flash-lite)"]
        COP_AG["OfficerReviewCopilot (gemini-3.5-flash-lite)"]
        POOL --> DOC_AG & GUIDE_AG & COP_AG
    end

    VAULT --> DOC_AG
    API --> GUIDE_AG
    ISSUER --> COP_AG

    Core --> PG[("PostgreSQL 16 (5 Alembic Migrations)")]
    VAULT --> STORE["Private Storage (Local Disk / AWS S3 SSE)"]
    GUIDE_AG --> OLO["Olostep Public Retrieval + OlostepCache"]
    SM --> N8N["n8n Webhooks (HMAC-SHA256 + Idempotency Key)"]
```

---

## 2. Repository Module Layout

```text
kinodoc/
├── backend/
│   ├── alembic/versions/          # 5 migrations (initial schema through phase 15/16 issuance & Kendra)
│   ├── app/
│   │   ├── agents/                # Antigravity SDK config, hooks, GeminiKeyPool, Document/Assistant/Copilot agents
│   │   ├── api/v1/                # 12 domain routers mounted under /api/v1
│   │   ├── core/                  # Settings + PiiRedactingFilter, Argon2/JWT security, StateMachines, Heartbeat
│   │   ├── db/                    # AsyncSession factory + idempotent synthetic demo seeder (8 schemes, 4 users)
│   │   ├── integrations/          # Olostep web retrieval client & HMAC-signed n8n webhook dispatcher
│   │   ├── models/                # 19 SQLAlchemy ORM models (PostgreSQL JSONB + UUID PKs)
│   │   ├── schemas/               # Strict Pydantic v2 request/response contracts
│   │   └── services/              # Storage abstraction, PyMuPDF/Tesseract OCR, rule engine, workflows, issuance
│   ├── tests/                     # 13 pytest async suites covering Phases 1–16 + state machines
│   ├── Dockerfile
│   └── pyproject.toml
├── frontend/
│   ├── boneyard.config.json       # Breakpoint config ([390, 768, 1280]) for DOM skeleton extraction
│   ├── public/                    # Favicon & Kinodoc brand logo (kinodoc-logo.png, favicon.png)
│   ├── src/
│   │   ├── api/                   # Typed fetch wrapper (ApiError, Bearer injection)
│   │   ├── bones/                 # 12 pre-generated *.bones.json + registry.ts for boneyard-js
│   │   ├── components/            # PortalShell, DocumentPreviewDrawer, KinodocAssistantDrawer, SystemStates, ui/
│   │   ├── context/               # AuthContext + authState hook
│   │   ├── pages/                 # public/, citizen/, kendra/, officer/ route views
│   │   ├── styles/ & themes/      # Custom Kinodoc Astryx theme tokens + layout utilities
│   │   └── utils/                 # Citizen-friendly label & rule formatters
│   ├── Dockerfile & nginx.conf
│   └── package.json
├── infra/
│   ├── aws/DEPLOYMENT.md          # RDS + private S3 + EC2/App Runner + S3/CloudFront deployment guide
│   └── postgres/init-db.sql
├── keploy/                        # Keploy configuration & flow recording helpers
├── n8n/workflows/                 # kinodoc_notifications.json workflow export
├── docs/                          # SRS.md, requirements.md, architecture.md, implementation_plan.md, dessign.md
├── docker-compose.yml             # postgres, mailpit, n8n, optional app profile (backend, frontend)
├── .env.example                   # Clean configuration template (zero secrets)
└── start.bat / start.ps1          # One-command Windows PostgreSQL + migration + seed + dev server launcher
```

---

## 3. Data Architecture & PostgreSQL Schema

Managed via SQLAlchemy 2.0 async ORM (`backend/app/models/`) and Alembic (`backend/alembic/versions/`):

| Domain | ORM Models (Tables) | Key Responsibilities |
|---|---|---|
| **Users & Roles** | `User` (`users`), `Officer` (`officers`), `KendraOperator` (`kendra_operators`) | Stores Argon2id password hashes, `role` (`citizen` \| `officer` \| `operator`), officer `badge_code`/department, and CSC Seva Kendra `csc_code`/district metadata. |
| **Citizen Locker & Consents** | `Citizen` (`citizens`), `CitizenProfile` (`citizen_profiles`), `ConsentRecord` (`consent_records`) | Stores reusable demographic/income/residency facts, `extra_attributes_json` (avatar/onboarding state), `verified_facts_json` (officer-attested attributes), and immutable consent/revocation logs (`account_terms`, `profile_reuse`). |
| **Private Vault & OCR** | `Document` (`documents`), `DocumentExtraction` (`document_extractions`) | Tracks UUID storage key, original filename, MIME, SHA-256 digest, `verified_by_application_id`, raw OCR text, Pydantic-normalized JSON, anomalies, confidence, and citizen `review_status`. |
| **Scheme Rules & Evaluations** | `Service` (`services`), `ServiceRule` (`service_rules`), `EligibilityResult` (`eligibility_results`) | Stores catalogue metadata (`category`, `department`, `source_url`), versioned JSON rule predicates (`rule_version`), and audit snapshots of past rule evaluations. |
| **Applications & Issuance** | `Application` (`applications`), `ApplicationDocument` (`application_documents`), `ApplicationStatusHistory` (`application_status_history`) | Links `KND-YYYY-XXXXXX` cases to attached requirement keys, consent records, AI findings, `assigned_officer_id`, `submitted_by_user_id` (self vs. Kendra VLE), `issued_document_id`, and transition timeline. |
| **Governance & Integrations** | `AuditLog` (`audit_logs`), `Notification` (`notifications`), `WorkflowEventLog` (`workflow_event_logs`), `AssistantSession` (`assistant_sessions`), `OlostepCache` (`olostep_cache`) | Persists immutable officer/operator actions, citizen notifications, idempotent n8n webhook logs, multi-turn AI chat history, and cached external official guidance. |

---

## 4. State Machines & Process Safety

`backend/app/core/state_machine.py` enforces **6 explicit finite-state machines**, rejecting invalid transitions with HTTP `409 Conflict`:

1. **`APPLICATION_SM`**: `Draft -> Submitted -> Processing -> Ready for Review / Action Required -> Under Review -> Approved / Rejected` (`Approved` and `Rejected` are terminal).
2. **`DOCUMENT_PROCESSING_SM`**: `UPLOADED -> PROCESSING -> OCR_COMPLETED / COMPLETED / AI_FAILED / FAILED` (with safe retry transitions back to `PROCESSING`).
3. **`EXTRACTION_REVIEW_SM`**: `PENDING <-> CONFIRMED / CORRECTED`.
4. **`WORKFLOW_EVENT_SM`**: `PENDING -> DELIVERED / FAILED` (`DELIVERED` terminal).
5. **`CONSENT_SM`**: `ACTIVE -> REVOKED` (`REVOKED` terminal).
6. **`KEY_SLOT_SM`**: `HEALTHY <-> COOLING_DOWN` for multi-account Gemini API circuit breaking.

---

## 5. AI Agent & Deterministic Separation

| Component | Model / Engine | Isolation & Governance Controls |
|---|---|---|
| `EligibilityEngine` (`services/eligibility.py`) | Pure Python deterministic rules | Evaluates `lte`, `gte`, `eq`, `in`, `age_gte`, `age_lte`, `issued_within_days`, `not_expired` + vault document matching; never delegates verdict logic to an LLM. |
| `DocumentAgent` (`agents/document_agent.py`) | `gemini-3.1-flash-lite` (primary `GEMINI_KEY_1`) | Multimodal file + PyMuPDF/Tesseract OCR text -> strict `StandardizedDocumentExtraction` Pydantic schema; always leaves `review_status="PENDING"` (`NFR-021`). |
| `CitizenGuideAssistant` (`agents/assistant_agent.py`) | `gemini-3.5-flash-lite` (primary `GEMINI_KEY_2`) | `CapabilitiesConfig` disables built-in shell/filesystem tools + `policy.deny_all()`. Exposes only read-only domain tools scoped to the caller's `citizen_id` plus `Olostep` official search; emits `en`/`hi`/`mr` responses + action chips + non-official disclaimer (`FR-051`). |
| `OfficerReviewCopilot` (`agents/officer_copilot.py`) | `gemini-3.5-flash-lite` (primary `GEMINI_KEY_3`) | Summarizes evidence discrepancies, risk level, and fast-track eligibility hints (`OfficerAIFindings`) without making binding approval decisions. |
| `GeminiKeyPool` (`agents/key_pool.py`) | Multi-account failover router | Rotates primary keys per workload and automatically cools down slots on `429`/quota errors while failing over cleanly; fast-breaks on model-wide `503` outages. |

---

## 6. API Surface (`/api/v1`)

- **System & Auth**: `GET /health`, `GET /health/heartbeat`, `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- **Citizen Profile & Consents**: `GET|PUT /profile`, `POST /profile/apply-extraction/{document_id}`, `POST /profile/consents`, `POST /profile/consents/{consent_id}/revoke`
- **Locker & Documents**: `POST /documents/upload`, `GET /documents`, `GET /documents/{document_id}`, `GET /documents/{document_id}/file`, `PATCH /documents/{document_id}/extraction`, `POST /documents/{document_id}/reprocess`
- **Services & Eligibility**: `GET /services`, `GET /services/readiness`, `GET /services/{slug}`, `GET /services/{slug}/readiness`, `POST /services/{slug}/refresh-sources`, `POST /eligibility/check`, `GET /eligibility/history`
- **Applications & Assistant**: `GET|POST /applications`, `GET|PATCH /applications/{application_id}`, `POST /applications/{application_id}/submit`, `POST /applications/{application_id}/respond-correction`, `POST /assistant/chat`, `GET /assistant/sessions`, `GET /notifications`, `POST /notifications/{notification_id}/read`
- **Seva Kendra (`operator`)**: `GET /kendra/citizens/lookup`, `POST /kendra/citizens/onboard`, `GET /kendra/citizens/{citizen_id}/summary`, `POST /kendra/citizens/{citizen_id}/documents/upload`, `POST /kendra/citizens/{citizen_id}/profile/apply-extraction/{document_id}`, `POST /kendra/citizens/{citizen_id}/applications`, `POST /kendra/applications/{application_id}/submit`, `GET /kendra/submissions`
- **Officer (`officer`)**: `GET /officer/dashboard`, `GET /officer/applications`, `POST /officer/applications/approve-green-lane`, `GET /officer/applications/{application_id}`, `POST /officer/applications/{application_id}/claim`, `POST /officer/applications/{application_id}/copilot`, `POST /officer/applications/{application_id}/decision`, `POST /officer/applications/{application_id}/request-correction`, `GET /officer/applications/{application_id}/documents/{document_id}/file`, `GET /officer/audit-logs`, `POST /officer/workflows/retry-failed`
- **Public Verification**: `GET /public/verify/{reference_number}` (zero-PII seal verification returning scheme, department, masked holder initials, timestamps, and integrity hash prefix)

---

## 7. Security & Deployment Architecture

1. **Zero Secret Leakage**: `.env` and key material are excluded via `.gitignore`. `PiiRedactingFilter` strips emails, bearer tokens, and `AIza*` keys from backend logs.
2. **Webhook Signing**: Outbound `n8n` payloads are signed with HMAC-SHA256 using `N8N_WEBHOOK_SECRET` and paired with deterministic idempotency keys.
3. **Production Deployment Target (`infra/aws/DEPLOYMENT.md`)**:
   - **Frontend**: `frontend/dist/` on Amazon S3 + Amazon CloudFront (HTTPS + SPA fallback).
   - **API & Workflows**: Dockerized FastAPI (`uvicorn`) + `n8n` behind TLS termination (Nginx/Caddy) on EC2 / App Runner.
   - **Persistence & Storage**: Amazon RDS PostgreSQL 16 + private Amazon S3 vault bucket (`Block All Public Access`, `SSE-S3 AES256`, IAM role-scoped object access).
