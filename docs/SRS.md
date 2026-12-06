# Kinodoc --- Software Requirements Specification (SRS)

**Version:** 2.0\
**Status:** Implemented full-stack baseline (Citizen, Seva Kendra, Officer & Public Verification)\
**Project:** Kinodoc --- AI-assisted civic digital locker, deterministic eligibility checker, and assisted verification platform\
**Target users:** Citizens, Seva Kendra (CSC) operators, authorized government officers, and public credential verifiers\
**Primary deployment context:** Full-stack prototype using synthetic citizen and demonstration scheme data

------------------------------------------------------------------------

## Document Control

  Item              Description
  ----------------- ----------------------------------------------
  Document title    Kinodoc Software Requirements Specification
  Version           2.0
  Prepared for      Civic Services Platform Engineering & Hackathon Showcase
  Product type      Multi-portal citizen, Seva Kendra, officer, and public verification platform
  Frontend          React 19, Vite 8, TypeScript, Astryx Design System, boneyard-js
  Backend           Python 3.11+, FastAPI, SQLAlchemy Async, Alembic, Google Antigravity SDK
  Database          PostgreSQL 16
  Integrations      Google Antigravity SDK (Gemini 3.1 / 3.5 Flash-Lite), Olostep, n8n, Keploy
  Document status   Synchronized with implemented codebase (Phases 1–18F)

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification defines the functional,
non-functional, interface, data, integration, security, and operational
requirements for Kinodoc. It reflects the implemented multi-portal
architecture and guides ongoing development, verification, deployment, and
demonstration.

### 1.2 Product Scope

Kinodoc is a web-based platform intended to simplify the preparation
and preliminary checking of government service applications. It provides
citizens with a reusable digital profile, document upload and
standardization, service discovery, eligibility guidance, application
tracking, and an AI assistant. It provides authorized officers with
tools to review applications, inspect documents and AI findings, request
corrections, and record decisions.

The platform aims to reduce repetitive data entry and make application
requirements easier to understand. AI supports extraction, explanation,
and preliminary checks; it does not replace authorized government
decision-makers.

### 1.3 Problem Statement

Government service applications can involve repeated submission of
personal information, multiple document formats, unclear requirements,
and manual completeness checks. Citizens may struggle to identify the
correct service or understand missing requirements. Officers may spend
time checking whether applications and supporting documents are
complete.

Kinodoc addresses these challenges through reusable citizen
information, standardized document data, configurable eligibility rules,
source-backed guidance, and structured officer review.

### 1.4 Objectives

-   Provide a reusable citizen profile and document vault.
-   Extract and standardize information from supported documents.
-   Help citizens discover services and understand their requirements.
-   Evaluate preliminary eligibility using configurable, deterministic
    rules.
-   Support application preparation, submission, tracking, and
    correction.
-   Give officers a consolidated application and document review
    workspace.
-   Automate selected workflow notifications and tasks.
-   Maintain traceability, privacy, and human oversight.

### 1.5 Definitions and Acronyms

  -----------------------------------------------------------------------
  Term                                Definition
  ----------------------------------- -----------------------------------
  AI                                  Artificial Intelligence

  API                                 Application Programming Interface

  OCR                                 Optical Character Recognition

  SRS                                 Software Requirements Specification

  RBAC                                Role-Based Access Control

  JWT                                 JSON Web Token

  SHA-256                             Secure Hash Algorithm producing a
                                      256-bit digest

  Citizen Profile                     Reusable personal information
                                      maintained by a citizen

  Document Standardization            Conversion of extracted document
                                      data into a consistent schema

  Eligibility Engine                  Deterministic rules-based service
                                      eligibility evaluator

  Officer                             Authorized staff member who reviews
                                      applications

  n8n                                 Workflow automation platform

  Olostep                             Web research and retrieval
                                      integration for service information

  Keploy                              API testing and test-replay
                                      integration
  -----------------------------------------------------------------------

## 2. Overall Description

### 2.1 Product Perspective

Kinodoc is a web application with three authenticated role-based portals plus public credential verification sharing a common FastAPI backend:

1.  **Citizen Portal (`/citizen/*`):** 4-step profile onboarding & Terms consent, reusable verified Digital Locker, Smart Upload & document standardization, 8-scheme discovery & deterministic eligibility checks, 1-Tap Prefilled Checkout, application timeline tracking, consent revocation, and multilingual (`en`/`hi`/`mr`) AI Assistant.
2.  **Seva Kendra Counter Desk (`/kendra`):** Assisted citizen lookup, walk-in citizen onboarding with physical-presence counter consent, Bento-filtered scheme readiness (`All` / `Ready in 1 Tap` / categories), assisted document capture/confirmation, 1-tap submission, and printable public tracking receipts.
3.  **Government Officer Portal (`/officer/*`):** Executive workload KPIs, filterable review queue, green-lane batch approval, 3-pane verification workspace (Original Evidence, Citizen vs. OCR Provenance, Deterministic Rules + AI Co-Pilot + Decision Center), correction requests, formal decisions with issued Locker credentials, and immutable Audit Logs.
4.  **Public Landing & Zero-PII Credential Verification (`/`, `/verify/:referenceNumber`):** Showcase overview plus privacy-preserving seal verification exposing scheme name, department, masked holder initials (`A*** D********`), issuance/validity timestamps, and integrity reference code with zero personal PII.

The frontend communicates with the FastAPI backend through `/api/v1` REST APIs.
The backend manages authentication, finite-state transitions, business rules, document processing,
AI orchestration, PostgreSQL persistence, and signed external integrations. n8n orchestrates
selected notification/workflow events and Olostep retrieves relevant public service information, prioritizing official sources.

### 2.2 User Classes

  -----------------------------------------------------------------------
  User class              Description             Main permissions
  ----------------------- ----------------------- -----------------------
  Citizen                 Person using the        Manage own 4-step profile,
                          platform to prepare and documents, consents,
                          track service           applications, and AI
                          applications            assistant chats

  Seva Kendra Operator    Authorized Common       Look up or onboard
  (VLE / `operator`)      Service Centre (CSC)    walk-in citizens, record
                          operator assisting      counter consent, upload
                          citizens in person      documents, submit assisted
                                                  applications, print slips

  Government Officer      Authorized reviewer     View authorized queue,
  (`officer`)             handling applications   review 3-pane evidence &
                                                  Co-Pilot findings, request
                                                  corrections, issue final
                                                  decisions, inspect audit logs

  Public Verifier         Unauthenticated verifier Inspect zero-PII credential
                          checking a reference ID verification seal at
                                                  `/verify/:referenceNumber`
  -----------------------------------------------------------------------

