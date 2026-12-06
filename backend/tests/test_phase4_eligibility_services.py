from __future__ import annotations

from datetime import date
from pathlib import Path

import pymupdf
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.db.seed import SYNTHETIC_SERVICES, seed_database
from app.integrations.olostep import OlostepResponse
from app.models import CitizenProfile, Document, DocumentExtraction, Service, User
from app.services.eligibility import evaluate_eligibility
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


@pytest.mark.asyncio
async def test_services_catalog_search_and_olostep_fallback(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
) -> None:
    await seed_database(db_session)
    token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")

    all_svcs = await client.get("/api/v1/services")
    assert all_svcs.status_code == 200
    assert all_svcs.json()["total"] == len(SYNTHETIC_SERVICES)
    assert all(item["is_synthetic_demo"] is True for item in all_svcs.json()["items"])

    filtered = await client.get("/api/v1/services", params={"search": "domicile"})
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["slug"] == "domicile-certificate"

    detail = await client.get("/api/v1/services/income-certificate")
    assert detail.status_code == 200
    assert detail.json()["active_rule"]["version"] == "v1.0-demo"

    # Graceful Olostep failure fallback (NFR-025)
    async def _olostep_fail(_url: str) -> OlostepResponse:
        return OlostepResponse(
            ok=False,
            source_url="https://aaplesarkar.mahaonline.gov.in/",
            content="",
            fallback_used=True,
            error="Olostep unavailable (TimeoutException).",
        )

    monkeypatch.setattr("app.api.v1.services.scrape_official_url", _olostep_fail)
    ref_fail = await client.post(
        "/api/v1/services/income-certificate/refresh-sources",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ref_fail.status_code == 200
    assert ref_fail.json()["ok"] is False
    assert ref_fail.json()["fallback_used"] is True

    # Successful Olostep scrape
    async def _olostep_ok(url: str) -> OlostepResponse:
        return OlostepResponse(
            ok=True,
            source_url=url,
            content="# Income Certificate Official Guidance\nRequires proof of income.",
            sources=[url],
            fallback_used=False,
        )

    monkeypatch.setattr("app.api.v1.services.scrape_official_url", _olostep_ok)
    ref_ok = await client.post(
        "/api/v1/services/income-certificate/refresh-sources",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ref_ok.status_code == 200
    assert ref_ok.json()["ok"] is True
    assert "Income Certificate" in ref_ok.json()["excerpt"]


@pytest.mark.asyncio
async def test_eligibility_outcomes_boundaries_and_history(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault_elig"))
    monkeypatch.setenv("GEMINI_KEY_1", "")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    asha_token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    rohan_token = await _login(client, "rohan.demo@demo.kinodoc.in", "DemoCitizen@123")

    # 1. Fresh citizen with incomplete profile & no docs -> Undetermined (BR-005)
    undet_rohan = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {rohan_token}"},
        json={"service_slug": "income-certificate"},
    )
    assert undet_rohan.status_code == 200
    assert undet_rohan.json()["outcome"] == "Undetermined"
    assert len(undet_rohan.json()["missing_items"]) > 0

    # 2. Asha has complete profile but missing vault docs -> Undetermined
    undet_asha = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"service_slug": "income-certificate"},
    )
    assert undet_asha.status_code == 200
    assert undet_asha.json()["outcome"] == "Undetermined"

    # 3. Upload the 3 required document types for Asha (using INCOME_CERTIFICATE alias)
    for dtype in ("IDENTITY_PROOF", "ADDRESS_PROOF", "INCOME_CERTIFICATE"):
        up = await client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {asha_token}"},
            data={"document_type": dtype},
            files={
                "file": (f"{dtype.lower()}.pdf", _make_pdf(f"Sample {dtype}"), "application/pdf")
            },
        )
        assert up.status_code == 201

    # Now Asha is Eligible for Income Certificate
    elig_ok = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"service_slug": "income-certificate"},
    )
    assert elig_ok.status_code == 200
    body_ok = elig_ok.json()
    assert body_ok["outcome"] == "Eligible"
    assert body_ok["rule_version"] == "v1.0-demo"
    assert body_ok["missing_items"] == []

    # 4. Boundary check: exact limit 800000 -> Eligible, 800001 -> Not Eligible
    at_limit = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"service_slug": "income-certificate", "overrides": {"annual_income_inr": 800000}},
    )
    assert at_limit.status_code == 200
    assert at_limit.json()["outcome"] == "Eligible"

    over_limit = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"service_slug": "income-certificate", "overrides": {"annual_income_inr": 800001}},
    )
    assert over_limit.status_code == 200
    assert over_limit.json()["outcome"] == "Not Eligible"

    # 5. Asha (born 1989) fails Senior Citizen age >= 60 -> Not Eligible
    senior = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={"service_slug": "senior-citizen-card"},
    )
    assert senior.status_code == 200
    assert senior.json()["outcome"] == "Not Eligible"

    # 6. History contains persisted evaluations
    hist = await client.get(
        "/api/v1/eligibility/history",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert hist.status_code == 200
    assert len(hist.json()) >= 4


@pytest.mark.asyncio
async def test_expired_document_causes_undetermined(db_session: AsyncSession) -> None:
    await seed_database(db_session)
    user = await db_session.scalar(
        select(User)
        .options(selectinload(User.citizen))
        .where(User.email == "asha.demo@demo.kinodoc.in")
    )
    assert user is not None
    svc = await db_session.scalar(select(Service).where(Service.slug == "domicile-certificate"))
    assert svc is not None
    await db_session.refresh(svc, attribute_names=["rules"])
    rule = svc.rules[0]

    profile = await db_session.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == user.citizen.id)
    )
    expired_doc = Document(
        citizen_id=user.citizen.id,
        document_type="ADDRESS_PROOF",
        original_filename="old_address.pdf",
        mime_type="application/pdf",
        size_bytes=128,
        sha256_hash="a" * 64,
        storage_key="vault/dummy/old_address.pdf",
        processing_status="COMPLETED",
    )
    expired_doc.extraction = DocumentExtraction(
        document_id=expired_doc.id,
        normalized_data_json={"expiry_date": "2020-01-01"},
        review_status="CONFIRMED",
    )
    valid_id = Document(
        citizen_id=user.citizen.id,
        document_type="IDENTITY_PROOF",
        original_filename="id.pdf",
        mime_type="application/pdf",
        size_bytes=128,
        sha256_hash="b" * 64,
        storage_key="vault/dummy/id.pdf",
        processing_status="COMPLETED",
    )

    res = evaluate_eligibility(
        service=svc,
        rule=rule,
        profile=profile,
        documents=[valid_id, expired_doc],
        today=date(2026, 12, 2),
    )
    assert res.outcome == "Undetermined"
    assert any(m["key"] == "ADDRESS_PROOF" for m in res.missing_items)
