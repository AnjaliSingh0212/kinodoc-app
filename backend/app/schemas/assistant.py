from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class AssistantCitation(BaseModel):
    title: str
    url: str | None = None
    source_type: str = "configured_catalog"  # configured_catalog | olostep | citizen_context


class AssistantActionChip(BaseModel):
    label: str
    route: str
    kind: str = "explore"  # apply | upload | fix_correction | explore


class AssistantChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    language: str = Field(default="en", pattern="^(en|hi|mr)$")
    conversation_id: str | None = Field(default=None, max_length=128)
    current_route: str | None = Field(default=None, max_length=256)
    active_service_slug: str | None = Field(default=None, max_length=128)
    active_application_id: str | None = Field(default=None, max_length=128)


class AssistantStructuredOutput(BaseModel):
    answer: str
    citations: list[AssistantCitation] = Field(default_factory=list)
    cannot_verify_notice: str | None = None
    preliminary_disclaimer: str = (
        "This guidance is informational only and does not constitute an official "
        "government eligibility verdict or approval."
    )
    suggested_followups: list[str] = Field(default_factory=list)
    suggested_actions: list[AssistantActionChip] = Field(default_factory=list)


class AssistantChatResponse(BaseModel):
    conversation_id: str
    language: str
    answer: str
    citations: list[AssistantCitation]
    cannot_verify_notice: str | None
    preliminary_disclaimer: str
    suggested_followups: list[str]
    suggested_actions: list[AssistantActionChip] = Field(default_factory=list)
    model: str
    account_slot: str | None
    fallback_used: bool
    created_at: datetime


class AssistantTurnRecord(BaseModel):
    role: str  # user | assistant
    content: str
    language: str
    citations: list[AssistantCitation] = Field(default_factory=list)
    suggested_actions: list[AssistantActionChip] = Field(default_factory=list)
    created_at: datetime


class AssistantSessionSummary(BaseModel):
    conversation_id: str
    title: str
    language: str
    updated_at: datetime
    turns: list[AssistantTurnRecord] = Field(default_factory=list)
