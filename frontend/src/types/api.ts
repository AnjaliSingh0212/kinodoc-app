export type UserRole = 'citizen' | 'officer' | 'operator';

export interface OfficerSummary {
  id: string;
  full_name: string;
  department: string;
  badge_code: string;
}

export interface KendraOperatorSummary {
  id: string;
  full_name: string;
  centre_name: string;
  csc_code: string;
  district: string;
  state: string;
}

export interface UserSummary {
  id: string;
  email: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  citizen_id: string | null;
  officer: OfficerSummary | null;
  kendra_operator?: KendraOperatorSummary | null;
}

export interface KendraCitizenLookupItem {
  citizen_id: string;
  full_name: string | null;
  masked_phone: string | null;
  email: string;
  state: string | null;
  district: string | null;
  doc_count: number;
}

export interface KendraCitizenWorkspaceSummary {
  citizen_id: string;
  profile: CitizenProfileResponse;
  documents: DocumentSummary[];
  readiness: ServiceReadinessItem[];
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  user: UserSummary;
}

export interface ConsentSummary {
  id: string;
  scope: string;
  application_id: string | null;
  consent_text: string;
  granted_at: string;
  revoked_at: string | null;
  channel: string;
}

export interface CitizenProfileResponse {
  id: string;
  citizen_id: string;
  full_name: string | null;
  date_of_birth: string | null;
  computed_age: number | null;
  gender: string | null;
  annual_income_inr: number | null;
  state: string | null;
  district: string | null;
  address_line: string | null;
  pincode: string | null;
  residency_years: number | null;
  preferred_language: string;
  avatar_url?: string | null;
  terms_accepted?: boolean;
  terms_accepted_at?: string | null;
  completeness_percent: number;
  missing_fields: string[];
  verified_facts: Record<
    string,
    {
      value: unknown;
      verified_by_application_id: string;
      reference_number: string;
      verified_at: string;
      officer_badge: string;
    }
  >;
  consents: ConsentSummary[];
  updated_at: string;
}

export interface DocumentExtractionSummary {
  id: string;
  raw_text: string | null;
  extracted_data: Record<string, unknown>;
  normalized_data: Record<string, unknown>;
  confidence_scores: Record<string, number>;
  anomalies: string[];
  review_status: 'PENDING' | 'CONFIRMED' | 'CORRECTED' | string;
  reviewed_at: string | null;
  model_metadata: Record<string, unknown>;
  updated_at: string;
}

export interface DocumentSummary {
  id: string;
  citizen_id: string;
  document_type: string;
  document_subtype: string | null;
  custom_label: string | null;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_hash: string;
  processing_status: string;
  processing_error: string | null;
  duplicate_of_document_id: string | null;
  verified_by_application_id: string | null;
  verified_at: string | null;
  created_at: string;
  extraction: DocumentExtractionSummary | null;
}

export interface ProfileDiffField {
  current: unknown;
  extracted: unknown;
  status: 'new' | 'match' | 'conflict';
}

export interface DocumentUploadResponse {
  document: DocumentSummary;
  duplicate_warning: boolean;
  duplicate_notice: string | null;
  profile_diff: Record<string, ProfileDiffField>;
  integrity_notice: string;
}

export interface MatchedDocumentSuggestion {
  requirement_key: string;
  document_id: string | null;
  document_type: string | null;
  custom_label: string | null;
  original_filename: string | null;
  is_officer_verified: boolean;
  verified_by_application_id: string | null;
  review_status?: string | null;
  is_blurry?: boolean;
  status: 'READY' | 'EXPIRED' | 'MISSING';
}

export interface ServiceReadinessItem {
  service: ServiceSummary;
  outcome: 'Eligible' | 'Not Eligible' | 'Undetermined';
  summary: string;
  rule_breakdown: RuleBreakdownItem[];
  missing_items: MissingItem[];
  matched_documents: MatchedDocumentSuggestion[];
  prefilled_form: Record<string, unknown>;
  verified_fields: Record<
    string,
    {
      value: unknown;
      verified_by_application_id: string;
      reference_number: string;
      verified_at: string;
      officer_badge: string;
    }
  >;
  ready_to_apply: boolean;
}

export interface ServiceRuleSummary {
  id: string;
  version: string;
  effective_from: string;
  required_documents: string[];
  required_profile_fields: string[];
  rules_definition: {
    disclaimer?: string;
    predicates?: Array<{
      id: string;
      label: string;
      field: string;
      op: string;
      value: unknown;
    }>;
  };
}

