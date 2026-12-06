from __future__ import annotations

from datetime import date
from pathlib import Path

import pymupdf
import pytest
from google.antigravity import types
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.config import build_hardened_agent_config, validate_allowed_model
from app.agents.document_agent import (
    DocumentStandardizationResult,
    normalize_extraction,
)
from app.agents.key_pool import GeminiKeyPool
from app.core.config import get_settings
from app.db.seed import seed_database
from app.services.storage import get_storage_backend


def _make_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["access_token"]


def test_allowed_models_and_hardened_agent_config() -> None:
    assert validate_allowed_model("gemini-3.1-flash-lite") == "gemini-3.1-flash-lite"
    assert validate_allowed_model("gemini-3.5-flash-lite") == "gemini-3.5-flash-lite"

    with pytest.raises(ValueError, match="not permitted"):
        validate_allowed_model("gemini-4-hydrogen")

    def sample_tool(query: str) -> str:
        """Sample safe domain tool."""
        return query

    cfg = build_hardened_agent_config(
        model="gemini-3.5-flash-lite",
        api_key="test-key",
        system_instructions="Guide citizen safely.",
        tools=[sample_tool],
    )
    assert cfg.model == "gemini-3.5-flash-lite"
    assert types.BuiltinTools.RUN_COMMAND in cfg.capabilities.disabled_tools
    assert types.BuiltinTools.VIEW_FILE in cfg.capabilities.disabled_tools
    assert types.BuiltinTools.CREATE_FILE in cfg.capabilities.disabled_tools
    assert types.BuiltinTools.SEARCH_WEB in cfg.capabilities.disabled_tools
    assert cfg.capabilities.enable_subagents is False


@pytest.mark.asyncio
async def test_multi_account_key_pool_routing_and_429_failover() -> None:
    pool = GeminiKeyPool(["key-acct-1", "key-acct-2", "key-acct-3"])
    assert [s.label for s in pool.ordered_slots("extraction")] == [
        "account_1",
        "account_2",
        "account_3",
    ]
    assert [s.label for s in pool.ordered_slots("assistant")] == [
        "account_2",
        "account_3",
        "account_1",
    ]
    assert [s.label for s in pool.ordered_slots("copilot")] == [
        "account_3",
        "account_1",
        "account_2",
    ]

    attempted: list[str] = []

    async def _flaky(api_key: str, slot_label: str) -> str:
        attempted.append(f"{slot_label}:{api_key}")
        if slot_label == "account_1":
            raise RuntimeError("429 RESOURCE_EXHAUSTED quota exceeded")
        return f"ok-{slot_label}"

    res = await pool.execute_with_failover("extraction", _flaky)
    assert res == "ok-account_2"
    assert attempted == ["account_1:key-acct-1", "account_2:key-acct-2"]
    # account_1 should now be cooled down behind account_2 and account_3
    assert pool.ordered_slots("extraction")[0].label == "account_2"


def test_normalize_extraction_flags_low_confidence_and_expiry() -> None:
    raw = {
        "document_type": "income_certificate",
        "document_type_confidence": 0.92,
        "person_name": "Rohan Kulkarni",
        "date_of_birth": "1995-08-20",
        "address": "12 Civic Road, Nashik",
        "state": "Maharashtra",
        "district": "Nashik",
        "pincode": "422001",
        "annual_income": "185000",
        "currency": "inr",
        "issue_date": "2024-01-01",
        "expiry_date": "2025-01-01",
        "language": "mr",
        "residency_years": 18,
        "field_confidences": {
            "person_name": 0.95,
            "date_of_birth": 0.55,
            "address": 0.88,
            "annual_income": 0.91,
            "issue_date": 0.90,
            "expiry_date": 0.89,
        },
        "notes": [],
    }
    norm, conf, anomalies = normalize_extraction(
        raw,
        requested_document_type="INCOME_CERTIFICATE",
        today=date(2026, 12, 2),
    )
    assert norm["document_type"] == "INCOME_CERTIFICATE"
    assert norm["currency"] == "INR"
    assert norm["annual_income_inr"] == 185000.0
    assert conf["date_of_birth"] == 0.55
    assert any("expired on 2025-01-01" in a for a in anomalies)
    assert any("Low confidence (0.55) on field 'date_of_birth'" in a for a in anomalies)


