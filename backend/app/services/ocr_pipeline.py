from __future__ import annotations

import asyncio
import hashlib
import io
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pymupdf
import pytesseract
from PIL import Image, ImageFilter, ImageStat, UnidentifiedImageError

from app.core.config import get_settings

ALLOWED_DOCUMENT_TYPES = {
    "IDENTITY_PROOF",
    "ADDRESS_PROOF",
    "INCOME_PROOF",
    "SALARY_SLIP",
    "RESIDENCY_PROOF",
    "AGE_PROOF",
    "INCOME_CERTIFICATE",
    "DOMICILE_CERTIFICATE",
    "EWS_CERTIFICATE",
    "LICENCE_PERMIT",
    "BENEFIT_CARD",
    "OTHER",
}

ALLOWED_MIME_EXTENSIONS = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
}


class FileValidationError(ValueError):
    """Raised when an uploaded document fails type, size, or integrity checks."""


@dataclass(slots=True)
class ValidatedFile:
    mime_type: str
    extension: str
    size_bytes: int
    sha256_hash: str
    page_count: int


@dataclass(slots=True)
class OcrResult:
    raw_text: str
    extraction_method: str
    tesseract_available: bool
    page_count: int
    warnings: list[str] = field(default_factory=list)
    image_quality: dict[str, Any] = field(default_factory=dict)


_LAPLACIAN_KERNEL = ImageFilter.Kernel(
    (3, 3), [-1, -1, -1, -1, 8, -1, -1, -1, -1], scale=1, offset=128
)


def assess_image_quality(img: Image.Image) -> dict[str, Any]:
    """Deterministically measure scan sharpness (Laplacian variance) and contrast."""
    w, h = img.size
    if w < 64 or h < 64:
        return {"checked": False, "is_blurry": False, "is_low_contrast": False}
    gray = img.convert("L")
    lap_var = float(ImageStat.Stat(gray.filter(_LAPLACIAN_KERNEL)).var[0])
    contrast_std = float(ImageStat.Stat(gray).stddev[0])
    is_low_contrast = 0.0 < contrast_std < 4.5
    is_blurry = contrast_std > 0.0 and lap_var < 80.0
    return {
        "checked": True,
        "is_blurry": is_blurry,
        "is_low_contrast": is_low_contrast,
        "laplacian_var": round(lap_var, 2),
        "contrast_std": round(contrast_std, 2),
    }


def compute_sha256(data: bytes) -> str:
    """Compute SHA-256 hex digest from exact uploaded file bytes (SRS §6.4)."""
    return hashlib.sha256(data).hexdigest()


def _detect_mime_from_magic(data: bytes) -> str | None:
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return None


def validate_upload_bytes(data: bytes, max_bytes: int) -> ValidatedFile:
    """Validate non-empty size, magic bytes, and structural readability (FR-013, FR-014)."""
    if not data:
        raise FileValidationError("Uploaded file is empty.")
    if len(data) > max_bytes:
        raise FileValidationError(
            f"File exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB."
        )

    mime_type = _detect_mime_from_magic(data)
    if mime_type not in ALLOWED_MIME_EXTENSIONS:
        raise FileValidationError("Unsupported file format. Only PDF, JPG, and PNG are allowed.")

    page_count = 1
    if mime_type == "application/pdf":
        try:
            with pymupdf.open(stream=data, filetype="pdf") as doc:
                page_count = doc.page_count
                if page_count < 1:
                    raise FileValidationError("PDF document contains no pages.")
        except FileValidationError:
            raise
        except Exception as exc:
            raise FileValidationError("Corrupted or unreadable PDF document.") from exc
    else:
        try:
            with Image.open(io.BytesIO(data)) as img:
                img.verify()
        except (UnidentifiedImageError, OSError, SyntaxError) as exc:
            raise FileValidationError("Corrupted or unreadable image file.") from exc

    return ValidatedFile(
        mime_type=mime_type,
        extension=ALLOWED_MIME_EXTENSIONS[mime_type],
        size_bytes=len(data),
        sha256_hash=compute_sha256(data),
        page_count=page_count,
    )


def _find_tesseract_binary() -> str | None:
    settings = get_settings()
    candidates = [
        settings.tesseract_cmd,
        shutil.which("tesseract"),
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return candidate
    return None


def _run_ocr_sync(data: bytes, mime_type: str) -> OcrResult:
    tesseract_bin = _find_tesseract_binary()
    tesseract_available = tesseract_bin is not None
    if tesseract_bin:
        pytesseract.pytesseract.tesseract_cmd = tesseract_bin

    warnings: list[str] = []
    chunks: list[str] = []

    if mime_type == "application/pdf":
        quality_summary: dict[str, Any] = {}
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            page_count = doc.page_count
            used_tesseract = False
            for idx, page in enumerate(doc):
                embedded_text = (page.get_text("text") or "").strip()
                if len(embedded_text) >= 20:
                    chunks.append(embedded_text)
                    continue

                pix = page.get_pixmap(dpi=150)
                page_img = Image.open(io.BytesIO(pix.tobytes("png")))
                if idx == 0 and not embedded_text:
                    quality_summary = assess_image_quality(page_img)
                if tesseract_available:
                    ocr_txt = pytesseract.image_to_string(page_img).strip()
                    if ocr_txt:
                        chunks.append(ocr_txt)
                    used_tesseract = True
                else:
                    if embedded_text:
                        chunks.append(embedded_text)
                    warnings.append(
                        f"Page {idx + 1} has sparse embedded text and Tesseract OCR binary is "
                        "not installed; multimodal AI extraction recommended."
                    )

        method = "pymupdf+tesseract" if used_tesseract else "pymupdf"
        return OcrResult(
            raw_text="\n\n".join(chunks).strip(),
            extraction_method=method,
            tesseract_available=tesseract_available,
            page_count=page_count,
            warnings=warnings,
            image_quality=quality_summary,
        )

    # Image (PNG / JPEG)
    with Image.open(io.BytesIO(data)) as img:
        quality_summary = assess_image_quality(img)
        if tesseract_available:
            text = pytesseract.image_to_string(img).strip()
            return OcrResult(
                raw_text=text,
                extraction_method="tesseract",
                tesseract_available=True,
                page_count=1,
                warnings=warnings,
                image_quality=quality_summary,
            )

    warnings.append(
        "Tesseract OCR binary is not installed on host; raw OCR skipped pending AI extraction."
    )
    return OcrResult(
        raw_text="",
        extraction_method="none",
        tesseract_available=False,
        page_count=1,
        warnings=warnings,
        image_quality=quality_summary,
    )


async def extract_raw_text(data: bytes, mime_type: str) -> OcrResult:
    """Extract raw text via PyMuPDF and optional Tesseract OCR without blocking event loop."""
    return await asyncio.to_thread(_run_ocr_sync, data, mime_type)
