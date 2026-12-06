# Kinodoc — System & Product Requirements

**Version:** 2.0 (Implemented Full-Stack Release)  
**Product:** Kinodoc — AI-assisted Civic Digital Locker, Eligibility Checker & Assisted Verification Platform  
**Status:** Implemented prototype using synthetic citizen and demonstration scheme data (`SRS §2.4`, `BR-012`)

---

## 1. Stakeholder Roles & Portals

| Role (`User.role`) | Portal Route | Capabilities & Access Scope |
|---|---|---|
| `citizen` | `/citizen/*` | Manage 4-step onboarding & digital profile, upload & review SHA-256 Locker documents, check eligibility across 8 configured schemes, submit 1-tap prefilled applications with explicit consent, respond to correction requests, revoke consents, and consult the multilingual (`en`/`hi`/`mr`) AI Assistant. |
| `operator` (Seva Kendra VLE) | `/kendra` | Counter Desk assisted workflows: look up existing citizens or onboard walk-in citizens with physical-presence counter consent, upload & confirm documents on the citizen's behalf, browse scheme readiness via category/readiness Bento filters, submit assisted applications, and print public tracking receipts. |
| `officer` | `/officer/*` | Review queue filtering, claim assigned cases, green-lane batch approval (`POST /officer/applications/approve-green-lane`), 3-pane evidence review workspace (`Original Evidence` \| `Citizen vs. OCR Provenance` \| `Deterministic Rules + AI Co-Pilot + Decision Center`), request corrections, issue final `Approved`/`Rejected` decisions with audit trail, retry failed webhooks, and inspect immutable Audit Logs. |
| Public / Unauthenticated | `/`, `/verify/:referenceNumber` | View product overview landing page and verify issued credential seals (`KND-YYYY-XXXXXX`) with masked holder initials and zero citizen PII exposure. |

---

## 2. Core Functional Requirements (Implemented)

### 2.1 Identity, Onboarding & Citizen Locker Profile (`FR-001`..`FR-012`)
- **Authentication & RBAC**: Argon2id salted password hashing (`argon2-cffi`), signed HS256 JWT bearer tokens (`pyjwt`), strict server-side FastAPI dependencies (`require_citizen`, `require_officer`, `require_operator`).
- **4-Step Profile Onboarding**: Guided wizard on `/citizen/profile` tracking Terms & Conditions acceptance (`ConsentRecord` scope `account_terms`), profile photo/preset avatar selection persisted via `CitizenProfile.extra_attributes_json`, personal/address facts, and document verification status.
- **Consent Ledger**: Every profile reuse for application submission requires explicit consent (`scope="profile_reuse"`) linked to `ConsentRecord` and revocable by the citizen (`POST /profile/consents/{consent_id}/revoke`).
- **Verify Once, Reuse Everywhere**: Officer approval stamps verified profile attributes into `CitizenProfile.verified_facts_json` and sets `Document.verified_by_application_id`, enabling verified reuse badges in 1-Tap Checkout and Officer Review.

### 2.2 Private Document Vault & Standardization (`FR-013`..`FR-026`)
- **Private Storage & Integrity**: Accepts PDF, JPEG, and PNG uploads (`<= 10 MB`), computes byte-level `SHA-256` hashes, detects exact-byte duplicates (`duplicate_warning`), and stores raw bytes via `StorageBackend` (`LocalPrivateStorage` locally, `S3PrivateStorage` with AES256 SSE on AWS).
- **Hybrid Extraction Pipeline**: PyMuPDF (`fitz`) text extraction + Tesseract OCR (`eng`, `hin`, `mar`) + multimodal Google Antigravity `DocumentAgent` (`gemini-3.1-flash-lite`) returning Pydantic-validated ISO 8601 dates, INR amounts, document classification, expiry alerts, and review status (`PENDING` -> `CONFIRMED` / `CORRECTED`).
- **Non-Destructive Failure & Retry**: AI or OCR failures never delete uploaded originals; `POST /documents/{document_id}/reprocess` safely re-runs extraction.

