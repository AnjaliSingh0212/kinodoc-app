from __future__ import annotations

import hashlib
import io
from pathlib import Path

import pymupdf
import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.seed import seed_database
from app.services.storage import get_storage_backend


def _make_sample_pdf(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


def _make_sample_png() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (120, 40), color=(240, 245, 255))
    img.save(buf, format="PNG")
    return buf.getvalue()


async def _login(client: AsyncClient, email: str, password: str) -> str:
    resp = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200
    return resp.json()["access_token"]


@pytest.mark.asyncio
async def test_document_upload_ocr_duplicate_and_isolation(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault"))
    monkeypatch.setenv("GEMINI_KEY_1", "")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    asha_token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")
    rohan_token = await _login(client, "rohan.demo@demo.kinodoc.in", "DemoCitizen@123")
    officer_token = await _login(client, "officer.demo@demo.kinodoc.in", "DemoOfficer@123")

    pdf_bytes = _make_sample_pdf(
        "INCOME CERTIFICATE\nName: Asha Deshmukh\nAnnual Income: INR 240000"
    )
    expected_sha = hashlib.sha256(pdf_bytes).hexdigest()

    # 1. Upload valid PDF
    up1 = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {asha_token}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={"file": ("../../evil_name.pdf", pdf_bytes, "application/pdf")},
    )
    assert up1.status_code == 201
    body1 = up1.json()
    assert body1["duplicate_warning"] is False
    doc1 = body1["document"]
    assert doc1["sha256_hash"] == expected_sha
    assert doc1["processing_status"] == "OCR_COMPLETED"
    assert "Asha Deshmukh" in (doc1["extraction"]["raw_text"] or "")
    assert ".." not in doc1["original_filename"]

    # 2. Download original bytes back
    dl = await client.get(
        f"/api/v1/documents/{doc1['id']}/file",
        headers={"Authorization": f"Bearer {asha_token}"},
    )
    assert dl.status_code == 200
    assert dl.content == pdf_bytes
    assert dl.headers.get("x-content-type-options") == "nosniff"

    # 3. Duplicate upload triggers warning
    up2 = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {asha_token}"},
        data={"document_type": "INCOME_CERTIFICATE"},
        files={"file": ("income_copy.pdf", pdf_bytes, "application/pdf")},
    )
    assert up2.status_code == 201
    body2 = up2.json()
    assert body2["duplicate_warning"] is True
    assert body2["document"]["duplicate_of_document_id"] == doc1["id"]

    # 4. Upload PNG image
    png_bytes = _make_sample_png()
    up_png = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {asha_token}"},
        data={"document_type": "IDENTITY_PROOF"},
        files={"file": ("id_card.png", png_bytes, "image/png")},
    )
    assert up_png.status_code == 201
    assert up_png.json()["document"]["mime_type"] == "image/png"

    # 5. Cross-citizen isolation & officer restriction
    rohan_list = await client.get(
        "/api/v1/documents",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert rohan_list.status_code == 200
    assert rohan_list.json()["total"] == 0

    rohan_get = await client.get(
        f"/api/v1/documents/{doc1['id']}",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert rohan_get.status_code == 404

    rohan_dl = await client.get(
        f"/api/v1/documents/{doc1['id']}/file",
        headers={"Authorization": f"Bearer {rohan_token}"},
    )
    assert rohan_dl.status_code == 404

    officer_up = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {officer_token}"},
        data={"document_type": "OTHER"},
        files={"file": ("test.png", png_bytes, "image/png")},
    )
    assert officer_up.status_code == 403


@pytest.mark.asyncio
async def test_invalid_files_and_ocr_failure_resilience(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("LOCAL_STORAGE_DIR", str(tmp_path / "vault2"))
    monkeypatch.setenv("GEMINI_KEY_1", "")
    monkeypatch.setenv("GEMINI_KEY_2", "")
    monkeypatch.setenv("GEMINI_KEY_3", "")
    get_settings.cache_clear()
    get_storage_backend.cache_clear()

    await seed_database(db_session)
    token = await _login(client, "asha.demo@demo.kinodoc.in", "DemoCitizen@123")

    # Spoofed extension / invalid magic bytes
    bad_pdf = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "OTHER"},
        files={"file": ("fake.pdf", b"not actually a pdf", "application/pdf")},
    )
    assert bad_pdf.status_code == 400

    # Corrupt PNG header
    corrupt_png = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "OTHER"},
        files={"file": ("broken.png", b"\x89PNG\r\n\x1a\nbroken", "image/png")},
    )
    assert corrupt_png.status_code == 400

    # Simulate OCR crash -> original file must still be preserved (NFR-005)
    async def _boom(*_args, **_kwargs):
        raise RuntimeError("Simulated OCR engine crash")

    monkeypatch.setattr("app.api.v1.documents.extract_raw_text", _boom)
    valid_pdf = _make_sample_pdf("Fallback preservation check")
    res = await client.post(
        "/api/v1/documents/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={"document_type": "OTHER"},
        files={"file": ("preserve.pdf", valid_pdf, "application/pdf")},
    )
    assert res.status_code == 201
    doc = res.json()["document"]
    assert doc["processing_status"] == "FAILED"

    dl = await client.get(
        f"/api/v1/documents/{doc['id']}/file",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert dl.status_code == 200
    assert dl.content == valid_pdf
