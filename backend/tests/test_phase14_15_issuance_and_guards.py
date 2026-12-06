from __future__ import annotations

import io
from datetime import date, timedelta
from uuid import uuid4

import pymupdf
from httpx import AsyncClient
from PIL import Image, ImageFilter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.document_agent import DocumentStandardizationResult
from app.core.security import hash_password
from app.db.seed import seed_database
from app.models import AuditLog, CitizenProfile, Document, Officer, Service, User


def _make_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


def _make_blurred_scan_png() -> bytes:
    pdf_bytes = _make_pdf(
        "BLURRY AADHAAR ID PROOF\nName: Blurry Citizen\nDOB: 1990-01-10\nState: Maharashtra\n"
    )
    with pymupdf.open(stream=pdf_bytes, filetype="pdf") as doc:
        pix = doc[0].get_pixmap(dpi=115)
        img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
    img = Image.blend(img, Image.new("RGB", img.size, (215, 215, 215)), alpha=0.58)
    img = img.filter(ImageFilter.GaussianBlur(radius=3.5))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


async def _register_citizen(client: AsyncClient, tag: str) -> tuple[str, str]:
    email = f"{tag}.{uuid4().hex[:6]}@demo.kinodoc.in"
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "DemoUser#2026!",
            "full_name": f"Test {tag.upper()}",
            "preferred_language": "en",
            "accepted_terms": True,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["access_token"], email


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


async def test_phase14_rule_crosscheck_tamper_and_submit_guards(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_database(db_session)
    monkeypatch.setattr(
        "app.agents.document_agent.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )

    token, _ = await _register_citizen(client, "p14guard")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    # Citizen claims annual income 140000 in profile (below 150000 pension limit),
    # while their confirmed Income Certificate says 345000 -> cross-check must flag Not Eligible!
    await client.put(
        "/api/v1/profile",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "full_name": "Sunita Guard",
            "date_of_birth": "1988-02-10",
            "gender": "Female",
            "annual_income_inr": 140000,
            "state": "Maharashtra",
            "district": "Pune",
            "address_line": "10 Sample Lane, Pune",
            "pincode": "411001",
            "residency_years": 12,
        },
    )

    up_inc = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={
            "file": (
                "inc.pdf",
                _make_pdf("INCOME CERTIFICATE\nSunita Guard\nIncome 345000"),
                "application/pdf",
            )
        },
    )
    assert up_inc.status_code == 201
    inc_id = up_inc.json()["document"]["id"]
    await client.patch(
        f"/api/v1/documents/{inc_id}/extraction",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "review_status": "CONFIRMED",
            "normalized_data": {
                "person_name": "Sunita Guard",
                "annual_income_inr": 345000,
                "issue_date": (date.today() - timedelta(days=10)).isoformat(),
            },
        },
    )

    up_id = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "IDENTITY_PROOF"},
        files={"file": ("id.pdf", _make_pdf("AADHAAR CARD\nSunita Guard"), "application/pdf")},
    )
    id_doc_id = up_id.json()["document"]["id"]
    up_addr = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "ADDRESS_PROOF"},
        files={"file": ("addr.pdf", _make_pdf("UTILITY BILL\nSunita Guard"), "application/pdf")},
    )
    addr_doc_id = up_addr.json()["document"]["id"]

    # 1. Contradiction cross-check: pension limit is 150000, profile=140000 vs doc=345000 -> FAIL
    elig = await client.post(
        "/api/v1/eligibility/check",
        headers={"Authorization": f"Bearer {token}"},
        json={"service_slug": "welfare-pension-assistance"},
    )
    assert elig.status_code == 200
    assert elig.json()["outcome"] == "Not Eligible"
    assert any(
        "conflicts with" in (r.get("detail") or "").lower()
        for r in elig.json()["rule_breakdown"]
    )

    # 2. Pre-submit PENDING extraction guard (unconfirmed id_doc & addr_doc fail submit with 422)
    draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": id_doc_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_doc_id},
                {"requirement_key": "INCOME_PROOF", "document_id": inc_id},
            ],
        },
    )
    assert draft.status_code == 201
    app_id = draft.json()["id"]

    # Duplicate active application for same scheme must return 409 with existing reference
    dup_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
        },
    )
    assert dup_draft.status_code == 409
    assert dup_draft.json()["detail"]["existing_application_id"] == app_id

    pending_sub = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert pending_sub.status_code == 422
    assert any(
        "review and confirm" in item["reason"].lower()
        for item in pending_sub.json()["detail"]["missing_items"]
    )

    # 3. Blurry image only CONFIRMED (not CORRECTED) fails submit cleanly
    up_blur = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "IDENTITY_PROOF"},
        files={"file": ("blurry.png", _make_blurred_scan_png(), "image/png")},
    )
    assert up_blur.status_code == 201
    blur_id = up_blur.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{blur_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"confirm_document": True},
    )
    await client.post(
        f"/api/v1/profile/apply-extraction/{addr_doc_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"confirm_document": True},
    )
    await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": blur_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_doc_id},
                {"requirement_key": "INCOME_PROOF", "document_id": inc_id},
            ]
        },
    )
    blur_sub = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert blur_sub.status_code == 422
    assert any(
        "blurry" in item["reason"].lower()
        for item in blur_sub.json()["detail"]["missing_items"]
    )

    # Confirm crisp ID, approve application -> verify tamper guard evicts edited verified claim!
    await client.post(
        f"/api/v1/profile/apply-extraction/{id_doc_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={"confirm_document": True},
    )
    await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": id_doc_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_doc_id},
                {"requirement_key": "INCOME_PROOF", "document_id": inc_id},
            ]
        },
    )
    assert (
        await client.post(
            f"/api/v1/applications/{app_id}/submit",
            headers={"Authorization": f"Bearer {token}"},
        )
    ).status_code == 200
    assert (
        await client.post(
            f"/api/v1/officer/applications/{app_id}/decision",
            headers={"Authorization": f"Bearer {officer_token}"},
            json={"decision": "Approved", "remarks": "Verified for tamper test."},
        )
    ).status_code == 200

    # Manually tamper annual_income_inr on profile -> verified claim must be invalidated
    prof_before = await client.get("/api/v1/profile", headers={"Authorization": f"Bearer {token}"})
    assert "annual_income_inr" in prof_before.json()["verified_facts"]
    prof_after = await client.put(
        "/api/v1/profile",
        headers={"Authorization": f"Bearer {token}"},
        json={"annual_income_inr": 90000},
    )
    assert prof_after.status_code == 200
    assert "annual_income_inr" not in prof_after.json()["verified_facts"]
    audit = await db_session.scalar(
        select(AuditLog).where(AuditLog.action == "profile.verified_claim_invalidated")
    )
    assert audit is not None


