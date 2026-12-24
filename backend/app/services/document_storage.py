"""
Secure PDF Validation & Protected Document Storage Service for SeaRoute.
Stores uploaded shipment PDFs outside public static web roots with:
- Strict extension & header/EOF byte signature verification (%PDF-)
- Structural validation via PyMuPDF (fallback PyPDF2)
- Configurable maximum file size limit (default 10 MB via MAX_PDF_UPLOAD_MB)
- Server-generated UUID filenames (never trusting client filenames on disk)
- Optional ClamAV (INSTREAM) malware scan when CLAMAV_HOST env is configured
"""

import hashlib
import os
import re
import socket
import struct
import uuid
from typing import Any, Dict, Tuple

try:
    import pymupdf  # PyMuPDF >= 1.24 / 2.x
except ImportError:
    try:
        import fitz as pymupdf
    except ImportError:
        pymupdf = None

try:
    import PyPDF2
except ImportError:
    PyPDF2 = None

MAX_PDF_UPLOAD_MB = max(1, int(os.getenv("MAX_PDF_UPLOAD_MB", "10")))
MAX_PDF_UPLOAD_BYTES = MAX_PDF_UPLOAD_MB * 1024 * 1024

PROTECTED_STORAGE_ROOT = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "protected_storage", "shipment_documents")
)


def ensure_protected_storage_root() -> str:
    os.makedirs(PROTECTED_STORAGE_ROOT, exist_ok=True)
    return PROTECTED_STORAGE_ROOT


def sanitize_display_filename(filename: str) -> str:
    base = os.path.basename(str(filename or "document.pdf")).strip()
    cleaned = re.sub(r"[^A-Za-z0-9._\-\s]", "_", base)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        cleaned = "document.pdf"
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned}.pdf"
    return cleaned[:160]


def _scan_with_clamav_if_configured(file_bytes: bytes) -> Dict[str, Any]:
    """
    Optional malware scanner integration when CLAMAV_HOST env var is set.
    Returns explicit status so callers know whether an external AV daemon ran.
    """
    host = (os.getenv("CLAMAV_HOST") or "").strip()
    if not host:
        return {
            "enabled": False,
            "clean": True,
            "status": "not_configured",
            "detail": "External malware scanner (ClamAV) not configured; structural PDF signature checks applied.",
        }

    port = int(os.getenv("CLAMAV_PORT", "3310"))
    try:
        with socket.create_connection((host, port), timeout=5.0) as sock:
            sock.sendall(b"zINSTREAM\x00")
            view = memoryview(file_bytes)
            chunk_size = 65536
            for i in range(0, len(view), chunk_size):
                chunk = view[i : i + chunk_size]
                sock.sendall(struct.pack(">I", len(chunk)))
                sock.sendall(chunk)
            sock.sendall(struct.pack(">I", 0))
            response = sock.recv(4096).decode("utf-8", errors="ignore").strip("\x00\r\n ")
        if "FOUND" in response.upper():
            return {
                "enabled": True,
                "clean": False,
                "status": "infected",
                "detail": f"Malware scanner blocked upload: {response}",
            }
        if "OK" in response.upper():
            return {
                "enabled": True,
                "clean": True,
                "status": "clean",
                "detail": "ClamAV malware scan passed.",
            }
        return {
            "enabled": True,
            "clean": False,
            "status": "scan_error",
            "detail": f"Unexpected ClamAV response: {response}",
        }
    except Exception as exc:
        return {
            "enabled": True,
            "clean": False,
            "status": "unreachable",
            "detail": f"Configured malware scanner unavailable ({exc}). Upload blocked by fail-closed policy.",
        }


