from __future__ import annotations

import re
import tempfile
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from google.antigravity import Agent
from google.antigravity.types import Document as AgyDocument
from google.antigravity.types import Image as AgyImage
from pydantic import BaseModel, Field

from app.agents.config import build_hardened_agent_config
from app.agents.key_pool import get_gemini_key_pool
from app.core.config import get_settings
from app.services.ocr_pipeline import ALLOWED_DOCUMENT_TYPES

CONFIDENCE_REVIEW_THRESHOLD = 0.75


class FieldConfidence(BaseModel):
    person_name: float = Field(default=0.0, ge=0.0, le=1.0)
    date_of_birth: float = Field(default=0.0, ge=0.0, le=1.0)
    gender: float = Field(default=0.0, ge=0.0, le=1.0)
    address: float = Field(default=0.0, ge=0.0, le=1.0)
    annual_income: float = Field(default=0.0, ge=0.0, le=1.0)
    issue_date: float = Field(default=0.0, ge=0.0, le=1.0)
    expiry_date: float = Field(default=0.0, ge=0.0, le=1.0)


class StandardizedDocumentExtraction(BaseModel):
    """Strict structured output schema returned by the Document Agent."""

    document_type: str = Field(
        description=(
            "One of: IDENTITY_PROOF, ADDRESS_PROOF, INCOME_PROOF, AGE_PROOF, "
            "INCOME_CERTIFICATE, DOMICILE_CERTIFICATE, OTHER."
        )
    )
    document_subtype: str | None = Field(
        default=None,
        description="Specific document name e.g. 'Aadhaar Card', 'PAN Card', 'Electricity Bill'.",
    )
    document_type_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    person_name: str | None = None
    date_of_birth: str | None = Field(
        default=None, description="Normalized ISO 8601 date YYYY-MM-DD if present."
    )
    gender: str | None = Field(
        default=None, description="One of: Male, Female, Other, or null if absent."
    )
    address: str | None = None
    state: str | None = None
    district: str | None = None
    pincode: str | None = None
    annual_income: float | None = Field(
        default=None, description="Numeric annual income amount if present."
    )
    currency: str = Field(default="INR", description="ISO currency code, defaulting to INR.")
    issue_date: str | None = Field(
        default=None, description="Normalized ISO 8601 date YYYY-MM-DD if present."
    )
    expiry_date: str | None = Field(
        default=None, description="Normalized ISO 8601 date YYYY-MM-DD if present."
    )
    language: str = Field(default="en", description="BCP-47 language code: en, hi, mr, or other.")
    residency_years: int | None = None
    field_confidences: FieldConfidence = Field(default_factory=FieldConfidence)
    notes: list[str] = Field(default_factory=list)


@dataclass(slots=True)
class DocumentStandardizationResult:
    extracted_data: dict[str, Any]
    normalized_data: dict[str, Any]
    confidence_scores: dict[str, float]
    anomalies: list[str]
    model_metadata: dict[str, Any]


