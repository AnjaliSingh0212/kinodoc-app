from __future__ import annotations

from datetime import UTC, datetime
from pathlib import PurePath
from uuid import UUID, uuid4

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.agents.document_agent import run_document_standardization
from app.api.deps import require_citizen
from app.core.config import get_settings
from app.core.state_machine import DOCUMENT_PROCESSING_SM, EXTRACTION_REVIEW_SM
from app.db.session import get_db
from app.models import AuditLog, CitizenProfile, Document, DocumentExtraction, User
from app.schemas.document import (
    DocumentExtractionSummary,
    DocumentListResponse,
    DocumentSummary,
    DocumentUploadResponse,
    ExtractionReviewRequest,
)
from app.services.ocr_pipeline import (
    ALLOWED_DOCUMENT_TYPES,
    ALLOWED_MIME_EXTENSIONS,
    FileValidationError,
    extract_raw_text,
    validate_upload_bytes,
)
from app.services.storage import StorageError, get_storage_backend

router = APIRouter(prefix="/documents", tags=["Documents"])


def to_document_summary(doc: Document) -> DocumentSummary:
    ext_summary = None
    if doc.extraction is not None:
        ext = doc.extraction
        ext_summary = DocumentExtractionSummary(
            id=ext.id,
            raw_text=ext.raw_text,
            extracted_data=ext.extracted_data_json,
            normalized_data=ext.normalized_data_json,
            confidence_scores=ext.confidence_scores_json,
            anomalies=ext.anomalies_json,
            review_status=ext.review_status,
            reviewed_at=ext.reviewed_at,
            model_metadata=ext.model_metadata_json,
            updated_at=ext.updated_at,
        )
    return DocumentSummary(
        id=doc.id,
        citizen_id=doc.citizen_id,
        document_type=doc.document_type,
        document_subtype=doc.document_subtype,
        custom_label=doc.custom_label,
        original_filename=doc.original_filename,
        mime_type=doc.mime_type,
        size_bytes=doc.size_bytes,
        sha256_hash=doc.sha256_hash,
        processing_status=doc.processing_status,
        processing_error=doc.processing_error,
        duplicate_of_document_id=doc.duplicate_of_document_id,
        verified_by_application_id=doc.verified_by_application_id,
        verified_at=doc.verified_at,
        created_at=doc.created_at,
        extraction=ext_summary,
    )


def _sanitize_filename(raw_name: str | None, fallback_ext: str) -> str:
    if not raw_name:
        return f"document.{fallback_ext}"
    leaf = PurePath(raw_name).name.strip()
    safe = "".join(ch if ch.isalnum() or ch in ("-", "_", ".") else "_" for ch in leaf)
    return safe[:200] or f"document.{fallback_ext}"


