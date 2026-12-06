from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.document import DocumentSummary


class AttachmentInput(BaseModel):
    requirement_key: str = Field(min_length=2, max_length=64)
    document_id: UUID


class ApplicationCreateRequest(BaseModel):
    service_slug: str
    prefill_from_profile: bool = True
    consent_confirmed: bool = False
    consent_text: str = (
        "I consent to reuse my Kinodoc profile and selected vault documents for this application."
    )
    form_data: dict[str, Any] = Field(default_factory=dict)
    attachments: list[AttachmentInput] = Field(default_factory=list)


class ApplicationUpdateRequest(BaseModel):
    form_data: dict[str, Any] | None = None
    attachments: list[AttachmentInput] | None = None


class CorrectionResponseRequest(BaseModel):
    form_data: dict[str, Any] = Field(default_factory=dict)
    attachments: list[AttachmentInput] | None = None
    citizen_note: str | None = Field(default=None, max_length=1000)


class ApplicationAttachmentSummary(BaseModel):
    id: UUID
    requirement_key: str
    document_id: UUID
    attached_at: datetime
    document: DocumentSummary | None = None


class StatusHistoryItem(BaseModel):
    id: UUID
    from_status: str | None
    to_status: str
    actor_id: UUID | None
    note: str | None
    created_at: datetime


class ApplicationSummary(BaseModel):
    id: UUID
    reference_number: str
    citizen_id: UUID
    service_id: UUID
    service_slug: str
    service_name: str
    rule_version_used: str
    status: str
    form_data: dict[str, Any]
    consent_record_id: UUID | None
    issued_document_id: UUID | None = None
    assigned_officer_id: UUID | None = None
    submitted_by_user_id: UUID | None = None
    ai_findings: dict[str, Any] | None
    submitted_at: datetime | None
    decided_at: datetime | None
    decision_remarks: str | None
    created_at: datetime
    updated_at: datetime
    attachments: list[ApplicationAttachmentSummary] = Field(default_factory=list)
    history: list[StatusHistoryItem] = Field(default_factory=list)


class ApplicationListResponse(BaseModel):
    items: list[ApplicationSummary]
    total: int


class OfficerCorrectionRequest(BaseModel):
    remarks: str = Field(min_length=5, max_length=2000)


class OfficerDecisionRequest(BaseModel):
    decision: str = Field(pattern="^(Approved|Rejected)$")
    remarks: str = Field(default="", max_length=2000)


class OfficerDashboardStats(BaseModel):
    total: int
    ready_for_review: int
    under_review: int
    action_required: int
    approved: int
    rejected: int


class GreenLaneBatchResponse(BaseModel):
    approved_count: int
    reference_numbers: list[str]
    issued_certificate_ids: list[UUID]


class NotificationSummary(BaseModel):
    id: UUID
    title: str
    message: str
    type: str
    reference_id: str | None
    read_at: datetime | None
    created_at: datetime


class AuditLogSummary(BaseModel):
    id: UUID
    actor_id: UUID | None
    actor_role: str
    action: str
    resource_type: str
    resource_id: str
    metadata: dict[str, Any]
    created_at: datetime