### 2.3 Deterministic Eligibility & 8 Seeded Schemes (`FR-027`..`FR-034`)
- **Pure Python Rule Engine** (`backend/app/services/eligibility.py`): Evaluates versioned predicates (`lte`, `gte`, `eq`, `in`, `age_gte`, `age_lte`, `issued_within_days`, `not_expired`) alongside mandatory document presence and non-expiry checks.
- **Three Conclusive/Partial Outcomes**: `Eligible`, `Not Eligible`, or `Undetermined` (when missing fields prevent evaluation), always citing `rule_version` and traceable `source_url` refreshed/cached via Olostep (`OlostepCache`).
- **Configured Demonstration Catalogue**:
  1. `income-certificate` — Income Certificate
  2. `domicile-certificate` — Domicile Certificate
  3. `senior-citizen-card` — Senior Citizen Assistance Card
  4. `ews-eligibility-certificate` — EWS Eligibility Certificate
  5. `trade-licence-renewal` — Municipal Trade Licence Renewal
  6. `residential-building-permit` — Residential Building Renovation Permit
  7. `welfare-pension-assistance` — Widow & Destitute Pension Benefit
  8. `public-record-age-correction` — Public Record DOB & Age Verification Update

### 2.4 Application Lifecycle, Officer Workbench & Credential Issuance (`FR-035`..`FR-066`)
- **1-Tap Prefilled Checkout & Document Swap**: Auto-populates verified fields and best matching Locker proofs while permitting document preview or manual override before submission (`KND-YYYY-XXXXXX`).
- **Formalized Finite-State Transitions**: Enforced by `backend/app/core/state_machine.py` (`APPLICATION_SM`: `Draft -> Submitted -> Processing -> Ready for Review / Action Required -> Under Review -> Approved / Rejected`). AI never auto-approves or auto-rejects.
- **Officer Review & Issuance**: `OfficerReviewCopilot` (`gemini-3.5-flash-lite`) generates preliminary discrepancy findings; final approval stamps `verified_facts_json`, issues an attested Locker credential (`certificate_issuer.py`), creates an `AuditLog`, notifies the citizen, and enables zero-PII verification at `/verify/:referenceNumber`.
- **Signed Automation Webhooks**: Dispatches HMAC-SHA256-signed webhook events with `X-Kinodoc-Idempotency-Key` to `n8n` and logs delivery status in `WorkflowEventLog` without blocking authoritative backend transactions.

### 2.5 Frontend Experience & Accessibility (`NFR-015`..`NFR-018`)
- **Astryx + Custom Kinodoc Theme**: White `#FFFFFF` / Slate `#F5F7FA` surfaces, institutional Cobalt Blue `#0052FF` CTAs, Midnight Navy `#0B162C` spotlight banners, Inter typography, `tabular-nums`, normalized `.astryx-badge` status pills, and custom Kinodoc `K` brand mark.
- **Boneyard Skeleton System (`boneyard-js`)**: Pre-extracted DOM skeletons across 12 portal and public routes at `390px`, `768px`, and `1280px` viewports (`frontend/src/bones/`).
- **Light Mode Authentication**: `SignIn1` (`modern-stunning-sign-in.tsx`) and `RegisterPage` styled cleanly in Light Mode with one-click demo role presets.

---

## 3. Non-Functional, Security & Governance Requirements

1. **Zero Secret Exposure (`NFR-010`)**: All API keys (`GEMINI_KEY_1..3`, `OLOSTEP`, `JWT_SECRET_KEY`, database credentials) reside exclusively in gitignored `.env` files or host secret managers; `.env.example` contains blank/placeholder values only.
2. **PII Redaction (`NFR-014`)**: `PiiRedactingFilter` in `backend/app/core/config.py` masks email addresses, `Bearer` tokens, and `AIza*` strings in Python logs.
3. **Agent Sandboxing**: Antigravity agents run with filesystem/shell tools disabled (`policy.deny_all()`), exposing only scoped domain read tools.
4. **Citizen Ownership Isolation (`BR-001`, `AC-014`)**: Every citizen API filters strictly by authenticated `citizen_id`; cross-tenant document or application access returns HTTP `403`/`404`.
5. **Responsive Desktop & Mobile Views (`NFR-017`)**: Verified zero horizontal overflow (`scrollWidth <= innerWidth`) across desktop (`1280px`/`1600px`) and mobile (`390px`) viewports.