async def _run_extraction_and_ai(
    *,
    doc: Document,
    extraction: DocumentExtraction,
    raw_bytes: bytes,
    extension: str,
) -> None:
    """Run deterministic OCR followed by gemini-3.1-flash-lite standardization if configured."""
    settings = get_settings()
    try:
        ocr_out = await extract_raw_text(raw_bytes, doc.mime_type)
    except Exception as exc:
        doc.processing_status = DOCUMENT_PROCESSING_SM.transition(
            entity_id=str(doc.id),
            current=doc.processing_status,
            target="FAILED",
            note="ocr_error",
        )
        doc.processing_error = f"OCR extraction error: {exc}"
        extraction.raw_text = None
        extraction.anomalies_json = [
            "Raw OCR extraction failed; original file preserved for retry."
        ]
        extraction.model_metadata_json = {"error": str(exc)}
        return

    extraction.raw_text = ocr_out.raw_text or None
    anomalies = list(ocr_out.warnings)
    metadata: dict = {
        "extraction_method": ocr_out.extraction_method,
        "tesseract_available": ocr_out.tesseract_available,
        "page_count": ocr_out.page_count,
        "image_quality": ocr_out.image_quality,
    }

    if not settings.gemini_account_keys:
        doc.processing_status = DOCUMENT_PROCESSING_SM.transition(
            entity_id=str(doc.id),
            current=doc.processing_status,
            target="OCR_COMPLETED",
        )
        doc.processing_error = None
        extraction.anomalies_json = anomalies
        extraction.model_metadata_json = metadata
        return

    try:
        ai_res = await run_document_standardization(
            file_bytes=raw_bytes,
            mime_type=doc.mime_type,
            extension=extension,
            raw_text=ocr_out.raw_text,
            requested_document_type=doc.document_type,
            image_quality=ocr_out.image_quality,
        )
        doc.processing_status = DOCUMENT_PROCESSING_SM.transition(
            entity_id=str(doc.id),
            current=doc.processing_status,
            target="COMPLETED",
        )
        doc.processing_error = None
        if doc.document_type == "AUTO":
            detected = str(ai_res.normalized_data.get("document_type") or "OTHER").upper()
            doc.document_type = detected if detected in ALLOWED_DOCUMENT_TYPES else "OTHER"
        subtype = ai_res.normalized_data.get("document_subtype")
        if subtype:
            doc.document_subtype = str(subtype)[:80]
        extraction.extracted_data_json = ai_res.extracted_data
        extraction.normalized_data_json = ai_res.normalized_data
        extraction.confidence_scores_json = ai_res.confidence_scores
        extraction.anomalies_json = anomalies + ai_res.anomalies
        extraction.model_metadata_json = {**metadata, **ai_res.model_metadata}
    except Exception as exc:
        if doc.document_type == "AUTO":
            doc.document_type = "OTHER"
        doc.processing_status = DOCUMENT_PROCESSING_SM.transition(
            entity_id=str(doc.id),
            current=doc.processing_status,
            target="AI_FAILED",
            note="ai_error",
        )
        doc.processing_error = f"AI standardization error: {exc}"
        anomalies.append(
            "AI standardization failed; raw OCR and original file preserved for retry."
        )
        extraction.anomalies_json = anomalies
        extraction.model_metadata_json = {**metadata, "ai_error": str(exc)}


def _compute_profile_diff(
    profile: CitizenProfile | None, norm: dict
) -> dict[str, dict[str, object]]:
    """Compare normalized extraction fields against CitizenProfile for 1-tap diff confirmation."""
    field_map = {
        "full_name": norm.get("person_name"),
        "date_of_birth": norm.get("date_of_birth"),
        "gender": norm.get("gender"),
        "annual_income_inr": norm.get("annual_income_inr"),
        "state": norm.get("state"),
        "district": norm.get("district"),
        "address_line": norm.get("address"),
        "pincode": norm.get("pincode"),
        "residency_years": norm.get("residency_years"),
    }
    diff: dict[str, dict[str, object]] = {}
    for pkey, extracted_val in field_map.items():
        if extracted_val is None or extracted_val == "":
            continue
        cur = getattr(profile, pkey, None) if profile is not None else None
        if cur is not None and hasattr(cur, "isoformat"):
            cur = cur.isoformat()
        elif pkey == "annual_income_inr" and cur is not None:
            cur = float(cur)
        if cur is None or cur == "":
            status_tag = "new"
        elif str(cur).strip().lower() == str(extracted_val).strip().lower():
            status_tag = "match"
        else:
            status_tag = "conflict"
        diff[pkey] = {"current": cur, "extracted": extracted_val, "status": status_tag}
    return diff