export interface ServiceSummary {
  id: string;
  slug: string;
  name: string;
  department: string;
  category: string;
  description: string;
  source_url: string | null;
  source_verified_at: string | null;
  is_synthetic_demo: boolean;
  active_rule: ServiceRuleSummary | null;
}

export interface RuleBreakdownItem {
  id: string;
  label: string;
  status: 'PASS' | 'FAIL' | 'MISSING';
  actual_summary: string | null;
  detail: string | null;
}

export interface MissingItem {
  kind: string;
  key: string;
  reason: string;
}

export interface EligibilityCheckResponse {
  id: string;
  service_slug: string;
  service_name: string;
  outcome: 'Eligible' | 'Not Eligible' | 'Undetermined';
  rule_version: string;
  source_url: string | null;
  source_verified_at: string | null;
  summary: string;
  rule_breakdown: RuleBreakdownItem[];
  missing_items: MissingItem[];
  evaluated_at: string;
  is_synthetic_demo: boolean;
  disclaimer: string;
}

export interface ApplicationAttachmentSummary {
  id: string;
  requirement_key: string;
  document_id: string;
  attached_at: string;
  document: DocumentSummary | null;
}

export interface StatusHistoryItem {
  id: string;
  from_status: string | null;
  to_status: string;
  actor_id: string | null;
  note: string | null;
  created_at: string;
}

export interface OfficerAIFindings {
  is_preliminary_ai: boolean;
  notice: string;
  generated_at: string;
  model: string;
  account_slot: string | null;
  fallback_used: boolean;
  risk_level: string;
  executive_summary: string;
  discrepancies: string[];
  confidence_warnings: string[];
  recommended_officer_checks: string[];
  fast_track_eligible?: boolean;
}

export interface ApplicationSummary {
  id: string;
  reference_number: string;
  citizen_id: string;
  service_id: string;
  service_slug: string;
  service_name: string;
  rule_version_used: string;
  status: string;
  form_data: Record<string, unknown>;
  consent_record_id: string | null;
  issued_document_id?: string | null;
  assigned_officer_id?: string | null;
  submitted_by_user_id?: string | null;
  ai_findings: OfficerAIFindings | null;
  submitted_at: string | null;
  decided_at: string | null;
  decision_remarks: string | null;
  created_at: string;
  updated_at: string;
  attachments: ApplicationAttachmentSummary[];
  history: StatusHistoryItem[];
}

export interface OfficerDashboardStats {
  total: number;
  ready_for_review: number;
  under_review: number;
  action_required: number;
  approved: number;
  rejected: number;
}

export interface OfficerWorkspacePayload {
  application: ApplicationSummary;
  citizen_profile: Record<string, unknown> | null;
  latest_eligibility: {
    id: string;
    outcome: 'Eligible' | 'Not Eligible' | 'Undetermined';
    rule_version: string;
    rule_breakdown: RuleBreakdownItem[];
    missing_items: MissingItem[];
    evaluated_at: string;
    is_deterministic_rule: boolean;
  } | null;
  workflow_events: Array<{
    id: string;
    event_type: string;
    status: string;
    attempts: number;
    last_error: string | null;
    created_at: string;
  }>;
}

export interface NotificationSummary {
  id: string;
  title: string;
  message: string;
  type: string;
  reference_id: string | null;
  read_at: string | null;
  created_at: string;
}

export interface AuditLogSummary {
  id: string;
  actor_id: string | null;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AssistantCitation {
  title: string;
  url: string | null;
  source_type: string;
}

export interface AssistantActionChip {
  label: string;
  route: string;
  kind: 'apply' | 'upload' | 'fix_correction' | 'explore' | string;
}

export interface AssistantChatResponse {
  conversation_id: string;
  language: string;
  answer: string;
  citations: AssistantCitation[];
  cannot_verify_notice: string | null;
  preliminary_disclaimer: string;
  suggested_followups: string[];
  suggested_actions: AssistantActionChip[];
  model: string;
  account_slot: string | null;
  fallback_used: boolean;
  created_at: string;
}

export interface AssistantSessionSummary {
  conversation_id: string;
  title: string;
  language: string;
  updated_at: string;
  turns: Array<{
    role: string;
    content: string;
    language: string;
    citations: AssistantCitation[];
    suggested_actions?: AssistantActionChip[];
    created_at: string;
  }>;
}
