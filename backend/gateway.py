"""
Doez Core Banking System — API Gateway (Port 8000).
Reverse-proxies all /api/v1/* traffic to the 7 domain microservices
(plus MoMo Service & License Authority Engine) and provides live service mesh health.
"""
from __future__ import annotations

import asyncio
import os
import sys
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Deque, Dict, Tuple

import httpx
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

_backend_dir = str(Path(__file__).resolve().parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

os.environ.setdefault("SERVICE_ROLE", "gateway")

from app.config import settings
from microservices.registry import (
    get_service_registry,
    get_external_services,
    resolve_service_for_path,
)

_HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
}

_http_client: httpx.AsyncClient | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _http_client
    _http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(60.0, connect=5.0),
        follow_redirects=False,
        limits=httpx.Limits(max_connections=200, max_keepalive_connections=50),
    )
    yield
    if _http_client is not None:
        await _http_client.aclose()
        _http_client = None


app = FastAPI(
    title=f"{settings.PROJECT_NAME} — API Gateway",
    version=settings.VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Production Hardening: Rate Limiting, Security Headers & Correlation ID ────
_RATE_WINDOW_SEC = 60.0
_AUTH_RATE_LIMIT = int(os.getenv("GATEWAY_AUTH_RATE_LIMIT", "30"))
_API_RATE_LIMIT = int(os.getenv("GATEWAY_API_RATE_LIMIT", "600"))
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)

_IDEMPOTENCY_TTL_SEC = 300.0
_idempotency_cache: Dict[str, Tuple[float, int, bytes, Dict[str, str], str | None]] = {}


def _check_rate_limit(bucket_key: str, limit: int) -> Tuple[bool, int]:
    now = time.monotonic()
    q = _rate_buckets[bucket_key]
    cutoff = now - _RATE_WINDOW_SEC
    while q and q[0] <= cutoff:
        q.popleft()
    if len(q) >= limit:
        retry_after = max(1, int(_RATE_WINDOW_SEC - (now - q[0])))
        return False, retry_after
    q.append(now)
    return True, 0


@app.middleware("http")
async def gateway_security_middleware(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    path = request.url.path

    # Rate limit non-health API calls per client IP
    if path.startswith(settings.API_V1_STR) and request.method != "OPTIONS" and path != f"{settings.API_V1_STR}/health":
        client_ip = (request.headers.get("X-Forwarded-For") or (request.client.host if request.client else "unknown")).split(",")[0].strip()
        if path.startswith(f"{settings.API_V1_STR}/auth/login"):
            allowed, retry_after = _check_rate_limit(f"auth:{client_ip}", _AUTH_RATE_LIMIT)
        else:
            allowed, retry_after = _check_rate_limit(f"api:{client_ip}", _API_RATE_LIMIT)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry later."},
                headers={"Retry-After": str(retry_after), "X-Request-ID": request_id},
            )

    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    if path.startswith(settings.API_V1_STR):
        response.headers.setdefault("Cache-Control", "no-store")
    return response