For the prototype, administrator schema setup and synthetic catalog configuration are managed via Alembic migrations and `app.db.seed`.

### 2.3 Operating Environment

-   Modern desktop and mobile web browsers (tested at `1600×900`, `1280×800`, `768×1024`, and `390×844` with zero horizontal overflow).
-   Frontend: React 19, Vite 8, TypeScript, Astryx Design System (`@astryxdesign/core`, `@stylexjs/stylex`), `boneyard-js` skeleton screens.
-   Backend: Python 3.11+, FastAPI, SQLAlchemy Async ORM, Alembic.
-   Database: PostgreSQL 16.
-   Document processing: PyMuPDF (`fitz`), Pillow, and Tesseract OCR (`eng`, `hin`, `mar`).
-   AI services: Google Antigravity SDK (`google-antigravity`) restricted to `gemini-3.1-flash-lite` (extraction) and `gemini-3.5-flash-lite` (assistant & officer co-pilot) with 3-account `GeminiKeyPool` failover.
-   Workflow integration: n8n (HMAC-SHA256 signed webhooks with idempotency keys) and Mailpit (local SMTP test sink).
-   Public information retrieval: Olostep with PostgreSQL caching (`OlostepCache`).
-   Testing: Pytest (13 modular async test suites) and Keploy.

### 2.4 Design and Implementation Constraints

-   The frontend must not contain private API keys or database
    credentials.
-   Citizen and officer permissions must be enforced by the backend, not
    only by hiding frontend controls.
-   Uploaded files must be stored privately and referenced from database
    records; file contents should not be stored as database blobs unless
    specifically justified.
-   AI outputs must be validated against schemas before use.
-   Eligibility outcomes must be calculated by deterministic configured
    rules, not generated solely by an LLM.
-   Government service rules and requirements must be versioned and
    traceable to their sources.
-   The MVP must use synthetic citizens and sample documents.
-   The platform must not imply that it is an official government portal
    or that it has verified a document with an issuing authority.

### 2.5 Assumptions and Dependencies

-   The hackathon team will configure a development database and
    required API credentials.
-   Public service information is available from relevant official
    websites or documents.
-   OCR quality depends on image resolution, document layout, language
    support, and scan quality.
-   External AI, retrieval, and workflow services may be unavailable or
    rate-limited.
-   Actual government integrations, digital signatures, and
    authoritative identity verification are outside the MVP unless
    separately authorized and implemented.

## 3. System Features and Functional Requirements

Priority definitions:

-   **P0 --- Must have:** required for the MVP demonstration.
-   **P1 --- Should have:** valuable if time permits.
-   **P2 --- Could have:** future or optional enhancement.

### 3.1 Authentication and User Management

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-001                  The system shall allow  P0
                          a citizen to register   
                          using supported contact 
                          details and a password. 

  FR-002                  The system shall allow  P0
                          registered users to log 
                          in and log out          
                          securely.               

  FR-003                  The system shall        P0
                          distinguish Citizen and 
                          Officer roles.          

  FR-004                  The system shall        P0
                          enforce role-based      
                          access to protected     
                          resources and actions.  

  FR-005                  The system shall allow  P1
                          a user to reset a       
                          forgotten password      
                          through a configured    
                          recovery mechanism.     

  FR-006                  The system shall        P0
                          provide authorized      
                          officers with access    
                          limited to their        
                          assigned permissions    
                          and scope.              
  -----------------------------------------------------------------------

### 3.2 Citizen Digital Profile

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-007                  The system shall allow  P0
                          citizens to create and  
                          maintain a reusable     
                          digital profile.        

  FR-008                  The profile shall       P0
                          support configured      
                          personal, contact, and  
                          address fields.         

  FR-009                  The system shall be     P0
                          able to propose profile 
                          values extracted from   
                          uploaded documents.     

  FR-010                  Citizens shall be able  P0
                          to review and correct   
                          profile information.    

  FR-011                  The system shall        P1
                          display profile         
                          completeness for        
                          configured required     
                          fields.                 

  FR-012                  The system shall obtain P0
                          and record citizen      
                          consent before reusing  
                          profile information for 
                          an application.         
  -----------------------------------------------------------------------

### 3.3 Document Management and Standardization

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-013                  The system shall accept P0
                          supported PDF, JPG, and 
                          PNG document uploads.   

  FR-014                  The system shall        P0
                          validate file type,     
                          size, and basic file    
                          readability before      
                          processing.             

  FR-015                  The system shall        P0
                          calculate and store a   
                          SHA-256 hash for each   
                          uploaded file.          

  FR-016                  The system shall warn   P0
                          when an uploaded file   
                          has the same SHA-256    
                          hash as an existing     
                          file accessible to the  
                          citizen.                

  FR-017                  The system shall        P0
                          extract text from       
                          supported documents     
                          using OCR or PDF text   
                          extraction.             

  FR-018                  The system shall        P0
                          classify a document     
                          into a configured       
                          document type where     
                          confidence is           
                          sufficient.             

  FR-019                  The system shall        P0
                          extract configured      
                          fields into a           
                          structured              
                          representation.         

  FR-020                  The system shall        P0
                          normalize supported     
                          dates, numeric amounts, 
                          currency, language      
                          codes, and              
                          document-type values.   

  FR-021                  The system shall        P0
                          validate extracted      
                          values against          
                          predefined schemas.     

  FR-022                  The system shall flag   P0
                          missing, unreadable,    
                          expired, or potentially 
                          inconsistent            
                          information for review. 

  FR-023                  Citizens shall be able  P0
                          to inspect and correct  
                          extracted information   
                          before confirming it    
                          for profile use.        

  FR-024                  Authorized officers     P0
                          shall be able to        
                          inspect document images 
                          and extracted fields.   

  FR-025                  The system shall retain P1
                          processing status and   
                          relevant document       
                          review history.         

  FR-026                  The system shall        P0
                          preserve the original   
                          uploaded file alongside 
                          normalized extracted    
                          data.                   
  -----------------------------------------------------------------------

