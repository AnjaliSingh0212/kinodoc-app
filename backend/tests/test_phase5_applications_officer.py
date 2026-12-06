from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.seed import seed_database
from app.integrations.n8n import build_n8n_signature, dispatch_workflow_event
from app.models import AuditLog, WorkflowEventLog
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
async def test_n8n_idempotency_and_hmac_signature(db_session: AsyncSession) -> None:
    sig1 = build_n8n_signature(b'{"a":1}', "secret")
    sig2 = build_n8n_signature(b'{"a":1}', "secret")
    assert sig1 == sig2 and len(sig1) == 64

    ev1 = await dispatch_workflow_event(
        db_session,
        event_type="application.submitted",
        application_id=None,
        idempotency_key="idem-test-unique-001",
        payload={"reference_number": "KND-2026-TEST01"},
        timeout_seconds=0.5,
    )
    await db_session.commit()
    assert ev1.status == "FAILED"  # no local n8n listener running during unit test
    assert ev1.attempts == 1

    # Second dispatch with same idempotency key must be deduplicated (FR-066)
    ev2 = await dispatch_workflow_event(
        db_session,
        event_type="application.submitted",
        application_id=None,
        idempotency_key="idem-test-unique-001",
        payload={"reference_number": "KND-2026-TEST01"},
        timeout_seconds=0.5,
    )
    assert ev2.id == ev1.id
    assert ev2.attempts == 1