@pytest.mark.asyncio
async def test_upload_review_confirm_apply_to_profile_and_reprocess(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault3"))
    monkeypatch.setenv("GEMINI_KEY_1", "dummy-key-1")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    token = await _login(client, "rohan.demo@demo.kinodoc.in", "DemoCitizen@123")

    async def _mock_ai(**_kwargs) -> DocumentStandardizationResult:
        return DocumentStandardizationResult(
            extracted_data={"person_name": "Rohan Kulkarni", "annual_income": 180000},
            normalized_data={
                "document_type": "INCOME_CERTIFICATE",
                "person_name": "Rohan Kulkarni",
                "date_of_birth": "1994-07-10",
                "address": "18 Sample Lane, Nashik",
                "state": "Maharashtra",
                "district": "Nashik",
                "pincode": "422001",
                "annual_income_inr": 180000.0,
                "currency": "INR",
                "issue_date": "2026-02-01",
                "expiry_date": "2027-02-01",
                "language": "mr",
                "residency_years": 20,
            },
            confidence_scores={"person_name": 0.94, "annual_income": 0.91},
            anomalies=[],
            model_metadata={"model": "gemini-3.1-flash-lite", "account_slot": "account_1"},
        )

    monkeypatch.setattr("app.api.v1.documents.run_document_standardization", _mock_ai)

    up = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={"file": ("rohan_income.pdf", _make_pdf("Income INR 180000"), "application/pdf")},
    )
    assert up.status_code == 201
    doc = up.json()["document"]
    assert doc["processing_status"] == "COMPLETED"
    assert doc["extraction"]["review_status"] == "PENDING"
    assert doc["extraction"]["model_metadata"]["model"] == "gemini-3.1-flash-lite"

    # Cannot apply unconfirmed extraction to profile (NFR-021)
    unconfirmed_apply = await client.post(
        f"/api/v1/profile/apply-extraction/{doc['id']}",
        headers={"Authorization": f"Bearer {token}"},
        json={},
    )
    assert unconfirmed_apply.status_code == 409

    # Citizen reviews and corrects annual_income_inr
    updated_norm = dict(doc["extraction"]["normalized_data"])
    updated_norm["annual_income_inr"] = 175000.0
    review = await client.patch(
        f"/api/v1/documents/{doc['id']}/extraction",
        headers={"Authorization": f"Bearer {token}"},
        json={"normalized_data": updated_norm, "is_corrected": True},
    )
    assert review.status_code == 200
    assert review.json()["extraction"]["review_status"] == "CORRECTED"

    # Apply confirmed extraction to profile -> completeness becomes 100%
    applied = await client.post(
        f"/api/v1/profile/apply-extraction/{doc['id']}",
        headers={"Authorization": f"Bearer {token}"},
        json={},
    )
    assert applied.status_code == 200
    prof = applied.json()
    assert prof["annual_income_inr"] == 175000.0
    assert prof["completeness_percent"] == 100

    # Record profile reuse consent (FR-012)
    consent = await client.post(
        "/api/v1/profile/consents",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "scope": "profile_reuse",
            "consent_text": "I consent to reuse my verified profile for an application.",
        },
    )
    assert consent.status_code == 201
    assert consent.json()["scope"] == "profile_reuse"

    # Test AI failure + retry via /reprocess (NFR-005, NFR-006)
    async def _fail_ai(**_kwargs):
        raise RuntimeError("Upstream 503")

    monkeypatch.setattr("app.api.v1.documents.run_document_standardization", _fail_ai)
    reproc_fail = await client.post(
        f"/api/v1/documents/{doc['id']}/reprocess",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert reproc_fail.status_code == 200
    assert reproc_fail.json()["processing_status"] == "AI_FAILED"

    monkeypatch.setattr("app.api.v1.documents.run_document_standardization", _mock_ai)
    reproc_ok = await client.post(
        f"/api/v1/documents/{doc['id']}/reprocess",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert reproc_ok.status_code == 200
    assert reproc_ok.json()["processing_status"] == "COMPLETED"