### 3.4 Government Services and Eligibility

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-027                  The system shall        P0
                          display a catalogue of  
                          configured government   
                          services.               

  FR-028                  Citizens shall be able  P1
                          to search the service   
                          catalogue.              

  FR-029                  The system shall        P0
                          display service         
                          descriptions,           
                          eligibility conditions, 
                          and required documents  
                          where configured.       

  FR-030                  The system shall        P0
                          evaluate eligibility    
                          using versioned,        
                          deterministic service   
                          rules.                  

  FR-031                  The system shall        P0
                          identify missing        
                          information or          
                          documents that prevent  
                          a conclusive            
                          evaluation.             

  FR-032                  The system shall return P0
                          one of the outcomes     
                          Eligible, Not Eligible, 
                          or Undetermined.        

  FR-033                  The system shall        P0
                          explain the outcome and 
                          identify the rules or   
                          inputs that affected    
                          it.                     

  FR-034                  The system shall        P0
                          display source          
                          references and          
                          verification dates for  
                          service requirements    
                          when available.         
  -----------------------------------------------------------------------

### 3.5 Application Management

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-035                  Citizens shall be able  P0
                          to start an application 
                          for a configured        
                          service.                

  FR-036                  The system shall        P0
                          prefill application     
                          fields using citizen    
                          profile information     
                          where applicable.       

  FR-037                  Citizens shall be able  P0
                          to attach existing      
                          vault documents to an   
                          application.            

  FR-038                  The system shall check  P0
                          configured mandatory    
                          fields and documents    
                          before submission.      

  FR-039                  Citizens shall be able  P1
                          to save an application  
                          as a draft.             

  FR-040                  Citizens shall be able  P0
                          to submit a completed   
                          application.            

  FR-041                  The system shall        P0
                          generate a unique       
                          application reference   
                          number.                 

  FR-042                  Citizens shall be able  P0
                          to view application     
                          status and timeline.    

  FR-043                  Citizens shall be able  P0
                          to view correction      
                          requests and respond    
                          with updated            
                          information or          
                          documents.              

  FR-044                  The system shall        P1
                          preserve application    
                          status changes and      
                          relevant actions in its 
                          history.                
  -----------------------------------------------------------------------

### 3.6 AI Assistant and AI Processing

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-045                  The system shall        P0
                          provide a               
                          citizen-facing          
                          assistant for           
                          government service      
                          guidance.               

  FR-046                  The assistant shall     P0
                          answer questions using  
                          configured service      
                          information and         
                          retrieved sources.      

  FR-047                  The assistant shall     P0
                          explain document        
                          requirements and        
                          preliminary eligibility 
                          outcomes.               

  FR-048                  The assistant shall     P1
                          provide English, Hindi, 
                          and Marathi interaction 
                          where supported by the  
                          configured models and   
                          content.                

  FR-049                  The backend shall       P0
                          validate AI-generated   
                          structured outputs      
                          before saving or acting 
                          on them.                

  FR-050                  The system shall flag   P0
                          low-confidence or       
                          conflicting AI          
                          extraction results for  
                          human review.           

  FR-051                  The assistant shall not P0
                          present a preliminary   
                          AI assessment as an     
                          official government     
                          decision.               
  -----------------------------------------------------------------------

### 3.7 Government Officer Portal

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-052                  Officers shall be able  P0
                          to view a dashboard of  
                          applications within     
                          their authorized scope. 

  FR-053                  Officers shall be able  P0
                          to view and filter the  
                          application queue.      

  FR-054                  Officers shall be able  P0
                          to open an application  
                          review workspace        
                          containing application  
                          data and supporting     
                          documents.              

  FR-055                  Officers shall be able  P0
                          to inspect original     
                          documents and           
                          standardized extracted  
                          fields.                 

  FR-056                  Officers shall be able  P0
                          to view AI findings,    
                          rule outcomes,          
                          confidence indicators,  
                          and missing-information 
                          flags.                  

  FR-057                  Officers shall be able  P0
                          to request corrections  
                          or additional           
                          documents.              

  FR-058                  Officers shall be able  P0
                          to record an approval   
                          or rejection decision   
                          where authorized.       

  FR-059                  The system shall        P0
                          require a reason or     
                          remarks for a rejection 
                          and record decision     
                          details.                

  FR-060                  The system shall record P0
                          important officer       
                          actions in an audit     
                          log.                    

  FR-061                  Officers shall be able  P2
                          to view basic           
                          processing statistics.  
  -----------------------------------------------------------------------

### 3.8 Notifications and Workflow Automation

  -----------------------------------------------------------------------
  ID                      Requirement             Priority
  ----------------------- ----------------------- -----------------------
  FR-062                  The system shall create P1
                          an internal             
                          notification when an    
                          application status      
                          changes.                

  FR-063                  The system shall emit   P0
                          configured workflow     
                          events for application  
                          submission and          
                          correction requests.    

  FR-064                  The backend shall       P0
                          securely invoke         
                          configured n8n          
                          workflows or webhooks.  

  FR-065                  Workflow failures shall P0
                          be logged and shall not 
                          silently change the     
                          authoritative           
                          application status.     

  FR-066                  Repeated workflow event P1
                          delivery shall be       
                          handled safely using    
                          idempotency or          
                          duplicate-event         
                          protection.             
  -----------------------------------------------------------------------

## 4. External Interface Requirements

### 4.1 User Interface Requirements

The application shall provide two portals with a shared visual design
system.

-   Desktop-first layout, optimized initially for a 1440 × 900 viewport.
-   Responsive layouts for tablet and mobile devices.
-   Consistent navigation, page titles, status indicators, forms,
    tables, cards, and feedback messages.
-   Clear distinction between AI-generated findings, system rule
    results, citizen-provided information, and officer decisions.
-   Accessible labels, keyboard focus states, readable typography, and
    adequate color contrast.
-   Loading, empty, success, validation, and error states for major
    workflows.

### 4.2 Software Interfaces

  -----------------------------------------------------------------------
  Interface                           Purpose
  ----------------------------------- -----------------------------------
  React frontend to FastAPI           REST API communication over HTTPS
                                      in production

  FastAPI to PostgreSQL               Persistence of users, profiles,
                                      documents metadata, services,
                                      rules, applications, and audit
                                      events

  FastAPI to OCR libraries            Text extraction and document
                                      processing

  FastAPI to LLM provider             Structured extraction, explanation,
                                      and assistant responses

  FastAPI to Olostep                  Retrieval of public service
                                      information and source references

  FastAPI to n8n                      Secure workflow event delivery

  Test suite to Keploy                API behavior capture, replay, and
                                      testing support
  -----------------------------------------------------------------------