def _parse_iso_date(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip()
    try:
        return date.fromisoformat(cleaned[:10]).isoformat()
    except ValueError:
        return None


def _normalize_currency_amount(
    raw_amount: Any, raw_currency: str | None
) -> tuple[float | None, str]:
    currency = (raw_currency or "INR").strip().upper()
    if len(currency) != 3 or not currency.isalpha():
        currency = "INR"
    if raw_amount is None:
        return None, currency
    if isinstance(raw_amount, (int, float)):
        val = float(raw_amount)
        return (round(val, 2) if val >= 0 else None), currency
    cleaned = re.sub(r"[^\d.]", "", str(raw_amount))
    if not cleaned:
        return None, currency
    try:
        val = float(cleaned)
        return (round(val, 2) if val >= 0 else None), currency
    except ValueError:
        return None, currency


def _normalize_gender(value: str | None) -> str | None:
    if not value:
        return None
    low = value.strip().lower()
    if low in ("m", "male"):
        return "Male"
    if low in ("f", "female"):
        return "Female"
    if low in ("o", "other", "non-binary", "transgender"):
        return "Other"
    return value.strip()[:32]


def _compute_age_from_iso(dob_iso: str | None, ref_today: date) -> int | None:
    if not dob_iso:
        return None
    dob = date.fromisoformat(dob_iso)
    had_birthday = (ref_today.month, ref_today.day) >= (dob.month, dob.day)
    return max(0, ref_today.year - dob.year - (0 if had_birthday else 1))


def normalize_extraction(
    raw_payload: dict[str, Any],
    *,
    requested_document_type: str,
    today: date | None = None,
    image_quality: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, float], list[str]]:
    """Deterministically normalize dates, INR amounts, gender/age, quality cap, and anomalies."""
    parsed = StandardizedDocumentExtraction.model_validate(raw_payload)
    ref_today = today or date.today()
    anomalies: list[str] = list(parsed.notes)

    doc_type = parsed.document_type.strip().upper()
    if doc_type not in ALLOWED_DOCUMENT_TYPES:
        anomalies.append(f"Unrecognized classified document_type '{doc_type}'; defaulted to OTHER.")
        doc_type = "OTHER"

    if (
        requested_document_type not in ("OTHER", "AUTO")
        and doc_type != "OTHER"
        and doc_type != requested_document_type
        and parsed.document_type_confidence >= CONFIDENCE_REVIEW_THRESHOLD
    ):
        anomalies.append(
            f"Uploaded type '{requested_document_type}' differs from detected '{doc_type}'."
        )

    dob_iso = _parse_iso_date(parsed.date_of_birth)
    if parsed.date_of_birth and dob_iso is None:
        anomalies.append(f"Unparseable date_of_birth '{parsed.date_of_birth}' flagged for review.")

    issue_iso = _parse_iso_date(parsed.issue_date)
    if parsed.issue_date and issue_iso is None:
        anomalies.append(f"Unparseable issue_date '{parsed.issue_date}' flagged for review.")

    expiry_iso = _parse_iso_date(parsed.expiry_date)
    if parsed.expiry_date and expiry_iso is None:
        anomalies.append(f"Unparseable expiry_date '{parsed.expiry_date}' flagged for review.")
    elif expiry_iso is not None and date.fromisoformat(expiry_iso) < ref_today:
        anomalies.append(f"Document expired on {expiry_iso}.")

    amount, currency = _normalize_currency_amount(parsed.annual_income, parsed.currency)
    if parsed.annual_income is not None and amount is None:
        anomalies.append("Negative or invalid annual_income value flagged for review.")

    lang = parsed.language.strip().lower()[:5] or "en"
    conf_dict = {
        "document_type": round(parsed.document_type_confidence, 3),
        **{k: round(v, 3) for k, v in parsed.field_confidences.model_dump().items()},
    }

    # Cap confidence when deterministic blur/contrast guard flags scan degradation.
    if image_quality and (image_quality.get("is_blurry") or image_quality.get("is_low_contrast")):
        for key in list(conf_dict.keys()):
            if conf_dict[key] > 0.68:
                conf_dict[key] = 0.68
        anomalies.append(
            "Low image sharpness or contrast detected; confirm extracted dates "
            "and amounts carefully."
        )

    normalized = {
        "document_type": doc_type,
        "document_subtype": (
            parsed.document_subtype.strip()[:80] if parsed.document_subtype else None
        ),
        "person_name": parsed.person_name.strip() if parsed.person_name else None,
        "date_of_birth": dob_iso,
        "computed_age": _compute_age_from_iso(dob_iso, ref_today),
        "gender": _normalize_gender(parsed.gender),
        "address": parsed.address.strip() if parsed.address else None,
        "state": parsed.state.strip() if parsed.state else None,
        "district": parsed.district.strip() if parsed.district else None,
        "pincode": parsed.pincode.strip() if parsed.pincode else None,
        "annual_income_inr": amount,
        "currency": currency,
        "issue_date": issue_iso,
        "expiry_date": expiry_iso,
        "language": lang,
        "residency_years": parsed.residency_years,
    }

    # Flag low-confidence populated fields (FR-022, FR-050)
    field_map = {
        "person_name": normalized["person_name"],
        "date_of_birth": normalized["date_of_birth"],
        "gender": normalized["gender"],
        "address": normalized["address"],
        "annual_income": normalized["annual_income_inr"],
        "issue_date": normalized["issue_date"],
        "expiry_date": normalized["expiry_date"],
    }
    for fname, fval in field_map.items():
        if fval is not None and conf_dict.get(fname, 0.0) < CONFIDENCE_REVIEW_THRESHOLD:
            anomalies.append(
                f"Low confidence ({conf_dict.get(fname, 0.0):.2f}) on field '{fname}'."
            )

    if not any([normalized["person_name"], normalized["annual_income_inr"], normalized["address"]]):
        anomalies.append("No core identity, address, or income fields could be extracted.")

    return normalized, conf_dict, anomalies


