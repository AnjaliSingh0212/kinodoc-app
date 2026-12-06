from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from typing import Any

from google.antigravity import Agent
from pydantic import BaseModel, Field

from app.agents.config import build_hardened_agent_config
from app.agents.key_pool import get_gemini_key_pool
from app.core.config import get_settings

logger = logging.getLogger(__name__)


class OfficerCopilotOutput(BaseModel):
    """Structured preliminary findings produced by gemini-3.5-flash-lite for officer review."""

    risk_level: str = Field(description="One of: LOW, MEDIUM, HIGH")
    executive_summary: str = Field(
        description="Concise 2-3 sentence summary of application completeness and consistency."
    )
    discrepancies: list[str] = Field(default_factory=list)
    confidence_warnings: list[str] = Field(default_factory=list)
    recommended_officer_checks: list[str] = Field(default_factory=list)


COPILOT_SYSTEM_INSTRUCTIONS = """
You are Kinodoc's Officer Review Co-Pilot.
Summarize document consistency, missing/expired items, and confidence warnings for an authorized
government officer.
Rules:
1. NEVER approve or reject an application or claim an application is legally valid.
2. Treat similar names or partial matches cautiously; never state they prove identity.
3. Base findings strictly on the provided form_data, deterministic discrepancies, and document
   extractions.
""".strip()


def compute_deterministic_discrepancies(
    *,
    form_data: dict[str, Any],
    attached_docs: list[dict[str, Any]],
) -> tuple[list[str], list[str]]:
    """Compare citizen form_data with extracted document fields without AI."""
    discrepancies: list[str] = []
    warnings: list[str] = []

    form_name = str(form_data.get("full_name") or "").strip().lower()
    form_income = form_data.get("annual_income_inr")

    for doc in attached_docs:
        fname = doc.get("original_filename", "document")
        ext = doc.get("extraction") or {}
        norm = ext.get("normalized_data") or {}
        anomalies = ext.get("anomalies") or []
        for a in anomalies:
            warnings.append(f"[{fname}] {a}")

        doc_name = str(norm.get("person_name") or "").strip().lower()
        if form_name and doc_name and form_name != doc_name:
            discrepancies.append(
                f"Name mismatch on {fname}: form '{form_data.get('full_name')}' vs "
                f"extracted '{norm.get('person_name')}'."
            )

        doc_income = norm.get("annual_income_inr")
        if form_income is not None and doc_income is not None:
            try:
                if abs(float(form_income) - float(doc_income)) > 1.0:
                    discrepancies.append(
                        f"Annual income mismatch on {fname}: form INR {form_income} vs "
                        f"extracted INR {doc_income}."
                    )
            except (TypeError, ValueError):
                pass

    return discrepancies, warnings


async def run_officer_copilot(
    *,
    service_name: str,
    reference_number: str,
    form_data: dict[str, Any],
    attached_docs: list[dict[str, Any]],
    eligibility_summary: dict[str, Any] | None,
) -> dict[str, Any]:
    """Run gemini-3.5-flash-lite Officer Co-Pilot with deterministic discrepancy grounding."""
    det_discrepancies, det_warnings = compute_deterministic_discrepancies(
        form_data=form_data,
        attached_docs=attached_docs,
    )
    settings = get_settings()
    pool = get_gemini_key_pool()

    base_payload: dict[str, Any] = {
        "is_preliminary_ai": True,
        "notice": "Preliminary AI findings for officer review only — not an official decision.",
        "generated_at": datetime.now(UTC).isoformat(),
    }

    if not pool.size:
        risk = "HIGH" if det_discrepancies else ("MEDIUM" if det_warnings else "LOW")
        return {
            **base_payload,
            "model": "deterministic-fallback",
            "account_slot": None,
            "fallback_used": True,
            "risk_level": risk,
            "executive_summary": (
                f"Deterministic cross-check completed for {reference_number} ({service_name}). "
                f"Found {len(det_discrepancies)} field discrepancy(ies) and "
                f"{len(det_warnings)} document warning(s)."
            ),
            "discrepancies": det_discrepancies,
            "confidence_warnings": det_warnings,
            "recommended_officer_checks": [
                "Inspect original uploaded files against normalized fields.",
                "Verify deterministic eligibility breakdown before recording decision.",
            ],
        }

    prompt = (
        f"Service: {service_name}\n"
        f"Reference: {reference_number}\n"
        f"Form Data: {json.dumps(form_data, default=str)[:3000]}\n"
        f"Deterministic Discrepancies: {json.dumps(det_discrepancies)}\n"
        f"Document Warnings: {json.dumps(det_warnings)}\n"
        f"Deterministic Eligibility: {json.dumps(eligibility_summary or {}, default=str)[:2000]}\n"
        f"Attached Documents: {json.dumps(attached_docs, default=str)[:4000]}\n"
        "Return structured OfficerCopilotOutput JSON."
    )

    async def _invoke(api_key: str, account_slot: str) -> dict[str, Any]:
        config = build_hardened_agent_config(
            model=settings.copilot_model,
            api_key=api_key,
            system_instructions=COPILOT_SYSTEM_INSTRUCTIONS,
            response_schema=OfficerCopilotOutput,
        )
        async with Agent(config) as agent:
            resp = await agent.chat(prompt)
            data = await resp.structured_output()
            if not isinstance(data, dict):
                raise ValueError("Officer Co-Pilot returned non-dict structured output.")
            validated = OfficerCopilotOutput.model_validate(data)
            merged_discrepancies = list(
                dict.fromkeys([*det_discrepancies, *validated.discrepancies])
            )
            merged_warnings = list(dict.fromkeys([*det_warnings, *validated.confidence_warnings]))
            return {
                **base_payload,
                "model": settings.copilot_model,
                "account_slot": account_slot,
                "fallback_used": False,
                "risk_level": validated.risk_level.upper(),
                "executive_summary": validated.executive_summary,
                "discrepancies": merged_discrepancies,
                "confidence_warnings": merged_warnings,
                "recommended_officer_checks": validated.recommended_officer_checks,
            }

    try:
        return await pool.execute_with_failover("copilot", _invoke)
    except Exception as exc:
        logger.warning(
            "Officer Co-Pilot fell back to deterministic summary: %s", type(exc).__name__
        )
        risk = "HIGH" if det_discrepancies else ("MEDIUM" if det_warnings else "LOW")
        return {
            **base_payload,
            "model": "deterministic-fallback",
            "account_slot": None,
            "fallback_used": True,
            "risk_level": risk,
            "executive_summary": (
                f"AI Co-Pilot temporarily unavailable; deterministic cross-check for "
                f"{reference_number} found {len(det_discrepancies)} discrepancy(ies)."
            ),
            "discrepancies": det_discrepancies,
            "confidence_warnings": det_warnings,
            "recommended_officer_checks": [
                "Inspect original uploaded files against normalized fields.",
            ],
        }
