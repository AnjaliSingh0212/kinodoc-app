from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class DocumentExtractionSummary(BaseModel):
    id: UUID
    raw_text: str | None
    extracted_data: dict
    normalized_data: dict
    confidence_scores: dict
    anomalies: list
    review_status: str
    reviewed_at: datetime | None
    model_metadata: dict
    updated_at: datetime


class DocumentSummary(BaseModel):
    id: UUID
    citizen_id: UUID
    document_type: str
    document_subtype: str | None = None
    custom_label: str | None = None
    original_filename: str
    mime_type: str
    size_bytes: int
    sha256_hash: str
    processing_status: str
    processing_error: str | None
    duplicate_of_document_id: UUID | None
    verified_by_application_id: UUID | None = None
    verified_at: datetime | None = None
    created_at: datetime
    extraction: DocumentExtractionSummary | None = None


class DocumentUploadResponse(BaseModel):
    document: DocumentSummary
    duplicate_warning: bool
    duplicate_notice: str | None = None
    profile_diff: dict[str, dict[str, Any]] = Field(default_factory=dict)
    integrity_notice: str = (
        "SHA-256 verifies exact file bytes only; it does not certify document authenticity."
    )


class DocumentListResponse(BaseModel):
    items: list[DocumentSummary]
    total: int


class ExtractionReviewRequest(BaseModel):
    normalized_data: dict
    is_corrected: bool = False
    document_type: str | None = None
    custom_label: str | None = Field(default=None, max_length=120)
