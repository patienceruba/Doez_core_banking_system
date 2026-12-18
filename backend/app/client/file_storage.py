import os
import re
import uuid
import base64
import mimetypes
from typing import Tuple, Optional

# Base directory for uploads: backend/uploads
BASE_UPLOADS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "uploads"))


def ensure_directory(path: str) -> None:
    os.makedirs(path, exist_ok=True)


def get_client_upload_dir(client_id: str, subfolder: str = "") -> str:
    folder = os.path.join(BASE_UPLOADS_DIR, "clients", str(client_id), subfolder)
    ensure_directory(folder)
    return folder


def save_base64_or_data_url(
    data_str: str,
    client_id: str,
    category: str = "media",
    default_filename: Optional[str] = None
) -> Tuple[str, str, int, str]:
    """
    Decodes a base64 Data URL (e.g. data:image/png;base64,...) or raw base64 string
    and saves it to the backend uploads directory.

    Returns:
        (web_url, file_path, file_size_bytes, mime_type)
    """
    if not data_str or not isinstance(data_str, str):
        raise ValueError("Invalid image or file data provided")

    # If it is already a hosted server URL (e.g. /uploads/...), return as is
    if data_str.startswith("/uploads/") or data_str.startswith("http://") or data_str.startswith("https://"):
        return data_str, "", 0, ""

    mime_type = "application/octet-stream"
    ext = ".bin"
    raw_data = data_str

    # Parse Data URL scheme: data:<mime_type>;base64,<data>
    if data_str.startswith("data:"):
        match = re.match(r"data:([^;]+);base64,(.*)", data_str, re.DOTALL)
        if match:
            mime_type = match.group(1).lower()
            raw_data = match.group(2)
            # Infer file extension
            ext = mimetypes.guess_extension(mime_type) or ".bin"
            if ext == ".jpe":
                ext = ".jpg"
            elif mime_type == "image/png":
                ext = ".png"
            elif mime_type == "image/jpeg":
                ext = ".jpg"
            elif mime_type == "image/webp":
                ext = ".webp"
            elif mime_type == "application/pdf":
                ext = ".pdf"
        else:
            raise ValueError("Malformed Data URL format")

    try:
        binary_bytes = base64.b64decode(raw_data)
    except Exception as e:
        raise ValueError(f"Failed to decode base64 file data: {e}")

    file_size_bytes = len(binary_bytes)
    unique_id = uuid.uuid4().hex[:12]

    if default_filename:
        # Sanitize filename
        clean_name = re.sub(r"[^a-zA-Z0-9_\-\.]", "_", default_filename)
        root, f_ext = os.path.splitext(clean_name)
        if f_ext:
            ext = f_ext
        filename = f"{root}_{unique_id}{ext}"
    else:
        filename = f"{category}_{unique_id}{ext}"

    dest_folder = get_client_upload_dir(client_id, category)
    dest_path = os.path.join(dest_folder, filename)

    with open(dest_path, "wb") as f:
        f.write(binary_bytes)

    # Relative web URL for serving via static files
    web_url = f"/uploads/clients/{client_id}/{category}/{filename}".replace("\\", "/")
    return web_url, dest_path, file_size_bytes, mime_type


def save_binary_file(
    binary_bytes: bytes,
    client_id: str,
    original_filename: str,
    category: str = "documents",
    mime_type: Optional[str] = None
) -> Tuple[str, str, int, str]:
    """
    Saves raw binary bytes (e.g. from multipart file upload) to server disk.
    Returns:
        (web_url, file_path, file_size_bytes, mime_type)
    """
    clean_name = re.sub(r"[^a-zA-Z0-9_\-\.]", "_", original_filename or "document")
    root, ext = os.path.splitext(clean_name)
    if not ext and mime_type:
        ext = mimetypes.guess_extension(mime_type) or ".bin"

    unique_id = uuid.uuid4().hex[:12]
    filename = f"{root}_{unique_id}{ext}"

    dest_folder = get_client_upload_dir(client_id, category)
    dest_path = os.path.join(dest_folder, filename)

    with open(dest_path, "wb") as f:
        f.write(binary_bytes)

    if not mime_type:
        mime_type, _ = mimetypes.guess_type(dest_path)
        mime_type = mime_type or "application/octet-stream"

    web_url = f"/uploads/clients/{client_id}/{category}/{filename}".replace("\\", "/")
    return web_url, dest_path, len(binary_bytes), mime_type


def delete_file_by_url(web_url: str) -> bool:
    """
    Removes file from disk if it points to an /uploads/... path.
    """
    if not web_url or not web_url.startswith("/uploads/"):
        return False
    rel_path = web_url.replace("/uploads/", "").lstrip("/\\")
    full_path = os.path.join(BASE_UPLOADS_DIR, rel_path)
    if os.path.isfile(full_path):
        try:
            os.remove(full_path)
            return True
        except Exception:
            return False
    return False