### 4.3 API Interface Requirements

-   APIs shall use versioned routes, initially `/api/v1`.
-   APIs shall exchange JSON except for file upload/download operations.
-   Protected endpoints shall require valid authentication and
    authorization.
-   Request and response payloads shall be validated using typed
    schemas.
-   Errors shall use consistent response structures and appropriate HTTP
    status codes.
-   API documentation shall be exposed through OpenAPI/Swagger in
    development and controlled environments.

### 4.4 File Interface Requirements

-   Initial supported upload formats: PDF, JPEG, and PNG.
-   Initial maximum upload size: 10 MB per file, configurable by
    deployment.
-   Files shall be assigned server-generated identifiers and stored
    outside public web directories.
-   Original filenames shall be treated as untrusted input.
-   Unsupported, corrupt, or suspicious files shall be rejected or
    quarantined.

## 5. Non-Functional Requirements

The following performance figures are proposed MVP targets under
expected demonstration load, not guaranteed production service levels.

  -----------------------------------------------------------------------
  ID                      Category                Requirement
  ----------------------- ----------------------- -----------------------
  NFR-001                 Performance             Normal API requests
                                                  should generally
                                                  complete within 2
                                                  seconds under expected
                                                  demo load, excluding
                                                  external AI/OCR
                                                  processing.

  NFR-002                 Performance             Main dashboards and
                                                  paginated lists should
                                                  generally load within 3
                                                  seconds under expected
                                                  demo load.

  NFR-003                 Performance             A typical supported
                                                  sample document should
                                                  target OCR completion
                                                  within 15 seconds,
                                                  subject to file and
                                                  service constraints.

  NFR-004                 Scalability             The architecture shall
                                                  allow additional
                                                  services, document
                                                  types, and departments
                                                  to be configured
                                                  without redesigning the
                                                  entire application.

  NFR-005                 Reliability             A failure in an
                                                  external AI or
                                                  retrieval service shall
                                                  not cause the original
                                                  uploaded document to be
                                                  lost.

  NFR-006                 Reliability             Long-running processing
                                                  shall expose a status
                                                  and allow safe retry
                                                  where appropriate.

  NFR-007                 Security                Passwords shall be
                                                  stored using a modern,
                                                  salted password-hashing
                                                  algorithm.

  NFR-008                 Security                Protected operations
                                                  shall enforce
                                                  server-side
                                                  authentication and
                                                  RBAC.

  NFR-009                 Security                Production traffic
                                                  shall use HTTPS.

  NFR-010                 Security                Secrets and API keys
                                                  shall be stored in
                                                  environment or
                                                  secret-management
                                                  configuration and never
                                                  committed to source
                                                  control.

  NFR-011                 Security                Uploads shall be
                                                  checked for allowed
                                                  type, size, and basic
                                                  safety before
                                                  processing.

  NFR-012                 Privacy                 Citizens shall only be
                                                  able to access their
                                                  own profile, documents,
                                                  and applications.

  NFR-013                 Privacy                 Personal data shall
                                                  only be reused for an
                                                  application with
                                                  recorded consent.

  NFR-014                 Privacy                 Sensitive personal
                                                  information and
                                                  credentials shall be
                                                  excluded or redacted
                                                  from logs.

  NFR-015                 Usability               Common citizen tasks
                                                  shall use clear
                                                  instructions and plain
                                                  language.

  NFR-016                 Accessibility           The interface should
                                                  target WCAG 2.1 AA
                                                  practices, including
                                                  keyboard access and
                                                  sufficient contrast.

  NFR-017                 Responsiveness          Core citizen workflows
                                                  shall work on desktop,
                                                  tablet, and mobile
                                                  browser viewports.

  NFR-018                 Compatibility           The application shall
                                                  support current stable
                                                  versions of major
                                                  modern browsers.

  NFR-019                 Maintainability         Frontend, backend,
                                                  integrations, and
                                                  domain logic shall be
                                                  modular and documented.

  NFR-020                 Testability             Core business rules and
                                                  API behavior shall be
                                                  covered by repeatable
                                                  automated tests.

  NFR-021                 Accuracy                Extracted values shall
                                                  remain unconfirmed
                                                  until validated or
                                                  reviewed according to
                                                  configured workflow.

  NFR-022                 Transparency            Eligibility outcomes
                                                  shall identify the rule
                                                  version and relevant
                                                  reasons.

  NFR-023                 Auditability            Important profile
                                                  changes, document
                                                  actions, application
                                                  status changes, and
                                                  officer decisions shall
                                                  be traceable.

  NFR-024                 Recovery                Production deployment
                                                  planning shall include
                                                  database backup and
                                                  recovery procedures.

  NFR-025                 Availability            The application shall
                                                  show a useful error or
                                                  retry state when a
                                                  dependent service is
                                                  unavailable.
  -----------------------------------------------------------------------

## 6. Additional Requirements

### 6.1 Technical Stack

  Layer                          Selected technology
  ------------------------------ -----------------------------------------
  Frontend                       React 19, Vite 8, TypeScript
  Design System & Skeletons      Astryx Design System (`@astryxdesign/core`), StyleX, `boneyard-js`, Phosphor Icons
  Backend                        Python 3.11+, FastAPI, Uvicorn
  Validation                     Pydantic v2 & `pydantic-settings`
  Database                       PostgreSQL 16
  ORM and migrations             SQLAlchemy Async (2.0) and Alembic
  Authentication                 Argon2id (`argon2-cffi`) and HS256 JWT (`pyjwt`) + RBAC (`citizen`, `officer`, `operator`)
  PDF & Image processing         PyMuPDF (`fitz`), Pillow
  OCR                            Tesseract OCR (`pytesseract`, `eng`/`hin`/`mar`)
  AI                             Google Antigravity SDK (`gemini-3.1-flash-lite` & `gemini-3.5-flash-lite` via `GeminiKeyPool`)
  Workflow automation            n8n (HMAC-SHA256 signed webhooks) + Mailpit
  Public information retrieval   Olostep + PostgreSQL `OlostepCache`
  Testing                        Pytest (13 async integration/unit suites), `tsc -b`, `oxlint`, and Keploy
  Version control                Git and GitHub

