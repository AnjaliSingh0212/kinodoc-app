from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, max_length=200)
    date_of_birth: date | None = None
    gender: str | None = Field(default=None, max_length=32)
    annual_income_inr: Decimal | None = Field(default=None, ge=0)
    state: str | None = Field(default=None, max_length=100)
    district: str | None = Field(default=None, max_length=100)
    address_line: str | None = None
    pincode: str | None = Field(default=None, max_length=12)
    residency_years: int | None = Field(default=None, ge=0, le=120)
    preferred_language: str | None = Field(default=None, pattern="^(en|hi|mr)$")
    avatar_url: str | None = Field(default=None, max_length=350000)
    accept_terms: bool | None = None


class ApplyExtractionRequest(BaseModel):
    fields: list[str] | None = Field(
        default=None,
        description="Optional subset of profile fields to apply; defaults to all available.",
    )
    overrides: dict[str, Any] | None = Field(
        default=None,
        description="Optional inline user edits from the 1-tap confirmation sheet.",
    )
    confirm_document: bool = Field(
        default=False,
        description="Confirm/correct PENDING extraction atomically while applying to profile.",
    )
    document_type: str | None = None
    custom_label: str | None = Field(default=None, max_length=120)


class ConsentCreateRequest(BaseModel):
    scope: str = Field(pattern="^(account_terms|profile_reuse)$")
    consent_text: str = Field(min_length=10, max_length=1000)
    application_id: UUID | None = None


class ConsentSummary(BaseModel):
    id: UUID
    scope: str
    application_id: UUID | None
    consent_text: str
    granted_at: datetime
    revoked_at: datetime | None
    channel: str


class CitizenProfileResponse(BaseModel):
    id: UUID
    citizen_id: UUID
    full_name: str | None
    date_of_birth: date | None
    computed_age: int | None = None
    gender: str | None
    annual_income_inr: float | None
    state: str | None
    district: str | None
    address_line: str | None
    pincode: str | None
    residency_years: int | None
    preferred_language: str
    avatar_url: str | None = None
    terms_accepted: bool = True
    terms_accepted_at: datetime | None = None
    completeness_percent: int
    missing_fields: list[str]
    verified_facts: dict[str, Any] = Field(default_factory=dict)
    consents: list[ConsentSummary]
    updated_at: datetime