---

## 4. Runtime & Package Dependencies

### 4.1 System Prerequisites
- **Python**: `>= 3.11` (developed/verified on Python 3.13)
- **Node.js & npm**: Node `>= 20`
- **Database**: PostgreSQL 16 (Docker Compose `postgres:16-alpine` or Amazon RDS)
- **OCR Engine**: Tesseract OCR (`eng`, `hin`, `mar` language data; bundled in `backend/Dockerfile` for container parity)
- **Optional Automation / Testing**: Docker Compose `n8n` + `mailpit` profile, Keploy (`keploy/keploy.yml`)

### 4.2 Backend Python Packages (`backend/pyproject.toml`)
- Web & DB: `fastapi>=0.115.0`, `uvicorn[standard]>=0.32.0`, `sqlalchemy[asyncio]>=2.0.36`, `asyncpg>=0.30.0`, `alembic>=1.14.0`, `pydantic>=2.9.0`, `pydantic-settings>=2.6.0`, `email-validator>=2.2.0`
- Auth & Uploads: `argon2-cffi>=23.1.0`, `pyjwt>=2.9.0`, `python-multipart>=0.0.12`, `httpx>=0.27.2`
- Document/OCR/Cloud/AI: `pymupdf>=1.24.10`, `pillow>=11.0.0`, `pytesseract>=0.3.13`, `boto3>=1.35.0`, `google-antigravity>=0.1.24`
- Dev/Test: `pytest>=8.3.0`, `pytest-asyncio>=0.24.0`, `ruff>=0.7.0`

### 4.3 Frontend Node Packages (`frontend/package.json`)
- Core UI & Routing: `react@^19.3.1`, `react-dom@^19.3.1`, `react-router-dom@^7.18.7`, `@astryxdesign/core@^0.7.17`, `@astryxdesign/theme-neutral@^0.7.17`, `@stylexjs/stylex@^0.19.2`, `@phosphor-icons/react@^2.1.10`, `boneyard-js@^1.10.0`
- Tooling: `vite@^8.4.0`, `typescript@~7.0.2`, `oxlint@^1.94.0`, `@astryxdesign/cli@^0.7.17`

---

## 5. Automated Verification Coverage

| Suite | Scope Verified |
|---|---|
| `tests/test_phase1_auth_rbac.py` | Registration, login, JWT verification, role-based access enforcement |
| `tests/test_phase2_documents_vault.py` | Private upload validation, SHA-256 duplicate warnings, cross-citizen isolation |
| `tests/test_phase3_agent_profile.py` | `DocumentAgent` structured schema, `GeminiKeyPool` failover, profile apply & consent |
| `tests/test_phase4_eligibility_services.py` | Deterministic predicates, boundary thresholds, `Undetermined` handling |
| `tests/test_phase5_applications_officer.py` | Submission lifecycle, officer claims/decisions, mandatory rejection remarks, audit logs |
| `tests/test_phase6_assistant.py` | Multilingual citizen assistant grounding, tenant isolation, non-official disclaimer |
| `tests/test_phase10_verify_once_and_readiness.py` | Verified fact reuse, readiness aggregation, prefilled field mapping |
| `tests/test_phase12_integrations.py` | Olostep caching/fallback, signed n8n webhook delivery & failure isolation |
| `tests/test_phase13_assistant_actions_and_edges.py` | Assistant action chips, session persistence (`AssistantSession`) |
| `tests/test_phase14_15_issuance_and_guards.py` | Certificate issuance (`certificate_issuer.py`), public zero-PII seal verification, green-lane guards |
| `tests/test_phase16_kendra_operator.py` | Seva Kendra counter lookup, walk-in onboarding, assisted upload/submission, tracking receipts |
| `tests/test_state_machines_heartbeat.py` | All 6 `StateMachine` transition guards and async heartbeat health tracking |
| Frontend Build & Lint | `npx tsc -b` (0 errors), `npm run lint` (`oxlint` 0 warnings/errors), `vite build` |