async def upload_document_for_citizen(
    db: AsyncSession,
    *,
    citizen_id: UUID,
    file: UploadFile,
    document_type: str,
    custom_label: str | None,
    actor_user: User,
    actor_role: str = "citizen",
) -> DocumentUploadResponse:
    doc_type_norm = document_type.strip().upper()
    if doc_type_norm != "AUTO" and doc_type_norm not in ALLOWED_DOCUMENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported document_type. Allowed: {sorted(ALLOWED_DOCUMENT_TYPES)} or AUTO",
        )
    cleaned_label = custom_label.strip()[:120] if custom_label and custom_label.strip() else None

    settings = get_settings()
    raw_bytes = await file.read(settings.max_upload_bytes + 1)
    try:
        validated = validate_upload_bytes(raw_bytes, settings.max_upload_bytes)
    except FileValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    existing_dup = await db.scalar(
        select(Document)
        .where(Document.citizen_id == citizen_id, Document.sha256_hash == validated.sha256_hash)
        .order_by(Document.created_at.asc())
    )

    doc_id = uuid4()
    storage_key = f"vault/{citizen_id}/{doc_id}.{validated.extension}"
    storage = get_storage_backend()
    try:
        await storage.save_bytes(storage_key, raw_bytes, validated.mime_type)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document storage is temporarily unavailable.",
        ) from exc

    safe_name = _sanitize_filename(file.filename, validated.extension)
    doc = Document(
        id=doc_id,
        citizen_id=citizen_id,
        document_type=doc_type_norm,
        custom_label=cleaned_label,
        original_filename=safe_name,
        mime_type=validated.mime_type,
        size_bytes=validated.size_bytes,
        sha256_hash=validated.sha256_hash,
        storage_key=storage_key,
        processing_status="PROCESSING",
        uploaded_by_user_id=actor_user.id,
        duplicate_of_document_id=existing_dup.id if existing_dup is not None else None,
    )
    db.add(doc)
    await db.flush()

    extraction = DocumentExtraction(document_id=doc.id, review_status="PENDING")
    await _run_extraction_and_ai(
        doc=doc,
        extraction=extraction,
        raw_bytes=raw_bytes,
        extension=validated.extension,
    )
    if doc.document_type == "AUTO":
        doc.document_type = "OTHER"

    db.add(extraction)
    db.add(
        AuditLog(
            actor_id=actor_user.id,
            actor_role=actor_role,
            action="document.uploaded",
            resource_type="document",
            resource_id=str(doc.id),
            metadata_json={
                "citizen_id": str(citizen_id),
                "document_type": doc.document_type,
                "custom_label": doc.custom_label,
                "sha256_hash": validated.sha256_hash,
                "duplicate_detected": existing_dup is not None,
                "processing_status": doc.processing_status,
            },
        )
    )
    await db.commit()

    refreshed = await db.scalar(
        select(Document).options(selectinload(Document.extraction)).where(Document.id == doc.id)
    )
    assert refreshed is not None
    profile = await db.scalar(
        select(CitizenProfile).where(CitizenProfile.citizen_id == citizen_id)
    )
    norm_data = dict(refreshed.extraction.normalized_data_json) if refreshed.extraction else {}
    profile_diff = _compute_profile_diff(profile, norm_data) if norm_data else {}

    dup_notice = None
    if existing_dup is not None:
        dup_date = existing_dup.created_at.date().isoformat()
        dup_notice = (
            f"Exact byte-identical file already exists in your vault "
            f"('{existing_dup.original_filename}', uploaded {dup_date})."
        )

    return DocumentUploadResponse(
        document=to_document_summary(refreshed),
        duplicate_warning=existing_dup is not None,
        duplicate_notice=dup_notice,
        profile_diff=profile_diff,
    )