### 6.2 AI Governance and Human Oversight

1.  AI shall support extraction, classification, summarization, and
    explanation; it shall not independently make an official government
    decision.
2.  Eligibility shall be calculated by deterministic rules configured
    for each service.
3.  LLM output shall not be treated as a trusted instruction or
    authoritative source.
4.  Low-confidence extraction, conflicting fields, and ambiguous cases
    shall be flagged for review.
5.  Officers shall retain final authority for approval or rejection in
    the intended workflow.
6.  The platform shall distinguish source-backed facts, citizen-entered
    data, extracted values, AI suggestions, and officer decisions.
7.  Service requirements retrieved from the web shall be checked for
    source quality, preferably using official government sources, and
    shall retain source URLs and retrieval dates.

### 6.3 Data and Document Standardization

-   The system shall use a controlled document-type list.
-   Dates shall be normalized to ISO 8601 date format where a complete
    date is available.
-   Monetary values shall use numeric representation and an explicit
    currency code, initially INR.
-   Original extracted text and normalized values should both be
    retained where practical.
-   Field-level provenance should identify the source document and
    extraction/review status.
-   Missing or unreadable values shall remain missing or flagged; the
    system shall not invent values.
-   Similar names or partial matches shall not be treated as proof that
    two records belong to the same person.

### 6.4 SHA-256 Integrity Requirements

-   The SHA-256 digest shall be calculated from the original file bytes.
-   The digest shall be used for exact-file duplicate detection and
    later integrity comparison.
-   A matching hash indicates matching file content with extremely high
    confidence; it does not prove that a document is genuine or was
    issued by a government authority.
-   A valid hash shall not be described as a digital signature or
    authenticity certificate.
-   A modified file shall be treated as a different file unless its
    bytes are identical.

### 6.5 Security and Privacy

-   Use synthetic citizen information and sample documents for the
    hackathon.
-   Do not connect to Aadhaar, PAN, or other government identity
    databases without explicit authorization and an approved
    integration.
-   Store uploaded documents in private storage and authorize every
    access.
-   Use secure password hashing, token expiry, input validation, and
    server-side access checks.
-   Avoid sending sensitive citizen documents or personal data to
    external research services.
-   Use HTTPS and secure deployment configuration in production.
-   Maintain audit records for important officer actions.
-   Define retention, deletion, incident response, and consent
    withdrawal procedures before production use.

### 6.6 Legal and Compliance Considerations

The prototype is not an official government service and must not claim
government endorsement, authoritative identity verification, or legal
validity. Before real-world deployment, the operating organization must
assess applicable Indian data protection, information technology,
accessibility, records-retention, and government procurement/security
requirements, and obtain the required approvals and agreements.

### 6.7 Integration Requirements

  -----------------------------------------------------------------------
  Integration             Intended use            Priority
  ----------------------- ----------------------- -----------------------
  Olostep                 Retrieve public service P0
                          information and         
                          document requirements,  
                          prioritizing official   
                          sources                 

  n8n                     Trigger notifications,  P0
                          correction workflows,   
                          and officer task events 

  Keploy                  Capture/replay and test P0
                          API behavior; provide   
                          testing evidence        

  Crustdata               Optional discovery of   P2
                          public assistance       
                          organizations or        
                          support partners        

  Bitsbee Ops             Optional supervised     P2
                          agent operations        
  -----------------------------------------------------------------------

### 6.8 Hackathon Deliverables

-   Working citizen and officer prototype.
-   Source code repository with setup instructions.
-   SRS and architecture documentation.
-   API documentation.
-   Demonstration using synthetic data.
-   Demo video and presentation.
-   Test cases and test execution evidence.
-   Evidence of meaningful sponsor integrations where included.

## 7. Screen Inventory

The following inventory describes the planned screens. P0 screens are
required for the core demonstration; P1 and P2 screens can be
implemented as time permits. A screen may be implemented as a route,
tab, modal, or reusable workspace rather than a separate page.

### 7.1 Citizen Portal

  ---------------------------------------------------------------------------
  Screen ID         Screen name       Priority          Description
  ----------------- ----------------- ----------------- ---------------------
  C-01              Login             P0                Allows citizens to
                                                        sign in using
                                                        configured
                                                        credentials and
                                                        redirects them to the
                                                        appropriate portal.
                                                        Includes validation
                                                        and password recovery
                                                        entry point.

  C-02              Registration      P0                Collects the minimum
                                                        details needed to
                                                        create a citizen
                                                        account, accept
                                                        terms, and record
                                                        consent.

  C-03              Profile Setup /   P0                Guides a new citizen
                    Onboarding                          through personal and
                                                        address information
                                                        and explains how the
                                                        reusable profile and
                                                        document vault work.

  C-04              Citizen Dashboard P0                Summarizes profile
                                                        completeness,
                                                        document status,
                                                        eligible services,
                                                        active applications,
                                                        and recent
                                                        notifications.
                                                        Provides shortcuts to
                                                        key tasks.

  C-05              My Documents /    P0                Lists uploaded
                    Document Vault                      documents with type,
                                                        upload date,
                                                        processing state, and
                                                        review status.
                                                        Supports search,
                                                        filters, and opening
                                                        document details.

  C-06              Document Upload   P0                Lets citizens upload
                                                        supported files,
                                                        select a document
                                                        type, and see
                                                        validation, progress,
                                                        and duplicate-file
                                                        warnings.

  C-07              Document          P0                Shows the original
                    Processing and                      document beside
                    Review                              extracted
                                                        standardized fields,
                                                        confidence
                                                        indicators, and
                                                        validation warnings.
                                                        Lets the citizen
                                                        correct and confirm
                                                        extracted values.

  C-08              Document Details  P1                Displays document
                                                        metadata, hash,
                                                        extraction history,
                                                        review status, and
                                                        available actions for
                                                        an individual
                                                        document.

  C-09              Government        P0                Lets citizens browse
                    Services Explorer                   or search available
                                                        services and view
                                                        descriptions,
                                                        eligibility
                                                        conditions, and
                                                        required documents.

  C-10              Eligibility       P0                Collects any missing
                    Checker                             information and
                                                        evaluates a selected
                                                        service using the
                                                        citizen profile and
                                                        configured rules.

  C-11              Eligibility       P0                Displays Eligible,
                    Results                             Not Eligible, or
                                                        Undetermined with
                                                        reasons, missing
                                                        requirements, source
                                                        references, and a
                                                        next-step action.

  C-12              Application Form  P0                Presents a
                                                        service-specific form
                                                        prefilled from the
                                                        citizen profile and
                                                        allows existing or
                                                        new documents to be
                                                        attached.

  C-13              Application       P0                Shows the completed
                    Preview and                         application,
                    Submission                          completeness checks,
                                                        declarations, and
                                                        consent before
                                                        submission and
                                                        reference-number
                                                        generation.

  C-14              My Applications   P0                Lists submitted and
                                                        draft applications
                                                        with service name,
                                                        reference number,
                                                        date, and current
                                                        status.

  C-15              Application       P0                Shows application
                    Details and                         information, status
                    Timeline                            history, submitted
                                                        documents, officer
                                                        remarks, and
                                                        correction requests.

  C-16              Correction        P1                Explains requested
                    Request Response                    corrections or
                                                        missing documents and
                                                        allows the citizen to
                                                        update information
                                                        and resubmit.

  C-17              Kinodoc          P0                Provides a
                    Assistant                           conversational
                                                        interface for service
                                                        discovery,
                                                        eligibility
                                                        explanations, and
                                                        document guidance
                                                        with source
                                                        references.

  C-18              Notifications     P1                Lists application
                                                        updates,
                                                        document-processing
                                                        results, correction
                                                        requests, and other
                                                        relevant alerts.

  C-19              Profile           P1                Allows citizens to
                    Management                          view and edit saved
                                                        personal and contact
                                                        information and
                                                        manage consent
                                                        preferences.

  C-20              Settings          P1                Provides language,
                                                        account, privacy, and
                                                        session-related
                                                        preferences supported
                                                        by the MVP.

  C-21              Help and Support  P1                Provides FAQs, basic
                                                        troubleshooting, and
                                                        a way to report a
                                                        problem or incorrect
                                                        AI guidance.
  ---------------------------------------------------------------------------