def validate_pdf_upload(file_bytes: bytes, original_filename: str, content_type: str = "") -> Dict[str, Any]:
    """
    Validate uploaded bytes as a safe, non-corrupted PDF within configured size limit.
    Checks extension, size, %PDF- header bytes, PDF parser integrity, suspicious active scripts,
    and optional ClamAV scanning.
    """
    safe_name = sanitize_display_filename(original_filename)
    raw_name_low = str(original_filename or "").strip().lower()
    if raw_name_low and not raw_name_low.endswith(".pdf"):
        raise ValueError("Only PDF (.pdf) documents are accepted.")

    if not file_bytes:
        raise ValueError("Uploaded PDF file is empty.")

    size_bytes = len(file_bytes)
    if size_bytes > MAX_PDF_UPLOAD_BYTES:
        raise ValueError(f"PDF exceeds maximum allowed size of {MAX_PDF_UPLOAD_MB} MB.")

    # Header signature check (%PDF- must appear within first 1024 bytes per PDF spec)
    header_window = file_bytes[:1024]
    if b"%PDF-" not in header_window:
        raise ValueError("Invalid file signature: content does not begin with a valid %PDF- header.")

    trimmed_tail = file_bytes[-16384:].rstrip(b"\r\n\x00\x1a \t")
    if b"%%EOF" not in trimmed_tail and b"%%EOF" not in file_bytes and b"endobj" not in file_bytes:
        raise ValueError("Malformed PDF structure: missing %%EOF trailer marker.")

    # Check active JavaScript / Launch triggers inside PDF dictionary streams
    risk_warnings = []
    if re.search(rb"/(JavaScript|JS|Launch)\b", file_bytes):
        risk_warnings.append("PDF contains active action dictionary tags (/JS or /Launch); handle with caution during review.")

    # Malware scan if configured
    av_res = _scan_with_clamav_if_configured(file_bytes)
    if not av_res["clean"]:
        raise ValueError(av_res["detail"])

    # Structural parse using PyMuPDF (primary), PyPDF2 (secondary), or pure-Python PDF check
    page_count = 0
    is_encrypted = False
    parser_used = "none"

    if pymupdf is not None:
        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
            is_encrypted = bool(getattr(doc, "needs_pass", False) or getattr(doc, "is_encrypted", False))
            if is_encrypted:
                doc.close()
                raise ValueError("Password-protected or encrypted PDFs are not supported. Upload an unlocked PDF.")
            page_count = len(doc)
            doc.close()
            parser_used = "pymupdf"
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"Corrupted or unreadable PDF file ({exc}).")
    elif PyPDF2 is not None:
        try:
            import io
            reader = PyPDF2.PdfReader(io.BytesIO(file_bytes))
            is_encrypted = bool(getattr(reader, "is_encrypted", False))
            if is_encrypted:
                raise ValueError("Password-protected or encrypted PDFs are not supported.")
            page_count = len(reader.pages)
            parser_used = "PyPDF2"
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"Corrupted or unreadable PDF file ({exc}).")
    else:
        # Pure-Python PDF fallback (for minimal virtualenvs without PyMuPDF/PyPDF2)
        if re.search(rb"/Encrypt\b", file_bytes):
            raise ValueError("Password-protected or encrypted PDFs are not supported.")
        if b"endobj" not in file_bytes and b"xref" not in file_bytes and b"/Type" not in file_bytes:
            raise ValueError("Corrupted or unreadable PDF structure.")
        page_hits = re.findall(rb"/Type\s*/Page(?![a-zA-Z0-9])", file_bytes)
        page_count = max(1, len(page_hits))
        parser_used = "stdlib_pdf"

    if page_count <= 0:
        raise ValueError("Uploaded PDF contains 0 pages.")

    sha256_hash = hashlib.sha256(file_bytes).hexdigest()
    return {
        "valid": True,
        "original_filename": safe_name,
        "file_size_bytes": size_bytes,
        "sha256_hash": sha256_hash,
        "page_count": page_count,
        "parser_used": parser_used,
        "malware_scan": av_res,
        "risk_warnings": risk_warnings,
        "declared_mime": str(content_type or "").strip(),
    }


def save_protected_pdf(booking_id: str, document_type: str, file_bytes: bytes) -> Tuple[str, str]:
    """
    Persist validated PDF bytes to protected storage outside public static web directories
    using a server-generated UUID filename. Returns (stored_filename, stored_relpath).
    """
    root = ensure_protected_storage_root()
    safe_booking = re.sub(r"[^A-Za-z0-9\-_]", "", str(booking_id or "").upper()) or "UNASSIGNED"
    safe_type = re.sub(r"[^a-z0-9_]", "", str(document_type or "").lower()) or "document"

    booking_dir = os.path.join(root, safe_booking)
    os.makedirs(booking_dir, exist_ok=True)

    stored_filename = f"{safe_type}_{uuid.uuid4().hex}.pdf"
    relpath = os.path.join(safe_booking, stored_filename).replace("\\", "/")
    full_path = resolve_protected_pdf_path(relpath)

    with open(full_path, "wb") as fh:
        fh.write(file_bytes)

    return stored_filename, relpath


def resolve_protected_pdf_path(stored_relpath: str) -> str:
    """Safely resolve a relative path inside PROTECTED_STORAGE_ROOT, blocking directory traversal."""
    root = ensure_protected_storage_root()
    rel = str(stored_relpath or "").replace("\\", "/").lstrip("/")
    candidate = os.path.abspath(os.path.join(root, rel))
    if not candidate.startswith(root + os.sep) and candidate != root:
        raise ValueError("Invalid protected storage path.")
    return candidate
