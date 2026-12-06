from __future__ import annotations

import pymupdf
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.seed import seed_database
from app.models import AuditLog, ConsentRecord, Document


def _make_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


async def test_phase16_kendra_operator_assisted_counter_flow(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_database(db_session)
    monkeypatch.setattr(
        "app.agents.document_agent.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )

    asha_token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")
    kendra_token = await _login(client, "kendra.demo@demo.kinodoc.in", "DemoKendra@123")

    # 1. RBAC isolation: citizen & officer cannot access /kendra; operator cannot hit /officer
    assert (
        await client.get(
            "/api/v1/kendra/submissions", headers={"Authorization": f"Bearer {asha_token}"}
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/kendra/submissions", headers={"Authorization": f"Bearer {officer_token}"}
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/officer/applications", headers={"Authorization": f"Bearer {kendra_token}"}
        )
    ).status_code == 403

    # 2. Walk-in citizen onboarding enforces consent & valid demo OTP
    no_consent = await client.post(
        "/api/v1/kendra/citizens/onboard",
        headers={"Authorization": f"Bearer {kendra_token}"},
        json={
            "full_name": "Prakash Shinde",
            "phone": "+919822990011",
            "consent_confirmed": False,
            "consent_otp": "000000",
        },
    )
    assert no_consent.status_code == 409

    bad_otp = await client.post(
        "/api/v1/kendra/citizens/onboard",
        headers={"Authorization": f"Bearer {kendra_token}"},
        json={
            "full_name": "Prakash Shinde",
            "phone": "+919822990011",
            "consent_confirmed": True,
            "consent_otp": "999999",
        },
    )
    assert bad_otp.status_code == 422

    onboarded = await client.post(
        "/api/v1/kendra/citizens/onboard",
        headers={"Authorization": f"Bearer {kendra_token}"},
        json={
            "full_name": "Prakash Shinde",
            "phone": "+919822990011",
            "consent_confirmed": True,
            "consent_otp": "000000",
        },
    )
    assert onboarded.status_code == 200
    cid = onboarded.json()["citizen_id"]

    # 3. Lookup finds walk-in citizen with masked phone
    lookup = await client.get(
        "/api/v1/kendra/citizens/lookup?q=0011",
        headers={"Authorization": f"Bearer {kendra_token}"},
    )
    assert lookup.status_code == 200
    assert any(
        item["citizen_id"] == cid and item["masked_phone"].endswith("0011")
        for item in lookup.json()
    )

    # 4. Kendra scans 3 documents on behalf of citizen & 1-tap confirms extracted facts
    doc_ids: dict[str, str] = {}
    for req_key, dtype, text in (
        ("IDENTITY_PROOF", "IDENTITY_PROOF", "AADHAAR CARD\nPrakash Shinde"),
        ("ADDRESS_PROOF", "ADDRESS_PROOF", "RATION CARD ADDRESS\nPune Maharashtra"),
        ("INCOME_PROOF", "SALARY_SLIP", "SALARY SLIP\nPrakash Shinde\nAnnual 185000"),
    ):
        up = await client.post(
            f"/api/v1/kendra/citizens/{cid}/documents/upload",
            headers={"Authorization": f"Bearer {kendra_token}"},
            data={"document_type": dtype},
            files={"file": (f"{req_key}.pdf", _make_pdf(text), "application/pdf")},
        )
        assert up.status_code == 201 or up.status_code == 200
        did = up.json()["document"]["id"]
        doc_ids[req_key] = did
        applied = await client.post(
            f"/api/v1/kendra/citizens/{cid}/profile/apply-extraction/{did}",
            headers={"Authorization": f"Bearer {kendra_token}"},
            json={
                "confirm_document": True,
                "overrides": {
                    "full_name": "Prakash Shinde",
                    "date_of_birth": "1985-04-12",
                    "annual_income_inr": 185000,
                    "state": "Maharashtra",
                    "district": "Pune",
                },
            },
        )
        assert applied.status_code == 200

    # 5. Operator creates & submits Income Certificate for walk-in citizen
    draft = await client.post(
        f"/api/v1/kendra/citizens/{cid}/applications",
        headers={"Authorization": f"Bearer {kendra_token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "consent_text": "Walk-in citizen consented at CSC MH-PUN-CSC-042.",
            "attachments": [{"requirement_key": k, "document_id": v} for k, v in doc_ids.items()],
        },
    )
    assert draft.status_code == 200
    app_id = draft.json()["id"]
    ref_no = draft.json()["reference_number"]
    assert draft.json()["submitted_by_user_id"] is not None

    submitted = await client.post(
        f"/api/v1/kendra/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {kendra_token}"},
    )
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "Ready for Review"

    # Ledger lists the counter submission
    ledger = await client.get(
        "/api/v1/kendra/submissions", headers={"Authorization": f"Bearer {kendra_token}"}
    )
    assert ledger.status_code == 200
    assert any(a["reference_number"] == ref_no for a in ledger.json()["items"])

    # Verify AuditLog, ConsentRecord, and Document operator attribution
    op_doc = await db_session.scalar(select(Document).where(Document.id == doc_ids["INCOME_PROOF"]))
    assert op_doc is not None and op_doc.uploaded_by_user_id is not None
    op_consent = await db_session.scalar(
        select(ConsentRecord).where(
            ConsentRecord.citizen_id == cid, ConsentRecord.channel == "seva_kendra"
        )
    )
    assert op_consent is not None and op_consent.operator_user_id is not None
    op_audit = await db_session.scalar(
        select(AuditLog).where(
            AuditLog.actor_role == "operator", AuditLog.action == "kendra.citizen_onboarded"
        )
    )
    assert op_audit is not None