### 7.2 Government Officer Portal

  -----------------------------------------------------------------------------
  Screen ID         Screen name       Priority          Description
  ----------------- ----------------- ----------------- -----------------------
  O-01              Officer Login     P0                Authenticates
                                                        authorized officers and
                                                        applies their assigned
                                                        role and access scope.

  O-02              Officer Dashboard P0                Summarizes application
                                                        workload, pending
                                                        reviews, correction
                                                        cases, recent
                                                        decisions, and basic
                                                        processing indicators.

  O-03              Application Queue P0                Lists applications
                                                        available to the
                                                        officer with filters
                                                        for service, date,
                                                        status, and review
                                                        state.

  O-04              Application       P0                Provides a consolidated
                    Review Workspace                    view of application
                                                        details,
                                                        citizen-submitted
                                                        information, attached
                                                        documents, rule
                                                        results, and AI
                                                        findings.

  O-05              Document          P0                Lets officers inspect
                    Verification                        original files,
                    Panel                               extracted fields,
                                                        missing items, expiry
                                                        indicators, and
                                                        potential
                                                        inconsistencies.

  O-06              Decision Center   P0                Allows an authorized
                                                        officer to request
                                                        corrections, approve,
                                                        or reject an
                                                        application with
                                                        required remarks and
                                                        confirmation.

  O-07              Citizen Records   P1                Provides limited,
                                                        permission-controlled
                                                        lookup of citizen
                                                        records relevant to an
                                                        officer's authorized
                                                        work.

  O-08              Service and Rules P1                Allows authorized
                    Management                          administrators or
                                                        designated officers to
                                                        maintain service
                                                        descriptions, required
                                                        documents, and
                                                        versioned eligibility
                                                        rules.

  O-09              Officer           P1                Displays new
                    Notifications                       assignments, submitted
                                                        applications,
                                                        correction responses,
                                                        and workflow alerts.

  O-10              Audit Logs        P1                Shows traceable records
                                                        of application access,
                                                        document review, status
                                                        changes, and officer
                                                        decisions according to
                                                        permissions.

  O-11              Analytics and     P2                Presents aggregate
                    Reports                             workload, application
                                                        status,
                                                        processing-time, and
                                                        service-level
                                                        summaries.

  O-12              Officer Profile   P2                Displays officer
                    and Settings                        account information and
                                                        supported preferences.
  -----------------------------------------------------------------------------

### 7.3 Shared, Seva Kendra, and Public Screens / States

  -----------------------------------------------------------------------
  Screen ID / State       Priority                Description
  ----------------------- ----------------------- -----------------------
  P-01 Landing Page       P0                      Editorial dark/light landing overview with live interactive console preview and zero-auth showcase of platform architecture.

  P-02 Public Credential  P0                      Zero-PII credential seal verification at `/verify/:referenceNumber` showing masked citizen initials, issuance/expiry dates, and integrity reference code.

  K-01 Seva Kendra Desk   P0                      Bento Counter Desk at `/kendra` supporting existing/walk-in citizen onboarding, counter consent capture, document confirmation, category/readiness-filtered schemes, and tracking slip printing.

  Access Denied           P0                      Explains when a user lacks permission to access a route or resource.

  Not Found               P1                      Provides a clear recovery path when a requested page or resource does not exist.

  Error and Retry State   P0                      Explains temporary API, OCR, AI, or integration failures and offers a safe retry where possible.

  Loading State           P0                      Provides Boneyard DOM skeleton screens (`boneyard-js`) across all 12 portal and public routes at `390px`, `768px`, and `1280px` breakpoints.

  Empty State             P1                      Explains when a list has no records and provides a relevant next action.

  Confirmation Dialog     P0                      Confirms important actions such as 1-tap submission, consent revocation, or final officer approval/rejection before execution.
  -----------------------------------------------------------------------

### 7.4 Responsive Design Requirements

**Desktop-first layout** - Primary design viewport: 1440 × 900. -
Minimum desktop design target: 1280 px wide. - Citizen portal:
persistent sidebar, top navigation, content area, and optional
contextual assistant panel. - Officer review workspace: split layout for
original document, extracted data, findings, and decision actions. -
Data tables should support pagination, sorting, and filters.