DOCUMENT_SYSTEM_INSTRUCTIONS = """
You are Kinodoc's Document Standardization Agent.
Extract factual fields ONLY from the provided document file and raw OCR text.
Rules:
1. NEVER invent, guess, or extrapolate missing values. Leave absent or unreadable fields as null.
2. Normalize dates to ISO 8601 (YYYY-MM-DD) when complete day/month/year is visible.
3. Return numeric annual_income with explicit currency (default INR).
4. Provide realistic confidence scores (0.0 to 1.0); use < 0.70 when blurry or ambiguous.
5. Add a brief note in `notes` for unreadable regions, expiry warnings, or partial matches.
6. Do NOT make any eligibility or authenticity claims.
""".strip()


async def run_document_standardization(
    *,
    file_bytes: bytes,
    mime_type: str,
    extension: str,
    raw_text: str | None,
    requested_document_type: str,
    image_quality: dict[str, Any] | None = None,
) -> DocumentStandardizationResult:
    """Run gemini-3.1-flash-lite multimodal extraction via Antigravity SDK with 3-key failover."""
    settings = get_settings()
    pool = get_gemini_key_pool()

    prompt_text = (
        f"Requested document_type hint: {requested_document_type}\n"
        f"Raw OCR/PDF text (may be empty for scanned images):\n"
        f"{(raw_text or '')[:8000]}\n\n"
        "Inspect the attached document and return the standardized JSON matching the schema."
    )

    candidate_models = tuple(dict.fromkeys([settings.extraction_model, settings.copilot_model]))
    last_exc: Exception | None = None

    for model_name in candidate_models:
        async def _invoke(
            api_key: str, account_slot: str, target_model: str = model_name
        ) -> DocumentStandardizationResult:
            with tempfile.NamedTemporaryFile(suffix=f".{extension}", delete=False) as tmp:
                tmp.write(file_bytes)
                tmp_path = Path(tmp.name)

            try:
                media = (
                    AgyDocument.from_file(tmp_path)
                    if mime_type == "application/pdf"
                    else AgyImage.from_file(tmp_path)
                )
                config = build_hardened_agent_config(
                    model=target_model,
                    api_key=api_key,
                    system_instructions=DOCUMENT_SYSTEM_INSTRUCTIONS,
                    response_schema=StandardizedDocumentExtraction,
                )
                async with Agent(config) as agent:
                    response = await agent.chat([prompt_text, media])
                    structured = await response.structured_output()
                    if not isinstance(structured, dict):
                        raise ValueError(
                            "Document agent returned empty or non-dict structured output."
                        )

                    normalized, confidences, anomalies = normalize_extraction(
                        structured,
                        requested_document_type=requested_document_type,
                        image_quality=image_quality,
                    )
                    return DocumentStandardizationResult(
                        extracted_data=structured,
                        normalized_data=normalized,
                        confidence_scores=confidences,
                        anomalies=anomalies,
                        model_metadata={
                            "model": target_model,
                            "account_slot": account_slot,
                        },
                    )
            finally:
                tmp_path.unlink(missing_ok=True)

        try:
            return await pool.execute_with_failover("extraction", _invoke)
        except Exception as exc:
            last_exc = exc

    assert last_exc is not None
    raise last_exc
