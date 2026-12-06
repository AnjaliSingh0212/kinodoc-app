from __future__ import annotations

from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ServiceRuleSummary(BaseModel):
    id: UUID
    version: str
    effective_from: date
    required_documents: list[str]
    required_profile_fields: list[str]
    rules_definition: dict[str, Any]


class ServiceSummary(BaseModel):
    id: UUID
    slug: str
    name: str
    department: str
    category: str
    description: str
    source_url: str | None
    source_verified_at: datetime | None
    is_synthetic_demo: bool
    active_rule: ServiceRuleSummary | None = None


class ServiceListResponse(BaseModel):
    items: list[ServiceSummary]
    total: int


class ServiceRefreshResponse(BaseModel):
    slug: str
    ok: bool
    fallback_used: bool
    source_url: str | None
    source_verified_at: datetime | None
    excerpt: str
    message: str | None = None


class EligibilityCheckRequest(BaseModel):
    service_slug: str
    overrides: dict[str, Any] = Field(default_factory=dict)


class EligibilityCheckResponse(BaseModel):
    id: UUID
    service_slug: str
    service_name: str
    outcome: str
    rule_version: str
    source_url: str | None
    source_verified_at: datetime | None
    summary: str
    rule_breakdown: list[dict[str, Any]]
    missing_items: list[dict[str, str]]
    evaluated_at: datetime
    is_synthetic_demo: bool
    disclaimer: str = (
        "Preliminary deterministic rule check only. Final determination rests with an "
        "authorized government officer."
    )


class MatchedDocumentSuggestion(BaseModel):
    requirement_key: str
    document_id: UUID | None = None
    document_type: str | None = None
    custom_label: str | None = None
    original_filename: str | None = None
    is_officer_verified: bool = False
    verified_by_application_id: UUID | None = None
    review_status: str | None = None
    is_blurry: bool = False
    status: str  # READY | EXPIRED | MISSING


class ServiceReadinessItem(BaseModel):
    service: ServiceSummary
    outcome: str  # Eligible | Not Eligible | Undetermined
    summary: str
    rule_breakdown: list[dict[str, Any]]
    missing_items: list[dict[str, str]]
    matched_documents: list[MatchedDocumentSuggestion]
    prefilled_form: dict[str, Any]
    verified_fields: dict[str, Any] = Field(default_factory=dict)
    ready_to_apply: bool


class ServiceReadinessListResponse(BaseModel):
    items: list[ServiceReadinessItem]
    total: int