**Mobile adaptation** - Target viewport: below 768 px. - Citizen
navigation should use a compact bottom navigation or equivalent mobile
navigation pattern. - Forms should be arranged as single-column flows
with readable controls. - Upload should support file picker and device
camera where available. - Officer queue should use compact cards and
filter sheets. - The officer review workspace may use tabs or stacked
panels on mobile; full document comparison is best supported on
desktop. - Important actions must remain visible and must not overlap
content.

## 8. Data Requirements

### 8.1 Main Data Entities

  -----------------------------------------------------------------------
  Entity                  Purpose                 Example attributes
  ----------------------- ----------------------- -----------------------
  User                    Authentication and role id, email/mobile,
                          identity                password_hash, role,
                                                  status

  Citizen                 Citizen-specific record id, user_id, profile_id

  CitizenProfile          Reusable personal,      name, date_of_birth,
                          avatar, and attested    address, extra_attributes_json,
                          facts                   verified_facts_json

  ConsentRecord           Explicit citizen/VLE    citizen_id, scope,
                          consent & revocation    application_id, channel,
                          ledger                  granted_at, revoked_at

  Document                Uploaded or issued file id, citizen_id, type,
                          metadata                storage_key, SHA-256,
                                                  verified_by_application_id

  DocumentExtraction      Extracted and           document_id,
                          normalized fields       extracted_data,
                                                  normalized_data,
                                                  confidence,
                                                  review_status

  Service                 Government service      id, slug, category,
                          catalogue               department, source_url

  ServiceRule             Versioned eligibility   service_id, version,
                          and document rules      rules_definition,
                                                  effective_date

  Application             Citizen/Kendra          id, reference_number,
                          application             citizen_id, service_id,
                                                  issued_document_id, status

  ApplicationDocument     Documents attached to   application_id,
                          an application          document_id,
                                                  requirement_key

  EligibilityResult       Result of a rule        application/profile
                          evaluation              reference,
                                                  rule_version, outcome,
                                                  reasons

  Officer                 Officer-specific record user_id, department,
                                                  badge_code, permissions

  KendraOperator          Seva Kendra CSC staff   user_id, centre_name,
                          profile                 csc_code, district, state

  AuditLog                Trace of important      actor_id, action,
                          actions                 resource, timestamp,
                                                  metadata

  AssistantSession        Persistent multilingual citizen_id, conversation_id,
                          chat history            language, messages_json

  OlostepCache            Cached public source    query_key, sources_json,
                          guidance                fetched_at

  WorkflowEventLog        Outbound n8n webhook    event_type, idempotency_key,
                          delivery & retry log    status, response_code

  Notification            User-facing             user_id, type, message,
                          notification            read_at
  -----------------------------------------------------------------------

### 8.2 Data Handling Rules

-   Use unique identifiers for users, documents, services, and
    applications.
-   Store document bytes in private file/object storage and metadata in
    PostgreSQL.
-   Record timestamps in a consistent timezone-aware format; display
    them in the user's configured locale.
-   Preserve the service-rule version used for each eligibility
    evaluation.
-   Maintain the original document and the normalized extraction as
    separate representations.
-   Avoid storing unnecessary personal data.
-   Apply ownership and role checks to every data access.

### 8.3 Example Standardized Document Record

``` json
{
  "document_type": "INCOME_CERTIFICATE",
  "person_name": "Sample Citizen",
  "annual_income": 120000,
  "currency": "INR",
  "issue_date": "2026-01-10",
  "expiry_date": "2027-01-10",
  "language": "en",
  "extraction_status": "COMPLETED",
  "review_status": "PENDING"
}
```

This is illustrative synthetic data. Actual fields shall depend on the
document type and service requirements.

## 9. Application Workflow and Status Model

### 9.1 High-Level Citizen Workflow

1.  Citizen registers and signs in.
2.  Citizen creates a profile.
3.  Citizen uploads documents to the document vault.
4.  The backend validates the files, calculates hashes, extracts text,
    and proposes standardized fields.
5.  Citizen reviews and confirms extracted information.
6.  Citizen explores a service and checks preliminary eligibility.
7.  Citizen creates an application using profile information and
    existing documents.
8.  The system checks application completeness.
9.  Citizen submits the application and receives a reference number.
10. The application becomes available to an authorized officer.
11. The officer reviews the application and evidence.
12. The officer requests corrections or records a decision.
13. The citizen receives an update and can track the result.

### 9.2 Application Statuses

  -----------------------------------------------------------------------
  Status                              Meaning
  ----------------------------------- -----------------------------------
  Draft                               Application has been started but
                                      not submitted

  Submitted                           Citizen has submitted the
                                      application

  Processing                          System is performing configured
                                      checks or preparation

  Action Required                     Citizen must provide information or
                                      documents

  Ready for Review                    Required preliminary checks are
                                      complete and the application can
                                      enter officer review

  Under Review                        An authorized officer is reviewing
                                      the application

  Approved                            An authorized officer has approved
                                      the application

  Rejected                            An authorized officer has rejected
                                      the application
  -----------------------------------------------------------------------

The exact transition rules shall be enforced by the backend. An AI
eligibility result must never automatically set an application to
Approved or Rejected.

### 9.3 Example Workflow Events

-   `application.submitted`
-   `document.missing`
-   `document.uploaded`
-   `application.ready_for_review`
-   `application.correction_requested`
-   `application.approved`
-   `application.rejected`

Events sent to n8n shall contain only the minimum information required
for the workflow. The backend remains the authoritative source for
application state.

## 10. Business Rules

  -----------------------------------------------------------------------
  ID                                  Business rule
  ----------------------------------- -----------------------------------
  BR-001                              A citizen may access only their own
                                      profile, documents, and
                                      applications.

  BR-002                              An officer may access only records
                                      within their authorized scope.

  BR-003                              A document is not considered
                                      authentic merely because OCR
                                      succeeds or a SHA-256 hash is
                                      generated.

  BR-004                              A duplicate warning based on
                                      SHA-256 applies to byte-identical
                                      files; visually similar files may
                                      have different hashes.

  BR-005                              Missing information shall result in
                                      an Undetermined eligibility result
                                      when it prevents a conclusive rule
                                      evaluation.

  BR-006                              Eligibility shall be evaluated
                                      against a specific version of
                                      configured service rules.

  BR-007                              The LLM may explain rule outcomes
                                      but shall not replace the
                                      deterministic eligibility
                                      calculation.

  BR-008                              AI extraction values must be
                                      reviewed or validated according to
                                      their confidence and configured
                                      policy.

  BR-009                              Officer approval and rejection must
                                      be performed by an authorized
                                      officer and recorded with an audit
                                      event.

  BR-010                              A correction request shall move the
                                      application to Action Required or
                                      an equivalent configured state.

  BR-011                              Service requirements shown to
                                      citizens should include a traceable
                                      source where available.

  BR-012                              Demonstration rules and sample
                                      records must be clearly identified
                                      as fictional and must not be
                                      presented as official policy.
  -----------------------------------------------------------------------

