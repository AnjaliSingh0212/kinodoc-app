from __future__ import annotations

from datetime import UTC, datetime
from secrets import token_hex
from typing import Any

from app.core.state_machine import APPLICATION_SM
from app.models import Application, Document, ServiceRule
from app.services.eligibility import DOCUMENT_EQUIVALENTS, _document_is_expired

VALID_STATUS_TRANSITIONS = APPLICATION_SM.transitions


def generate_reference_number(now: datetime | None = None) -> str:
    year = (now or datetime.now(UTC)).year
    return f"KND-{year}-{token_hex(3).upper()}"


def assert_valid_transition(current_status: str, target_status: str) -> None:
    APPLICATION_SM.assert_valid(current_status, target_status)


def validate_submission_completeness(
    *,
    rule: ServiceRule,
    form_data: dict[str, Any],
    attached_docs_by_req: dict[str, Document],
) -> list[dict[str, str]]:
    """Verify mandatory profile/form fields and required document attachments (FR-038)."""
    missing: list[dict[str, str]] = []
    for field_key in rule.required_profile_fields_json or []:
        val = form_data.get(field_key)
        if val is None or str(val).strip() == "":
            missing.append(
                {
                    "kind": "form_field",
                    "key": field_key,
                    "reason": f"Mandatory field '{field_key}' is missing.",
                }
            )

    for req_key in rule.required_documents_json or []:
        doc = attached_docs_by_req.get(req_key)
        if doc is None:
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": f"Mandatory document '{req_key}' must be attached.",
                }
            )
            continue
        accepted = DOCUMENT_EQUIVALENTS.get(req_key, {req_key})
        if doc.document_type not in accepted:
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": (
                        f"Attached document type '{doc.document_type}' does not satisfy "
                        f"'{req_key}'."
                    ),
                }
            )
            continue
        if _document_is_expired(doc, datetime.now(UTC).date()):
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": f"Attached document for '{req_key}' is expired.",
                }
            )
            continue
        if doc.processing_status in ("UPLOADED", "PROCESSING", "FAILED"):
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": (
                        f"Attached document for '{req_key}' is not ready "
                        f"(status: {doc.processing_status})."
                    ),
                }
            )
            continue
        if doc.extraction is None or doc.extraction.review_status == "PENDING":
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": (
                        f"Please review and confirm extracted details for '{req_key}' "
                        "before submitting."
                    ),
                }
            )
            continue
        img_quality = (doc.extraction.model_metadata_json or {}).get("image_quality") or {}
        if img_quality.get("is_blurry") and doc.extraction.review_status != "CORRECTED":
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": (
                        f"Blurry scan detected on '{req_key}'; verify and correct extracted "
                        "fields or upload a clearer photo before submitting."
                    ),
                }
            )
            continue
        if (
            doc.processing_status == "AI_FAILED"
            and not (doc.extraction.raw_text or "").strip()
            and doc.extraction.review_status != "CORRECTED"
        ):
            missing.append(
                {
                    "kind": "document",
                    "key": req_key,
                    "reason": (
                        f"AI extraction failed on '{req_key}' with no readable OCR text; "
                        "enter details manually or re-upload before submitting."
                    ),
                }
            )
            continue
    return missing


def build_prefill_form_data(profile_dict: dict[str, Any]) -> dict[str, Any]:
    """Return clean JSON-serializable prefill data from a verified CitizenProfile."""
    out: dict[str, Any] = {}
    for key, val in profile_dict.items():
        if val is None:
            continue
        if hasattr(val, "isoformat"):
            out[key] = val.isoformat()
        else:
            out[key] = val
    return out


def apply_status_transition(
    application: Application,
    *,
    target_status: str,
) -> str:
    prev = application.status
    APPLICATION_SM.transition(
        entity_id=application.reference_number,
        current=prev,
        target=target_status,
    )
    application.status = target_status
    return prev
