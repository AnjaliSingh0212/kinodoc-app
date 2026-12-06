from __future__ import annotations

import logging

from fastapi import HTTPException, status

state_logger = logging.getLogger("kinodoc.state")


class InvalidStateTransitionError(HTTPException):
    """Raised when an entity attempts an illegal state transition."""

    def __init__(self, machine_name: str, current: str, target: str) -> None:
        super().__init__(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot transition {machine_name} from '{current}' to '{target}'.",
        )


class StateMachine:
    """Explicit finite-state transition validator with structured CLI state logging."""

    def __init__(self, name: str, transitions: dict[str, set[str]]) -> None:
        self.name = name
        self.transitions = transitions

    def assert_valid(self, current: str, target: str) -> None:
        allowed = self.transitions.get(current, set())
        if target not in allowed:
            state_logger.warning(
                "[STATE_DENIED] machine=%s from=%s to=%s",
                self.name,
                current,
                target,
            )
            raise InvalidStateTransitionError(self.name, current, target)

    def transition(
        self,
        *,
        entity_id: str,
        current: str,
        target: str,
        note: str | None = None,
    ) -> str:
        self.assert_valid(current, target)
        state_logger.info(
            "[STATE] machine=%s id=%s %s -> %s%s",
            self.name,
            entity_id,
            current,
            target,
            f" ({note})" if note else "",
        )
        return target


# 1. Application Lifecycle (explicit)
APPLICATION_SM = StateMachine(
    "application",
    {
        "Draft": {"Submitted"},
        "Submitted": {"Processing", "Ready for Review", "Action Required"},
        "Processing": {"Ready for Review", "Action Required"},
        "Action Required": {"Submitted", "Ready for Review"},
        "Ready for Review": {"Under Review", "Action Required", "Approved", "Rejected"},
        "Under Review": {"Action Required", "Approved", "Rejected"},
        "Approved": set(),
        "Rejected": set(),
    },
)

# 2. Document Processing Pipeline (formalized from implicit assignments)
DOCUMENT_PROCESSING_SM = StateMachine(
    "document_processing",
    {
        "UPLOADED": {"PROCESSING", "FAILED"},
        "PROCESSING": {"OCR_COMPLETED", "COMPLETED", "AI_FAILED", "FAILED"},
        "OCR_COMPLETED": {"PROCESSING", "COMPLETED", "AI_FAILED"},
        "COMPLETED": {"PROCESSING"},
        "AI_FAILED": {"PROCESSING", "COMPLETED"},
        "FAILED": {"PROCESSING"},
    },
)

# 3. Document Extraction Citizen Review (formalized from implicit assignments)
EXTRACTION_REVIEW_SM = StateMachine(
    "extraction_review",
    {
        "PENDING": {"PENDING", "CONFIRMED", "CORRECTED"},
        "CONFIRMED": {"PENDING", "CONFIRMED", "CORRECTED"},
        "CORRECTED": {"PENDING", "CONFIRMED", "CORRECTED"},
    },
)

# 4. n8n Workflow Event Delivery (formalized from implicit assignments)
WORKFLOW_EVENT_SM = StateMachine(
    "workflow_event",
    {
        "PENDING": {"DELIVERED", "FAILED"},
        "FAILED": {"PENDING", "DELIVERED", "FAILED"},
        "DELIVERED": set(),
    },
)

# 5. Citizen Consent Record Lifecycle (formalized)
CONSENT_SM = StateMachine(
    "consent_record",
    {
        "ACTIVE": {"REVOKED"},
        "REVOKED": set(),
    },
)

# 6. Gemini Multi-Account Key Slot Circuit Breaker (formalized)
KEY_SLOT_SM = StateMachine(
    "gemini_key_slot",
    {
        "HEALTHY": {"HEALTHY", "COOLING_DOWN"},
        "COOLING_DOWN": {"HEALTHY", "COOLING_DOWN"},
    },
)
