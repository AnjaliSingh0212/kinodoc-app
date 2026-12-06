from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field, field_validator


class CitizenRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    phone: str | None = Field(default=None, max_length=32)
    full_name: str | None = Field(default=None, max_length=200)
    preferred_language: str = Field(default="en", pattern="^(en|hi|mr)$")
    accepted_terms: bool

    @field_validator("accepted_terms")
    @classmethod
    def terms_must_be_accepted(cls, v: bool) -> bool:
        if not v:
            raise ValueError("Terms and initial consent must be accepted to register.")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class OfficerSummary(BaseModel):
    id: UUID
    full_name: str
    department: str
    badge_code: str


class KendraOperatorSummary(BaseModel):
    id: UUID
    full_name: str
    centre_name: str
    csc_code: str
    district: str
    state: str


class UserSummary(BaseModel):
    id: UUID
    email: EmailStr
    phone: str | None
    role: str
    is_active: bool
    created_at: datetime
    citizen_id: UUID | None = None
    officer: OfficerSummary | None = None
    kendra_operator: KendraOperatorSummary | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: UserSummary