## 11. Implemented Demonstration Service Workflows

The implemented platform demonstrates 8 synthetic service workflows across 4 categories (`Certificates`, `Benefits & Cards`, `Licences`, `Permits`, `Public Records`) using fictional rules and sample documents (`app.db.seed`):

1. `income-certificate` — Income Certificate (`<= INR 8,00,000`, age `>= 18`)
2. `domicile-certificate` — Domicile Certificate (state residency `>= 15` years)
3. `senior-citizen-card` — Senior Citizen Assistance Card (age `>= 60`, income `<= INR 2,50,000`)
4. `ews-eligibility-certificate` — EWS Eligibility Certificate (`<= INR 8,00,000`, income proof issued within 365 days)
5. `trade-licence-renewal` — Municipal Trade Licence Renewal (age `>= 18`)
6. `residential-building-permit` — Residential Building Renovation Permit (age `>= 21`)
7. `welfare-pension-assistance` — Widow & Destitute Pension Benefit (income `<= INR 1,50,000`, residency `>= 5` years)
8. `public-record-age-correction` — Public Record DOB & Age Verification Update (age `<= 120`)

See [requirements.md](./requirements.md) and [architecture.md](./architecture.md) for the complete endpoint catalog, finite-state machine specifications, and verification coverage.

**Important:** Any sample threshold, required-document list, or
eligibility condition used in the prototype is fictional unless
separately verified against a current official source. It must not be
presented as an official Maharashtra government rule.

## 12. Acceptance Criteria

  -----------------------------------------------------------------------
  ID                                  Acceptance criterion
  ----------------------------------- -----------------------------------
  AC-001                              A citizen can register, log in, and
                                      access only their own portal data.

  AC-002                              A supported document can be
                                      uploaded and stored with metadata
                                      and SHA-256 hash.

  AC-003                              Uploading the exact same file again
                                      triggers a duplicate warning.

  AC-004                              A supported sample document
                                      produces structured extraction
                                      output or a clear processing
                                      failure state.

  AC-005                              Extracted fields are validated and
                                      can be reviewed or corrected by the
                                      citizen.

  AC-006                              A service eligibility check returns
                                      Eligible, Not Eligible, or
                                      Undetermined using configured
                                      rules.

  AC-007                              The eligibility result displays
                                      reasons and the rule version or
                                      source information available.

  AC-008                              A citizen can create and submit an
                                      application with the required
                                      configured information and
                                      documents.

  AC-009                              Submission generates a unique
                                      application reference and a
                                      traceable status event.

  AC-010                              A configured application event
                                      triggers the n8n workflow, or a
                                      visible integration failure is
                                      recorded.

  AC-011                              An authorized officer can inspect
                                      the application and supporting
                                      evidence.

  AC-012                              An officer can request corrections
                                      or record an authorized decision
                                      with remarks.

  AC-013                              Officer decisions and important
                                      status changes are recorded in an
                                      audit log.

  AC-014                              Unauthorized users cannot retrieve
                                      another citizen's documents or
                                      application data.

  AC-015                              The assistant can answer a
                                      configured service question with a
                                      traceable source or clearly state
                                      that it cannot verify the answer.
  -----------------------------------------------------------------------

## 13. Testing Requirements

The project shall include tests for:

-   Registration, login, token validation, and role authorization.
-   Citizen data ownership and officer access boundaries.
-   File type, size, and corruption validation.
-   OCR extraction and structured output validation.
-   Date, currency, and document-type normalization.
-   SHA-256 duplicate and integrity checks.
-   Low-confidence and missing-field handling.
-   Eligibility rule boundaries and Undetermined outcomes.
-   Application creation, submission, status transitions, and correction
    flow.
-   Officer decisions and audit records.
-   n8n webhook authentication, retries, and duplicate event handling.
-   External AI and retrieval service failure handling.

## 14. Risks and Mitigations

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  OCR errors on low-quality scans     Show confidence and allow
                                      citizen/officer correction

  AI hallucination or incorrect       Use source-backed retrieval,
  guidance                            structured outputs, and clear
                                      uncertainty

  Outdated government requirements    Store source URL and verification
                                      date; require rule review

  External API outage or quota        Provide graceful fallback and avoid
  exhaustion                          blocking core application records

  Exposure of sensitive citizen data  Use synthetic demo data, private
                                      storage, RBAC, and log redaction

  Scope too large for hackathon       Deliver P0 end-to-end workflow
                                      before P1/P2 features

  Confusion between preliminary and   Clearly label AI findings and
  official decisions                  preserve officer authority
  -----------------------------------------------------------------------

## 15. Out of Scope for the Hackathon MVP

Unless explicitly approved and implemented, the following are outside
the MVP:

-   Direct integration with Aadhaar, PAN, or other authoritative
    government identity databases.
-   Real-time verification with issuing authorities.
-   Legally binding digital signatures or certificate issuance.
-   Automatic government approval or rejection based solely on AI.
-   Payment gateway and fee collection.
-   Production-scale multi-department government deployment.
-   Native Android or iOS applications.
-   Full administrator console and advanced analytics.
-   Use of real citizen identity documents in public demonstrations.

## 16. Future Enhancements

-   Additional government services and departments.
-   More Indian languages and improved multilingual OCR.
-   Authorized integrations with government systems and digital document
    issuers.
-   Digital signatures and approved electronic document verification.
-   Advanced analytics and service performance reporting.
-   Accessibility improvements and assisted-service workflows.
-   Additional notification channels and citizen support features.
-   Configurable retention, consent withdrawal, and data export
    workflows.

## 17. Approval and Baseline

This SRS is the proposed requirements baseline for the Kinodoc
hackathon MVP. Changes to scope, priorities, service rules, or
integrations should be recorded and reviewed by the project team.
Production deployment requires a separate security, privacy, legal,
operational, and government-integration assessment.

------------------------------------------------------------------------

**End of Document**