uploads_dir = os.path.abspath(os.path.join(_backend_dir, "uploads"))
os.makedirs(uploads_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")
app.mount(f"{settings.API_V1_STR}/uploads", StaticFiles(directory=uploads_dir), name="api_uploads")


async def _probe_service(name: str, spec) -> Dict:
    client = _http_client
    if client is None:
        return {"name": name, "status": "unknown", "url": spec.url}
    try:
        r = await client.get(f"{spec.url}{spec.health_path}", timeout=2.0)
        return {
            "name": name,
            "display_name": spec.display_name,
            "port": spec.port,
            "database": spec.db_name,
            "url": spec.url,
            "prefixes": list(spec.prefixes),
            "status": "healthy" if r.status_code < 400 else f"degraded ({r.status_code})",
        }
    except Exception as exc:
        return {
            "name": name,
            "display_name": spec.display_name,
            "port": spec.port,
            "database": spec.db_name,
            "url": spec.url,
            "prefixes": list(spec.prefixes),
            "status": "unreachable",
            "error": str(exc),
        }


@app.get("/", tags=["Gateway"])
def root():
    return {
        "service": "Doez CBS API Gateway",
        "version": settings.VERSION,
        "architecture": "microservices",
        "health": "/api/v1/health",
        "services": "/api/v1/gateway/services",
    }


@app.get("/health", tags=["Gateway"])
@app.get(f"{settings.API_V1_STR}/health", tags=["Gateway"])
async def gateway_health():
    reg = get_service_registry()
    probes = await asyncio.gather(*(_probe_service(k, v) for k, v in reg.items()))
    healthy_count = sum(1 for p in probes if p["status"] == "healthy")
    return {
        "status": "healthy" if healthy_count == len(probes) else "degraded",
        "gateway": "doez-cbs-gateway",
        "port": 8000,
        "services_healthy": f"{healthy_count}/{len(probes)}",
        "services": {p["name"]: p["status"] for p in probes},
    }


@app.get(f"{settings.API_V1_STR}/gateway/services", tags=["Gateway"])
async def list_gateway_services():
    all_specs = {**get_service_registry(), **get_external_services()}
    probes = await asyncio.gather(*(_probe_service(k, v) for k, v in all_specs.items()))
    return {"gateway_port": 8000, "services": probes}


@app.api_route(
    f"{settings.API_V1_STR}/{{full_path:path}}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"],
    include_in_schema=False,
)
async def proxy_api_v1(request: Request, full_path: str):
    path = request.url.path
    target_spec = resolve_service_for_path(path)
    if target_spec is None:
        return JSONResponse(
            status_code=404,
            content={"detail": f"No microservice registered for route '{path}'"},
        )

    client = _http_client
    if client is None:
        return JSONResponse(status_code=503, content={"detail": "Gateway HTTP client not initialized"})

    upstream_path = path
    if target_spec.name == "license_engine" and path.startswith("/api/v1/license-authority"):
        upstream_path = path[len("/api/v1/license-authority"):] or "/"

    query = request.url.query
    target_url = f"{target_spec.url}{upstream_path}" + (f"?{query}" if query else "")

    fwd_headers = {
        k: v for k, v in request.headers.items()
        if k.lower() not in _HOP_BY_HOP_HEADERS
    }
    fwd_headers["X-Forwarded-By"] = "doez-cbs-gateway"
    fwd_headers.setdefault("X-Request-ID", str(uuid.uuid4()))
    if request.client:
        fwd_headers.setdefault("X-Forwarded-For", request.client.host)

    idem_key = request.headers.get("Idempotency-Key")
    idem_cache_key = None
    if idem_key and request.method in ("POST", "PUT", "PATCH", "DELETE"):
        idem_cache_key = f"{request.method}:{path}:{idem_key}"
        now = time.monotonic()
        cached = _idempotency_cache.get(idem_cache_key)
        if cached and cached[0] > now:
            _, c_status, c_body, c_headers, c_media = cached
            replay_headers = dict(c_headers)
            replay_headers["X-Idempotent-Replay"] = "true"
            return Response(content=c_body, status_code=c_status, headers=replay_headers, media_type=c_media)

    body = await request.body()

    try:
        upstream_resp = await client.request(
            method=request.method,
            url=target_url,
            headers=fwd_headers,
            content=body,
        )
    except httpx.RequestError as exc:
        return JSONResponse(
            status_code=503,
            content={
                "detail": f"Upstream microservice '{target_spec.name}' is unavailable",
                "service": target_spec.name,
                "upstream_url": target_spec.url,
                "error": str(exc),
            },
        )

    resp_headers = {
        k: v for k, v in upstream_resp.headers.items()
        if k.lower() not in _HOP_BY_HOP_HEADERS
    }
    if idem_cache_key and upstream_resp.status_code < 500:
        if len(_idempotency_cache) > 4096:
            _idempotency_cache.clear()
        _idempotency_cache[idem_cache_key] = (
            time.monotonic() + _IDEMPOTENCY_TTL_SEC,
            upstream_resp.status_code,
            upstream_resp.content,
            resp_headers,
            upstream_resp.headers.get("content-type"),
        )
    return Response(
        content=upstream_resp.content,
        status_code=upstream_resp.status_code,
        headers=resp_headers,
        media_type=upstream_resp.headers.get("content-type"),
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("gateway:app", host="0.0.0.0", port=8000)
