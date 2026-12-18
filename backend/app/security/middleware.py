import asyncio
import time
import uuid
import re
from typing import Optional, Tuple
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from app.database import SessionLocal
from app.security.models import AccessLog
from app.auth.core import decode_token

EXCLUDED_PATH_PREFIXES = (
    "/docs",
    "/redoc",
    "/openapi.json",
    "/favicon.ico",
    "/health",
    "/api/v1/health",
)

UUID_REGEX = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)

def _extract_resource_and_id(path: str) -> Tuple[str, Optional[uuid.UUID]]:
    """
    Parses resource type and optional resource UUID from an API path.
    Example: /api/v1/accounts/1234-... -> ('ACCOUNTS', UUID('1234-...'))
    """
    clean_path = path.strip("/")
    parts = clean_path.split("/")
    
    # Strip api/v1 prefix if present
    if len(parts) >= 2 and parts[0] == "api" and parts[1] == "v1":
        parts = parts[2:]
    
    if not parts:
        return "SYSTEM", None
    
    resource_key = parts[0].upper()
    resource_id: Optional[uuid.UUID] = None

    for segment in parts[1:]:
        if UUID_REGEX.match(segment):
            try:
                resource_id = uuid.UUID(segment)
                break
            except Exception:
                pass

    return resource_key, resource_id

def _resolve_action_code(method: str, path: str) -> str:
    method = method.upper()
    if "/auth/login" in path:
        return "LOGIN"
    if "/auth/logout" in path:
        return "LOGOUT"
    if "/auth/refresh" in path:
        return "REFRESH_TOKEN"
    if method == "GET":
        return "READ"
    if method == "POST":
        return "CREATE"
    if method in ("PUT", "PATCH"):
        return "UPDATE"
    if method == "DELETE":
        return "DELETE"
    return method

def _get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client:
        return request.client.host
    return "127.0.0.1"


def _persist_access_log_sync(
    user_id: Optional[uuid.UUID],
    method_code: str,
    endpoint: str,
    action_code: str,
    resource: str,
    resource_id: Optional[uuid.UUID],
    institution_id: Optional[uuid.UUID],
    is_successful: bool,
    status_code: int,
    error_message: Optional[str],
    ip_address: str,
    user_agent: str,
    duration_ms: int,
):
    try:
        with SessionLocal() as db:
            access_log = AccessLog(
                user_id=user_id,
                session_id=None,
                method_code=method_code[:50],
                endpoint=endpoint[:500],
                action_code=action_code[:50],
                resource=resource[:100],
                resource_id=resource_id,
                institution_id=institution_id,
                is_successful=is_successful,
                http_status_code=status_code,
                error_message=error_message,
                ip_address=ip_address[:45],
                user_agent=user_agent,
                duration_ms=duration_ms,
            )
            db.add(access_log)
            db.commit()
    except Exception:
        pass


class AuditAccessLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if request.method == "OPTIONS" or any(path.startswith(prefix) for prefix in EXCLUDED_PATH_PREFIXES):
            return await call_next(request)

        start_time = time.perf_counter()
        ip_address = _get_client_ip(request)
        user_agent = request.headers.get("user-agent", "")[:499]
        method_code = request.method.upper()

        user_id: Optional[uuid.UUID] = None
        institution_id: Optional[uuid.UUID] = None

        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1]
            try:
                token_payload = decode_token(token)
                sub = token_payload.get("sub")
                if sub:
                    user_id = uuid.UUID(str(sub))
                inst = token_payload.get("institution_id")
                if inst:
                    institution_id = uuid.UUID(str(inst))
            except Exception:
                pass

        error_message: Optional[str] = None
        status_code = 500

        try:
            response = await call_next(request)
            status_code = response.status_code
            return response
        except Exception as exc:
            error_message = str(exc)[:500]
            raise
        finally:
            duration_ms = max(0, int((time.perf_counter() - start_time) * 1000))
            is_successful = 100 <= status_code < 400

            resource, resource_id = _extract_resource_and_id(path)
            action_code = _resolve_action_code(method_code, path)

            try:
                asyncio.create_task(
                    asyncio.to_thread(
                        _persist_access_log_sync,
                        user_id,
                        method_code,
                        path,
                        action_code,
                        resource,
                        resource_id,
                        institution_id,
                        is_successful,
                        status_code,
                        error_message,
                        ip_address,
                        user_agent,
                        duration_ms,
                    )
                )
            except Exception:
                pass
