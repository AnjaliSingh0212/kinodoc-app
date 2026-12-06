from __future__ import annotations

import json
from datetime import date, timedelta
from uuid import uuid4

import pymupdf
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.assistant_agent import build_citizen_assistant_tools
from app.db.seed import seed_database
from app.models import AssistantSession


def _make_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


async def _register_citizen(client: AsyncClient, tag: str) -> tuple[str, str]:
    email = f"p13.{tag}.{uuid4().hex[:6]}@demo.kinodoc.in"
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "DemoUser#2026!",
            "full_name": f"Phase13 {tag.title()}",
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


async def test_phase13_assistant_postgres_persistence_and_action_chips(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
) -> None:
    await seed_database(db_session)

    # 1. Verify Phase 13 domain tools (check_scheme_readiness + diagnose_application_blockers)
    tools = build_citizen_assistant_tools(
        services_snapshot=[
            {
                "slug": "ews-eligibility-certificate",
                "name": "EWS Eligibility Certificate",
                "required_documents": ["IDENTITY_PROOF", "ADDRESS_PROOF", "INCOME_PROOF"],
                "rule_version": "ews-cert-v1.0",
            }
        ],
        citizen_context_snapshot={
            "screen_context": {
                "current_route": "/citizen/apply?service=ews-eligibility-certificate",
                "active_service_slug": "ews-eligibility-certificate",
                "active_application_id": "app-uuid-123",
            },
            "readiness_summary": [
                {
                    "slug": "ews-eligibility-certificate",
                    "name": "EWS Eligibility Certificate",
                    "outcome": "Undetermined",
                    "ready_to_apply": False,
                    "missing_documents": ["ADDRESS_PROOF"],
                    "expired_documents": [],
                    "missing_profile_fields": [],
                }
            ],
            "applications": [
                {
                    "id": "app-uuid-123",
                    "service_slug": "income-certificate",
                    "reference_number": "KND-2026-TST",
                    "status": "Action Required",
                    "decision_remarks": "Please re-upload legible Aadhaar copy.",
                }
            ],
        },
    )
    _, _, _, check_readiness, diagnose_blockers = tools
    readiness_out = json.loads(check_readiness("ews-eligibility-certificate"))
    assert readiness_out[0]["apply_route"] == "/citizen/apply?service=ews-eligibility-certificate"
    assert readiness_out[0]["upload_routes"]["ADDRESS_PROOF"] == (
        "/citizen/vault?preset=ADDRESS_PROOF"
    )
    diag_out = json.loads(diagnose_blockers("KND-2026-TST"))
    assert diag_out["found"] is True
    assert diag_out["fix_route"] == "/citizen/applications/app-uuid-123"
    assert "legible Aadhaar" in diag_out["application"]["decision_remarks"]

    # 2. Force deterministic offline pool so API chat exercises full PostgreSQL persistence + chips
    monkeypatch.setattr(
        "app.agents.assistant_agent.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )
    monkeypatch.setattr(
        "app.agents.document_agent.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )

    citizen_token, _ = await _register_citizen(client, "chips")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    put_prof = await client.put(
        "/api/v1/profile",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={
            "full_name": "Kavita Pawar",
            "date_of_birth": "1994-03-15",
            "gender": "Female",
            "annual_income_inr": 175000,
            "state": "Maharashtra",
            "district": "Pune",
            "address_line": "14 FC Road, Pune",
            "pincode": "411004",
            "residency_years": 9,
        },
    )
    assert put_prof.status_code == 200

    up_id = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {citizen_token}"},
        data={"document_type": "IDENTITY_PROOF"},
        files={"file": ("id.pdf", _make_pdf("AADHAAR CARD\nKavita Pawar"), "application/pdf")},
    )
    assert up_id.status_code == 201
    id_doc_id = up_id.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{id_doc_id}",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={"confirm_document": True},
    )

    up_inc = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {citizen_token}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={
            "file": (
                "income.pdf",
                _make_pdf("INCOME CERTIFICATE\nAnnual Income: 175000"),
                "application/pdf",
            )
        },
    )
    assert up_inc.status_code == 201
    inc_doc_id = up_inc.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{inc_doc_id}",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={"confirm_document": True},
    )

    # 3. Ask assistant about EWS while ADDRESS_PROOF is missing -> returns Upload + Apply chips
    chat_1 = await client.post(
        "/api/v1/assistant/chat",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={
            "message": "Am I ready for ews-eligibility-certificate?",
            "language": "en",
            "current_route": "/citizen/apply?service=ews-eligibility-certificate",
            "active_service_slug": "ews-eligibility-certificate",
        },
    )
    assert chat_1.status_code == 200, chat_1.text
    c1 = chat_1.json()
    conv_id = c1["conversation_id"]
    chip_routes = {ch["route"] for ch in c1["suggested_actions"]}
    assert "/citizen/vault?preset=ADDRESS_PROOF" in chip_routes
    assert "/citizen/apply?service=ews-eligibility-certificate" in chip_routes

    # 4. Upload missing ADDRESS_PROOF, submit Income Certificate, let Officer mark Action Required
    up_addr = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {citizen_token}"},
        data={"document_type": "ADDRESS_PROOF"},
        files={
            "file": ("addr.pdf", _make_pdf("ELECTRICITY BILL\n14 FC Road Pune"), "application/pdf")
        },
    )
    assert up_addr.status_code == 201
    addr_doc_id = up_addr.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{addr_doc_id}",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={"confirm_document": True},
    )

    draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={
            "service_slug": "income-certificate",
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
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert sub.status_code == 200

    req_corr = await client.post(
        f"/api/v1/officer/applications/{app_id}/request-correction",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"remarks": "Please clarify signature blur on Aadhaar card."},
    )
    assert req_corr.status_code == 200

    # 5. Ask assistant about correction blocker on same conversation -> verifies remark + Fix chip
    chat_2 = await client.post(
        "/api/v1/assistant/chat",
        headers={"Authorization": f"Bearer {citizen_token}"},
        json={
            "message": "Why is my application marked Action Required?",
            "language": "en",
            "conversation_id": conv_id,
            "current_route": f"/citizen/applications/{app_id}",
            "active_application_id": app_id,
        },
    )
    assert chat_2.status_code == 200, chat_2.text
    c2 = chat_2.json()
    assert "signature blur" in c2["answer"].lower()
    assert any(
        ch["route"] == f"/citizen/applications/{app_id}" and ch["kind"] == "fix_correction"
        for ch in c2["suggested_actions"]
    )
    assert ref_no in c2["answer"]

    # 6. Verify session turns persisted in PostgreSQL assistant_sessions and exposed via /sessions
    db_row = await db_session.scalar(
        select(AssistantSession).where(AssistantSession.conversation_id == conv_id)
    )
    assert db_row is not None
    assert len(db_row.turns_json) == 4

    sessions_resp = await client.get(
        "/api/v1/assistant/sessions",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert sessions_resp.status_code == 200
    sessions_data = sessions_resp.json()
    assert len(sessions_data) == 1
    assert sessions_data[0]["conversation_id"] == conv_id
    assert len(sessions_data[0]["turns"]) == 4


async def test_phase13_validation_and_ownership_edge_cases(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setattr(
        "app.agents.document_agent.get_gemini_key_pool",
        lambda: type("EmptyPool", (), {"size": 0})(),
    )
    token_a, _ = await _register_citizen(client, "edgea")
    token_b, _ = await _register_citizen(client, "edgeb")

    await client.put(
        "/api/v1/profile",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "full_name": "Edge Citizen A",
            "date_of_birth": "1992-08-20",
            "annual_income_inr": 190000,
            "state": "Maharashtra",
            "district": "Pune",
            "residency_years": 6,
        },
    )

    up_id = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token_a}"},
        data={"document_type": "IDENTITY_PROOF"},
        files={"file": ("id_a.pdf", _make_pdf("AADHAAR CARD\nEdge Citizen A"), "application/pdf")},
    )
    assert up_id.status_code == 201
    doc_a_id = up_id.json()["document"]["id"]

    # Edge 1: Applying unconfirmed extraction without confirm_document=True returns 409
    unconfirmed_apply = await client.post(
        f"/api/v1/profile/apply-extraction/{doc_a_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"confirm_document": False},
    )
    assert unconfirmed_apply.status_code == 409

    # Confirm extraction for subsequent submit tests
    ok_apply = await client.post(
        f"/api/v1/profile/apply-extraction/{doc_a_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"confirm_document": True},
    )
    assert ok_apply.status_code == 200

    up_addr = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token_a}"},
        data={"document_type": "ADDRESS_PROOF"},
        files={"file": ("addr_a.pdf", _make_pdf("UTILITY BILL\nPune"), "application/pdf")},
    )
    assert up_addr.status_code == 201
    addr_a_id = up_addr.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{addr_a_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"confirm_document": True},
    )

    # Edge 2: Citizen B attaching Citizen A's document returns 404
    foreign_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token_b}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [{"requirement_key": "IDENTITY_PROOF", "document_id": doc_a_id}],
        },
    )
    assert foreign_draft.status_code == 404

    # Edge 3: Mismatched document type attached for INCOME_PROOF fails submit with 422
    mismatched_draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": doc_a_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_a_id},
                {"requirement_key": "INCOME_PROOF", "document_id": doc_a_id},
            ],
        },
    )
    assert mismatched_draft.status_code == 201
    app_id = mismatched_draft.json()["id"]

    submit_mismatch = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert submit_mismatch.status_code == 422
    assert any(
        "does not satisfy" in item["reason"]
        for item in submit_mismatch.json()["detail"]["missing_items"]
    )

    # Edge 4: Expired INCOME_PROOF document fails submit with 422
    up_expired_inc = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token_a}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={"file": ("exp.pdf", _make_pdf("INCOME CERTIFICATE\nExpired"), "application/pdf")},
    )
    assert up_expired_inc.status_code == 201
    expired_doc_id = up_expired_inc.json()["document"]["id"]
    past_exp = (date.today() - timedelta(days=5)).isoformat()
    patch_exp = await client.patch(
        f"/api/v1/documents/{expired_doc_id}/extraction",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "review_status": "CORRECTED",
            "normalized_data": {
                "annual_income_inr": 190000,
                "expiry_date": past_exp,
            },
        },
    )
    assert patch_exp.status_code == 200

    await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": doc_a_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_a_id},
                {"requirement_key": "INCOME_PROOF", "document_id": expired_doc_id},
            ]
        },
    )
    submit_expired = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert submit_expired.status_code == 422
    assert any(
        "expired" in item["reason"].lower()
        for item in submit_expired.json()["detail"]["missing_items"]
    )

    # Edge 5: Attach valid non-expired INCOME_PROOF, submit cleanly, then verify 409 state guards
    up_valid_inc = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token_a}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={"file": ("ok_inc.pdf", _make_pdf("INCOME CERTIFICATE\nValid"), "application/pdf")},
    )
    assert up_valid_inc.status_code == 201
    valid_doc_id = up_valid_inc.json()["document"]["id"]
    await client.post(
        f"/api/v1/profile/apply-extraction/{valid_doc_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"confirm_document": True},
    )

    await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "attachments": [
                {"requirement_key": "IDENTITY_PROOF", "document_id": doc_a_id},
                {"requirement_key": "ADDRESS_PROOF", "document_id": addr_a_id},
                {"requirement_key": "INCOME_PROOF", "document_id": valid_doc_id},
            ]
        },
    )
    submit_ok = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert submit_ok.status_code == 200

    # Editing non-Draft returns 409
    edit_after_submit = await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"form_data": {"full_name": "Should Fail"}},
    )
    assert edit_after_submit.status_code == 409

    # Responding to correction when not Action Required returns 409
    bad_correction = await client.post(
        f"/api/v1/applications/{app_id}/respond-correction",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"form_data": {"full_name": "Should Fail"}},
    )
    assert bad_correction.status_code == 409