async def test_phase15_certificate_issuance_greenlane_rbac_and_public_verify(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_database(db_session)

    async def _clean_ai(
        *,
        file_bytes: bytes,
        mime_type: str,
        extension: str,
        raw_text: str | None,
        requested_document_type: str,
        image_quality: dict | None = None,
    ) -> DocumentStandardizationResult:
        txt = raw_text or ""
        norm: dict = {"document_type": requested_document_type, "person_name": "Meenakshi Rao"}
        if "SALARY" in txt or "INCOME" in requested_document_type:
            norm["annual_income_inr"] = 210000
            norm["issue_date"] = (date.today() - timedelta(days=5)).isoformat()
        return DocumentStandardizationResult(
            extracted_data=norm,
            normalized_data=norm,
            confidence_scores={"person_name": 0.98},
            anomalies=[],
            model_metadata={"model": "gemini-3.5-flash-lite", "account_slot": "account_1"},
        )

    monkeypatch.setattr("app.api.v1.documents.run_document_standardization", _clean_ai)
    monkeypatch.setattr(
        "app.agents.officer_copilot.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )

    token, _ = await _register_citizen(client, "p15loop")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    await client.put(
        "/api/v1/profile",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "full_name": "Meenakshi Rao",
            "date_of_birth": "1986-06-15",
            "gender": "Female",
            "annual_income_inr": 210000,
            "state": "Maharashtra",
            "district": "Pune",
            "address_line": "22 Baner Road, Pune",
            "pincode": "411045",
            "residency_years": 18,
        },
    )

    doc_ids: dict[str, str] = {}
    for req_key, dtype, text in (
        ("IDENTITY_PROOF", "IDENTITY_PROOF", "AADHAAR CARD\nMeenakshi Rao"),
        ("ADDRESS_PROOF", "ADDRESS_PROOF", "ELECTRICITY BILL\n22 Baner Road Pune"),
        ("INCOME_PROOF", "SALARY_SLIP", "SALARY SLIP\nMeenakshi Rao\nAnnual 210000"),
    ):
        up = await client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {token}"},
            data={"document_type": dtype},
            files={"file": (f"{req_key}.pdf", _make_pdf(text), "application/pdf")},
        )
        assert up.status_code == 201
        did = up.json()["document"]["id"]
        doc_ids[req_key] = did
        assert (
            await client.post(
                f"/api/v1/profile/apply-extraction/{did}",
                headers={"Authorization": f"Bearer {token}"},
                json={"confirm_document": True},
            )
        ).status_code == 200

    # 1. Submit & approve Income Certificate (using SALARY_SLIP!) -> mints INCOME_CERTIFICATE PDF
    inc_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [{"requirement_key": k, "document_id": v} for k, v in doc_ids.items()],
        },
    )
    assert inc_draft.status_code == 201
    inc_app_id = inc_draft.json()["id"]
    inc_ref = inc_draft.json()["reference_number"]

    assert (
        await client.post(
            f"/api/v1/applications/{inc_app_id}/submit",
            headers={"Authorization": f"Bearer {token}"},
        )
    ).status_code == 200

    approved = await client.post(
        f"/api/v1/officer/applications/{inc_app_id}/decision",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"decision": "Approved", "remarks": "Issued official income certificate."},
    )
    assert approved.status_code == 200
    issued_doc_id = approved.json()["issued_document_id"]
    assert issued_doc_id is not None

    issued_doc = await db_session.scalar(select(Document).where(Document.id == issued_doc_id))
    assert issued_doc is not None
    assert issued_doc.document_type == "INCOME_CERTIFICATE"
    assert str(issued_doc.verified_by_application_id) == inc_app_id

    # Public QR/ref verification works without auth & masks holder PII
    pub = await client.get(f"/api/v1/public/verify/{inc_ref}")
    assert pub.status_code == 200
    pub_json = pub.json()
    assert pub_json["verified"] is True
    assert pub_json["issued_document_sha256"] == issued_doc.sha256_hash
    assert "Meenakshi" not in pub_json["citizen_initials"]
    assert pub_json["citizen_initials"].startswith("M")

    # 2. EWS readiness now matches minted INCOME_CERTIFICATE + passes Green-Lane batch approval
    ews_ready = await client.get(
        "/api/v1/services/ews-eligibility-certificate/readiness",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ews_ready.status_code == 200
    assert ews_ready.json()["ready_to_apply"] is True
    ews_docs = {m["requirement_key"]: m for m in ews_ready.json()["matched_documents"]}
    assert ews_docs["INCOME_PROOF"]["document_id"] == issued_doc_id

    ews_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "service_slug": "ews-eligibility-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": doc_ids["IDENTITY_PROOF"]},
                {"requirement_key": "ADDRESS_PROOF", "document_id": doc_ids["ADDRESS_PROOF"]},
                {"requirement_key": "INCOME_PROOF", "document_id": issued_doc_id},
            ],
        },
    )
    assert ews_draft.status_code == 201
    ews_sub = await client.post(
        f"/api/v1/applications/{ews_draft.json()['id']}/submit",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ews_sub.status_code == 200
    assert ews_sub.json()["ai_findings"]["fast_track_eligible"] is True

    # Scoped department officer cannot see/decide Revenue apps -> 403!
    dept_email = f"off.social.{uuid4().hex[:5]}@demo.kinodoc.in"
    dept_user = User(
        email=dept_email,
        phone=f"+919900{uuid4().int % 1000000:06d}",
        password_hash=hash_password("DemoOfficer@123"),
        role="officer",
        is_active=True,
    )
    db_session.add(dept_user)
    await db_session.flush()
    db_session.add(
        Officer(
            user_id=dept_user.id,
            full_name="Social Welfare Reviewer",
            department="Social Justice & Welfare",
            badge_code=f"SJ-{uuid4().hex[:4]}",
            permissions_json={
                "can_review": True,
                "can_request_correction": False,
                "can_decide": False,
                "departments": ["Social Justice & Welfare"],
            },
        )
    )
    await db_session.commit()
    scoped_token = await _login(client, dept_email, "DemoOfficer@123")
    forbidden_ws = await client.get(
        f"/api/v1/officer/applications/{ews_draft.json()['id']}",
        headers={"Authorization": f"Bearer {scoped_token}"},
    )
    assert forbidden_ws.status_code == 403
    forbidden_batch = await client.post(
        "/api/v1/officer/applications/approve-green-lane",
        headers={"Authorization": f"Bearer {scoped_token}"},
    )
    assert forbidden_batch.status_code == 403

    # Full officer batch-approves Green-Lane EWS application
    batch = await client.post(
        "/api/v1/officer/applications/approve-green-lane",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert batch.status_code == 200
    assert ews_draft.json()["reference_number"] in batch.json()["reference_numbers"]

    # 3. Low-risk Trade Licence Renewal with 100% verified docs auto-approves on submit!
    trade_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "service_slug": "trade-licence-renewal",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": doc_ids["IDENTITY_PROOF"]},
                {"requirement_key": "ADDRESS_PROOF", "document_id": doc_ids["ADDRESS_PROOF"]},
            ],
        },
    )
    assert trade_draft.status_code == 201
    trade_sub = await client.post(
        f"/api/v1/applications/{trade_draft.json()['id']}/submit",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert trade_sub.status_code == 200
    assert trade_sub.json()["status"] == "Approved"
    assert trade_sub.json()["issued_document_id"] is not None

    # Ensure Service & CitizenProfile unused imports didn't linger; quick sanity query
    svc_count = len((await db_session.scalars(select(Service))).all())
    assert svc_count >= 8
    prof_row = await db_session.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == ews_draft.json()["citizen_id"])
    )
    assert prof_row is not None and "full_name" in prof_row.verified_facts_json