@pytest.mark.asyncio
async def test_full_application_correction_and_officer_decision_lifecycle(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault_phase5"))
    monkeypatch.setenv("GEMINI_KEY_1", "")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    asha_token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    rohan_token = await _login(client, "rohan.demo@demo.kinodoc.in", "DemoCitizen@123")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    # Upload 3 required documents for Asha
    doc_ids: dict[str, str] = {}
    for req_key, doc_type in (
        ("IDENTITY_PROOF", "IDENTITY_PROOF"),
        ("ADDRESS_PROOF", "ADDRESS_PROOF"),
        ("INCOME_PROOF", "INCOME_CERTIFICATE"),
    ):
        up = await client.post(
            "/api/v1/documents/upload",
            headers={"Authorization": f"Bearer {asha_token}"},
            data={"document_type": doc_type},
            files={"file": (f"{req_key.lower()}.pdf", _make_pdf(req_key), "application/pdf")},
        )
        assert up.status_code == 201
        doc_id = up.json()["document"]["id"]
        doc_ids[req_key] = doc_id
        conf = await client.post(
            f"/api/v1/profile/apply-extraction/{doc_id}",
            headers={"Authorization": f"Bearer {asha_token}"},
            json={"confirm_document": True},
        )
        assert conf.status_code == 200

    # 1. Prefill without consent must be rejected (FR-012)
    no_consent = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": False,
        },
    )
    assert no_consent.status_code == 409

    # 2. Create Draft with consent & prefill
    draft = await client.post(
        "/api/v1/applications",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={
            "service_slug": "income-certificate",
            "prefill_from_profile": True,
            "consent_confirmed": True,
        },
    )
    assert draft.status_code == 201
    app_data = draft.json()
    app_id = app_data["id"]
    assert app_data["reference_number"].startswith("KND-")
    assert app_data["status"] == "Draft"
    assert app_data["consent_record_id"] is not None
    assert app_data["form_data"]["full_name"] == "Asha Deshmukh"

    # 3. Submit without mandatory attachments -> 422 (FR-038)
    incomplete_submit = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert incomplete_submit.status_code == 422

    # 4. Attach documents and submit -> transitions to Ready for Review even if n8n fails (FR-065)
    patched = await client.patch(
        f"/api/v1/applications/{app_id}",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={
            "attachments": [{"requirement_key": k, "document_id": v} for k, v in doc_ids.items()]
        },
    )
    assert patched.status_code == 200
    assert len(patched.json()["attachments"]) == 3

    submitted = await client.post(
        f"/api/v1/applications/{app_id}/submit",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert submitted.status_code == 200
    sub_body = submitted.json()
    assert sub_body["status"] == "Ready for Review"
    assert sub_body["ai_findings"]["is_preliminary_ai"] is True
    assert len(sub_body["history"]) >= 4  # Draft -> Submitted -> Processing -> Ready for Review

    # Verify WorkflowEventLog recorded the n8n attempt without blocking status
    wf_rows = (
        await db_session.scalars(
            select(WorkflowEventLog).where(WorkflowEventLog.application_id == app_id)
        )
    ).all()
    assert len(wf_rows) >= 1

    # 5. Cross-citizen & officer boundary checks (AC-014)
    assert (
        await client.get(
            f"/api/v1/applications/{app_id}",
            headers={"Authorization": f"Bearer {rohan_token}"},
        )
    ).status_code == 404
    assert (
        await client.get(
            "/api/v1/officer/applications",
            headers={"Authorization": f"Bearer {asha_token}"},
        )
    ).status_code == 403

    # 6. Officer dashboard, queue, workspace & file inspection
    dash = await client.get(
        "/api/v1/officer/dashboard",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert dash.status_code == 200
    assert dash.json()["ready_for_review"] >= 1

    ws = await client.get(
        f"/api/v1/officer/applications/{app_id}",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert ws.status_code == 200
    assert ws.json()["latest_eligibility"]["outcome"] == "Eligible"
    assert ws.json()["latest_eligibility"]["is_deterministic_rule"] is True

    doc_dl = await client.get(
        f"/api/v1/officer/applications/{app_id}/documents/{doc_ids['IDENTITY_PROOF']}/file",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert doc_dl.status_code == 200

    # 7. Officer claims -> requests correction (Action Required)
    claim = await client.post(
        f"/api/v1/officer/applications/{app_id}/claim",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert claim.status_code == 200
    assert claim.json()["status"] == "Under Review"

    corr_req = await client.post(
        f"/api/v1/officer/applications/{app_id}/request-correction",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"remarks": "Please confirm district name matches address proof."},
    )
    assert corr_req.status_code == 200
    assert corr_req.json()["status"] == "Action Required"

    # Citizen sees notification and responds
    notifs = await client.get(
        "/api/v1/notifications",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert notifs.status_code == 200
    assert any(n["type"] == "correction_requested" for n in notifs.json())

    corr_resp = await client.post(
        f"/api/v1/applications/{app_id}/respond-correction",
        headers={"Authorization": f"Bearer {asha_token}"},
        json={
            "form_data": {"district": "Pune"},
            "citizen_note": "Confirmed Pune district on address proof.",
        },
    )
    assert corr_resp.status_code == 200
    assert corr_resp.json()["status"] == "Ready for Review"

    # 8. Officer rejection requires remarks (FR-059), then approves
    bad_reject = await client.post(
        f"/api/v1/officer/applications/{app_id}/decision",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"decision": "Rejected", "remarks": ""},
    )
    assert bad_reject.status_code == 422

    approved = await client.post(
        f"/api/v1/officer/applications/{app_id}/decision",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"decision": "Approved", "remarks": "All documents and rules verified."},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "Approved"

    # Terminal state cannot be mutated (BR-009 / state machine)
    re_reject = await client.post(
        f"/api/v1/officer/applications/{app_id}/decision",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={"decision": "Rejected", "remarks": "Cannot override approved terminal record."},
    )
    assert re_reject.status_code == 409

    # AuditLog recorded officer actions (AC-013)
    audits = await client.get(
        "/api/v1/officer/audit-logs",
        headers={"Authorization": f"Bearer {officer_token}"},
    )
    assert audits.status_code == 200
    actions = {a["action"] for a in audits.json()}
    assert {
        "officer.viewed_application",
        "officer.inspected_document",
        "officer.claimed_application",
        "officer.requested_correction",
        "officer.decision_approved",
    }.issubset(actions)

    db_audit_count = len(
        (await db_session.scalars(select(AuditLog).where(AuditLog.resource_id == app_id))).all()
    )
    assert db_audit_count >= 5
