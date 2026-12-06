from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pymupdf
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Application, CitizenProfile, Document, DocumentExtraction, Service
from app.services.ocr_pipeline import compute_sha256
from app.services.storage import get_storage_backend

SERVICE_OUTPUT_DOC_TYPE: dict[str, tuple[str, str]] = {
    "income-certificate": ("INCOME_CERTIFICATE", "Official Income Certificate"),
    "domicile-certificate": ("DOMICILE_CERTIFICATE", "Official Domicile Certificate"),
    "ews-eligibility-certificate": ("EWS_CERTIFICATE", "EWS Eligibility Certificate"),
    "trade-licence-renewal": ("LICENCE_PERMIT", "Municipal Trade Licence"),
    "residential-building-permit": ("LICENCE_PERMIT", "Residential Renovation Permit"),
    "senior-citizen-card": ("BENEFIT_CARD", "Senior Citizen Assistance Card"),
    "welfare-pension-assistance": ("BENEFIT_CARD", "Welfare Pension Sanction Order"),
    "public-record-age-correction": ("AGE_PROOF", "Verified Age & DOB Extract"),
}


async def issue_official_certificate_to_vault(
    db: AsyncSession,
    *,
    app_row: Application,
    service: Service | None,
    officer_badge: str,
    decided_at: datetime | None = None,
) -> Document | None:
    """Mint a signed PDF certificate/permit into the Citizen's Vault upon Approval."""
    if app_row.issued_document_id is not None or service is None:
        return None
    mapping = SERVICE_OUTPUT_DOC_TYPE.get(service.slug)
    if mapping is None:
        return None

    doc_type, subtype = mapping
    issued_ts = decided_at or datetime.now(UTC)
    issue_date = issued_ts.date()
    expiry_date = issue_date + timedelta(days=365)

    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == app_row.citizen_id)
    )
    form_data = dict(app_row.form_data_json or {})
    holder_name = str(
        form_data.get("full_name") or (profile.full_name if profile else None) or "Citizen"
    )
    state_name = str(form_data.get("state") or (profile.state if profile else "") or "")
    district_name = str(form_data.get("district") or (profile.district if profile else "") or "")
    income_val = form_data.get("annual_income_inr")
    if income_val is None and profile and profile.annual_income_inr is not None:
        income_val = float(profile.annual_income_inr)

    lines = [
        "KINODOC DIGITAL CERTIFICATE (SYNTHETIC DEMONSTRATION)",
        f"Certificate / Permit : {service.name}",
        f"Issuing Department   : {service.department}",
        f"Reference Number     : {app_row.reference_number}",
        f"Holder Name          : {holder_name}",
        f"Jurisdiction         : {district_name}, {state_name}".strip(", "),
        f"Issue Date           : {issue_date.isoformat()}",
        f"Valid Until          : {expiry_date.isoformat()}",
        f"Approved By Badge    : {officer_badge}",
        f"Verify Online        : /verify/{app_row.reference_number}",
    ]
    if income_val is not None:
        lines.insert(6, f"Verified Annual Inc. : INR {income_val}")

    pdf = pymupdf.open()
    page = pdf.new_page()
    page.insert_text((56, 72), "\n".join(lines), fontsize=11)
    pdf_bytes = pdf.tobytes()

    sha256_hex = compute_sha256(pdf_bytes)
    filename = f"{service.slug}_{app_row.reference_number}.pdf"
    storage_key = f"issued/{app_row.citizen_id}/{uuid4().hex}_{filename}"
    await get_storage_backend().save_bytes(storage_key, pdf_bytes, "application/pdf")

    issued_doc = Document(
        citizen_id=app_row.citizen_id,
        document_type=doc_type,
        document_subtype=subtype,
        custom_label=f"{subtype} ({app_row.reference_number})",
        original_filename=filename,
        mime_type="application/pdf",
        size_bytes=len(pdf_bytes),
        sha256_hash=sha256_hex,
        storage_key=storage_key,
        processing_status="COMPLETED",
        verified_by_application_id=app_row.id,
        verified_at=issued_ts,
    )
    db.add(issued_doc)
    await db.flush()

    dob_val = form_data.get("date_of_birth") or (
        profile.date_of_birth.isoformat() if profile and profile.date_of_birth else None
    )
    norm_payload = {
        "document_type": doc_type,
        "document_subtype": subtype,
        "person_name": holder_name,
        "date_of_birth": dob_val,
        "annual_income_inr": float(income_val) if income_val is not None else None,
        "state": state_name or None,
        "district": district_name or None,
        "issue_date": issue_date.isoformat(),
        "expiry_date": expiry_date.isoformat(),
        "reference_number": app_row.reference_number,
        "issuer_badge": officer_badge,
    }
    db.add(
        DocumentExtraction(
            document_id=issued_doc.id,
            raw_text="\n".join(lines),
            extracted_data_json=norm_payload,
            normalized_data_json=norm_payload,
            confidence_scores_json={"issuer": 1.0},
            anomalies_json=[],
            review_status="CONFIRMED",
            reviewed_at=issued_ts,
            model_metadata_json={"issuer": "kinodoc-system", "officer_badge": officer_badge},
        )
    )
    app_row.issued_document_id = issued_doc.id
    return issued_doc