@router.post("/upload", response_model=DocumentUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    document_type: str = Form("AUTO"),
    custom_label: str | None = Form(None),
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> DocumentUploadResponse:
    assert current_user.citizen is not None
    return await upload_document_for_citizen(
        db,
        citizen_id=current_user.citizen.id,
        file=file,
        document_type=document_type,
        custom_label=custom_label,
        actor_user=current_user,
        actor_role="citizen",
    )


@router.get("", response_model=DocumentListResponse)
async def list_my_documents(
    document_type: str | None = Query(default=None),
    search: str | None = Query(default=None),
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> DocumentListResponse:
    citizen = current_user.citizen
    assert citizen is not None

    stmt = (
        select(Document)
        .options(selectinload(Document.extraction))
        .where(Document.citizen_id == citizen.id)
        .order_by(desc(Document.created_at))
    )
    if document_type:
        stmt = stmt.where(Document.document_type == document_type.strip().upper())
    if search:
        stmt = stmt.where(Document.original_filename.ilike(f"%{search.strip()}%"))

    rows = (await db.scalars(stmt)).all()
    items = [to_document_summary(r) for r in rows]
    return DocumentListResponse(items=items, total=len(items))


@router.get("/{document_id}", response_model=DocumentSummary)
async def get_document_detail(
    document_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> DocumentSummary:
    citizen = current_user.citizen
    assert citizen is not None

    doc = await db.scalar(
        select(Document)
        .options(selectinload(Document.extraction))
        .where(Document.id == document_id, Document.citizen_id == citizen.id)
    )
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    return to_document_summary(doc)


@router.post("/{document_id}/reprocess", response_model=DocumentSummary)
async def reprocess_document(
    document_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> DocumentSummary:
    citizen = current_user.citizen
    assert citizen is not None

    doc = await db.scalar(
        select(Document)
        .options(selectinload(Document.extraction))
        .where(Document.id == document_id, Document.citizen_id == citizen.id)
    )
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    storage = get_storage_backend()
    try:
        raw_bytes = await storage.read_bytes(doc.storage_key)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored document file unavailable for reprocessing.",
        ) from exc

    if doc.extraction is None:
        doc.extraction = DocumentExtraction(document_id=doc.id, review_status="PENDING")
        db.add(doc.extraction)

    ext = ALLOWED_MIME_EXTENSIONS.get(doc.mime_type, "pdf")
    doc.processing_status = DOCUMENT_PROCESSING_SM.transition(
        entity_id=str(doc.id),
        current=doc.processing_status,
        target="PROCESSING",
        note="reprocess",
    )
    doc.extraction.review_status = EXTRACTION_REVIEW_SM.transition(
        entity_id=str(doc.id),
        current=doc.extraction.review_status,
        target="PENDING",
        note="reprocess",
    )
    doc.extraction.reviewed_at = None
    await _run_extraction_and_ai(
        doc=doc,
        extraction=doc.extraction,
        raw_bytes=raw_bytes,
        extension=ext,
    )
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="document.reprocessed",
            resource_type="document",
            resource_id=str(doc.id),
            metadata_json={"processing_status": doc.processing_status},
        )
    )
    await db.commit()
    await db.refresh(doc)
    return to_document_summary(doc)


@router.patch("/{document_id}/extraction", response_model=DocumentSummary)
async def review_document_extraction(
    document_id: UUID,
    payload: ExtractionReviewRequest,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> DocumentSummary:
    citizen = current_user.citizen
    assert citizen is not None

    doc = await db.scalar(
        select(Document)
        .options(selectinload(Document.extraction))
        .where(Document.id == document_id, Document.citizen_id == citizen.id)
    )
    if doc is None or doc.extraction is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    doc.extraction.normalized_data_json = payload.normalized_data
    if payload.document_type is not None:
        dt = payload.document_type.strip().upper()
        if dt not in ALLOWED_DOCUMENT_TYPES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Unsupported document_type. Allowed: {sorted(ALLOWED_DOCUMENT_TYPES)}",
            )
        doc.document_type = dt
    if payload.custom_label is not None:
        doc.custom_label = payload.custom_label.strip()[:120] or None
    target_review = "CORRECTED" if payload.is_corrected else "CONFIRMED"
    doc.extraction.review_status = EXTRACTION_REVIEW_SM.transition(
        entity_id=str(doc.id),
        current=doc.extraction.review_status,
        target=target_review,
    )
    doc.extraction.reviewed_at = datetime.now(UTC)
    db.add(
        AuditLog(
            actor_id=current_user.id,
            actor_role="citizen",
            action="document.extraction_reviewed",
            resource_type="document",
            resource_id=str(doc.id),
            metadata_json={"review_status": doc.extraction.review_status},
        )
    )
    await db.commit()
    await db.refresh(doc)
    return to_document_summary(doc)


@router.get("/{document_id}/file")
async def download_document_file(
    document_id: UUID,
    current_user: User = Depends(require_citizen),
    db: AsyncSession = Depends(get_db),
) -> Response:
    citizen = current_user.citizen
    assert citizen is not None

    doc = await db.scalar(
        select(Document).where(Document.id == document_id, Document.citizen_id == citizen.id)
    )
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    storage = get_storage_backend()
    try:
        content = await storage.read_bytes(doc.storage_key)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored document file unavailable.",
        ) from exc

    return Response(
        content=content,
        media_type=doc.mime_type,
        headers={
            "Content-Disposition": f'inline; filename="{doc.original_filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )
