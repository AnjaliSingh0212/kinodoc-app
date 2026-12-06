from __future__ import annotations

import io
from datetime import date, timedelta
from pathlib import Path

import pymupdf
import pytest
from httpx import AsyncClient
from PIL import Image, ImageFilter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.document_agent import DocumentStandardizationResult, normalize_extraction
from app.core.config import get_settings
from app.db.seed import SYNTHETIC_SERVICES, seed_database
from app.models import CitizenProfile, Document
from app.services.ocr_pipeline import assess_image_quality
from app.services.storage import get_storage_backend


def _make_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


def _make_blurred_scan_png() -> bytes:
    pdf_bytes = _make_pdf(
        "ELECTRICITY BILL ADDRESS PROOF\n"
        "Consumer: Asha Deshmukh\n"
        "Bill Date: 2026-05-10\n"
        "Address: 42 Civic Colony, Pune 411038\n"
    )
    with pymupdf.open(stream=pdf_bytes, filetype="pdf") as doc:
        pix = doc[0].get_pixmap(dpi=115)
        img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    img = Image.blend(img, Image.new("RGB", img.size, (215, 215, 215)), alpha=0.58)
    img = img.filter(ImageFilter.GaussianBlur(radius=3.5))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["access_token"]


def test_blur_guard_caps_overconfident_extraction() -> None:
    blurred_bytes = _make_blurred_scan_png()
    with Image.open(io.BytesIO(blurred_bytes)) as img:
        quality = assess_image_quality(img)
    assert quality["checked"] is True
    assert quality["is_blurry"] is True
    assert quality["is_low_contrast"] is True

    raw = {
        "document_type": "ADDRESS_PROOF",
        "document_subtype": "Electricity Bill",
        "document_type_confidence": 0.95,
        "person_name": "Asha Deshmukh",
        "gender": "female",
        "date_of_birth": "1989-05-14",
        "address": "42 Civic Colony, Pune",
        "issue_date": "2020-05-10",
        "field_confidences": {
            "person_name": 0.96,
            "date_of_birth": 0.95,
            "gender": 0.95,
            "address": 0.95,
            "issue_date": 0.95,
        },
        "notes": [],
    }
    norm, conf, anomalies = normalize_extraction(
        raw,
        requested_document_type="AUTO",
        today=date(2026, 12, 3),
        image_quality=quality,
    )
    assert norm["gender"] == "Female"
    assert norm["computed_age"] == 37
    assert conf["issue_date"] <= 0.68
    assert conf["document_type"] <= 0.68
    assert any("Low image sharpness" in a for a in anomalies)
    assert any("Low confidence" in a for a in anomalies)


@pytest.mark.asyncio
async def test_auto_upload_custom_label_1tap_apply_and_verify_once_reuse(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault_p10"))
    monkeypatch.setenv("GEMINI_KEY_1", "test-key")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "p10.citizen@demo.kinodoc.in",
            "password": "StrongPassword123",
            "full_name": "Rohan Kulkarni",
            "preferred_language": "en",
            "accepted_terms": True,
        },
    )
    assert reg.status_code == 201
    rohan_token = reg.json()["access_token"]
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    recent_issue = (date.today() - timedelta(days=30)).isoformat()
    valid_expiry = (date.today() + timedelta(days=300)).isoformat()

    async def _fake_ai(
        *,
        file_bytes: bytes,
        mime_type: str,
        extension: str,
        raw_text: str | None,
        requested_document_type: str,
        image_quality: dict | None = None,
    ) -> DocumentStandardizationResult:
        txt = raw_text or ""
        if "AADHAAR" in txt:
            raw = {
                "document_type": "IDENTITY_PROOF",
                "document_subtype": "Aadhaar Card",
                "document_type_confidence": 0.96,
                "person_name": "Rohan Kulkarni",
                "date_of_birth": "1992-03-15",
                "gender": "Male",
                "address": "18 MG Road, Pune, Maharashtra 411001",
                "state": "Maharashtra",
                "district": "Pune",
                "pincode": "411001",
                "field_confidences": {"person_name": 0.96, "date_of_birth": 0.95, "gender": 0.95},
            }
        elif "INCOME" in txt:
            raw = {
                "document_type": "INCOME_CERTIFICATE",
                "document_subtype": "Income Certificate",
                "document_type_confidence": 0.95,
                "person_name": "Rohan Kulkarni",
                "annual_income": 220000,
                "issue_date": recent_issue,
                "expiry_date": valid_expiry,
                "field_confidences": {"person_name": 0.95, "annual_income": 0.95},
            }
        else:
            raw = {
                "document_type": "ADDRESS_PROOF",
                "document_subtype": "Electricity Bill",
                "document_type_confidence": 0.91,
                "person_name": "Rohan Kulkarni",
                "address": "18 MG Road, Pune, Maharashtra 411001",
                "state": "Maharashtra",
                "district": "Pune",
                "pincode": "411001",
                "field_confidences": {"person_name": 0.91, "address": 0.91},
            }
        norm, conf, anom = normalize_extraction(
            raw, requested_document_type=requested_document_type, image_quality=image_quality
        )
        return DocumentStandardizationResult(
            extracted_data=raw,
            normalized_data=norm,
            confidence_scores=conf,
            anomalies=anom,
            model_metadata={"model": "gemini-3.5-flash-lite", "account_slot": "account_1"},
        )

    monkeypatch.setattr("app.api.v1.documents.run_document_standardization", _fake_ai)

    # 1. Auto-detect Aadhaar upload returns diff + gender + subtype
    up_id = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {rohan_token}"},
        data={"document_type": "AUTO"},
        files={
            "file": (
                "aadhaar.pdf",
                _make_pdf("AADHAAR CARD\nRohan Kulkarni"),
                "application/pdf",
            )
        },
    )
    assert up_id.status_code == 201
    up_body = up_id.json()
    id_doc_id = up_body["document"]["id"]
    assert up_body["document"]["document_type"] == "IDENTITY_PROOF"
    assert up_body["document"]["document_subtype"] == "Aadhaar Card"
    assert up_body["profile_diff"]["gender"]["extracted"] == "Male"
    assert up_body["profile_diff"]["gender"]["status"] == "new"

    # 2. 1-tap inline edit + confirm + apply to profile
    applied = await client.post(
        f"/api/v1/profile/apply-extraction/{id_doc_id}",
        headers={"Authorization": f"Bearer {rohan_token}"},
        json={
            "confirm_document": True,
            "overrides": {"district": "Pune", "residency_years": 18},
        },
    )
    assert applied.status_code == 200
    prof_json = applied.json()
    assert prof_json["gender"] == "Male"
    assert prof_json["computed_age"] is not None
    assert prof_json["district"] == "Pune"

    # 3. Upload Income Certificate + Custom-named Other/Address doc
    up_inc = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {rohan_token}"},
        data={"document_type": "AUTO"},
        files={"file": ("income.pdf", _make_pdf("INCOME CERT\nRohan"), "application/pdf")},
    )
    assert up_inc.status_code == 201
    inc_doc_id = up_inc.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{inc_doc_id}",
        headers={"Authorization": f"Bearer {rohan_token}"},
        json={"confirm_document": True},
    )

    up_other = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {rohan_token}"},
        data={"document_type": "OTHER", "custom_label": "MSEDCL Bill May 2026"},
        files={"file": ("bill.pdf", _make_pdf("ELECTRICITY BILL\nRohan"), "application/pdf")},
    )
    assert up_other.status_code == 201
    addr_doc_id = up_other.json()["document"]["id"]
    assert up_other.json()["document"]["custom_label"] == "MSEDCL Bill May 2026"
    # Reclassify to ADDRESS_PROOF via 1-tap apply while preserving custom_label
    await client.post(
        f"/api/v1/profile/apply-extraction/{addr_doc_id}",
        headers={"Authorization": f"Bearer {rohan_token}"},
        json={"confirm_document": True, "document_type": "ADDRESS_PROOF"},
    )

    # 4. Readiness API lists all 8 seeded schemes and auto-matches EWS & Income Cert docs
    all_ready = await client.get(
        "/api/v1/services/readiness", headers={"Authorization": f"Bearer {rohan_token}"}
    )
    assert all_ready.status_code == 200
    assert all_ready.json()["total"] == len(SYNTHETIC_SERVICES)

    ews_ready = await client.get(
        "/api/v1/services/ews-eligibility-certificate/readiness",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert ews_ready.status_code == 200
    ews_data = ews_ready.json()
    assert ews_data["ready_to_apply"] is True
    assert ews_data["outcome"] == "Eligible"
    matched_by_req = {m["requirement_key"]: m for m in ews_data["matched_documents"]}
    assert matched_by_req["INCOME_PROOF"]["document_id"] == inc_doc_id
    assert matched_by_req["ADDRESS_PROOF"]["custom_label"] == "MSEDCL Bill May 2026"

    # 5. Apply to EWS Certificate & Officer approves -> Verify-Once stamps Profile & Docs
    draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {rohan_token}"},
        json={
            "service_slug": "ews-eligibility-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": id_doc_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_doc_id},
                {"requirement_key": "INCOME_PROOF", "document_id": inc_doc_id},
            ],
        },
    )
    assert draft.status_code == 201
    app_id = draft.json()["id"]
    ref_no = draft.json()["reference_number"]

    sub = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert sub.status_code == 200

    approved = await client.post(
        f"/api/v1/officer/applications/{app_id}/decision",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"decision": "Approved", "remarks": "Verified identity, address, and income."},
    )
    assert approved.status_code == 200

    # 6. Second scheme ("trade-licence-renewal") immediately reuses Officer-Verified facts & docs
    trade_ready = await client.get(
        "/api/v1/services/trade-licence-renewal/readiness",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert trade_ready.status_code == 200
    trade_data = trade_ready.json()
    assert trade_data["ready_to_apply"] is True
    assert trade_data["verified_fields"]["full_name"]["reference_number"] == ref_no
    trade_docs = {m["requirement_key"]: m for m in trade_data["matched_documents"]}
    assert trade_docs["IDENTITY_PROOF"]["is_officer_verified"] is True
    assert trade_docs["IDENTITY_PROOF"]["verified_by_application_id"] == app_id

    # Verify DB rows stamped cleanly
    rohan_doc = await db_session.scalar(select(Document).where(Document.id == id_doc_id))
    assert rohan_doc is not None and str(rohan_doc.verified_by_application_id) == app_id
    rohan_prof = await db_session.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == rohan_doc.citizen_id)
    )
    assert rohan_prof is not None
    assert "full_name" in rohan_prof.verified_facts_json
