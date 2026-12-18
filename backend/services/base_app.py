"""
Shared FastAPI Microservice Application Factory.
Ensures consistent CORS, /health, /uploads, license enforcement,
and isolated database schema initialization for every Doez CBS microservice.
"""
from __future__ import annotations

import asyncio
import os
import sys
import uuid
from contextlib import asynccontextmanager
from typing import Callable, List, Optional

# Prevent Windows cp1252/cp437 console UnicodeEncodeError from causing HTTP 500s on print/log calls
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from microservices.db_bootstrap import ensure_service_schema


def create_service_app(
    service_name: str,
    title: str,
    routers: List[APIRouter],
    db_name: str,
    port: int,
    extra_startup: Optional[Callable[[], None]] = None,
    extra_shutdown: Optional[Callable[[], None]] = None,
) -> FastAPI:
    os.environ["SERVICE_ROLE"] = service_name
    settings.SERVICE_ROLE = service_name

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            ensure_service_schema(service_name)
        except Exception as exc:
            print(f"[{service_name}] Schema bootstrap notice: {exc}")
        try:
            from app.config.database import _get_cross_service_binds
            _get_cross_service_binds()
        except Exception as exc:
            print(f"[{service_name}] Cross-service bind warmup notice: {exc}")
        if extra_startup:
            try:
                extra_startup()
            except Exception as exc:
                print(f"[{service_name}] Startup hook notice: {exc}")
        try:
            yield
        finally:
            if extra_shutdown:
                try:
                    extra_shutdown()
                except Exception as exc:
                    print(f"[{service_name}] Shutdown hook notice: {exc}")

    app = FastAPI(
        title=f"{settings.PROJECT_NAME} — {title}",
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

    @app.middleware("http")
    async def license_enforcement_middleware(request: Request, call_next):
        path = request.url.path
        if (
            request.method != "OPTIONS"
            and path.startswith(settings.API_V1_STR)
            and not path.startswith(f"{settings.API_V1_STR}/internal")
        ):
            exempt = (
                "/auth/",
                "/licensing",
                "/health",
                "/system/",
                "/institution",
                "/notifications",
                "/admin",
                "/rbac",
                "/uploads",
                "/docs",
                "/openapi.json",
            )
            if not any(ex in path for ex in exempt):
                auth_header = request.headers.get("Authorization")
                if auth_header and auth_header.startswith("Bearer "):
                    try:
                        from app.auth.core import decode_token
                        token_payload = decode_token(auth_header.split(" ", 1)[1])
                        inst_id = token_payload.get("institution_id")
                        if inst_id:
                            if service_name == "identity":
                                from app.database import IdentitySessionLocal
                                from app.licensing.services import check_institution_license_fast
                                with IdentitySessionLocal() as db:
                                    is_valid, reason = check_institution_license_fast(db, uuid.UUID(str(inst_id)))
                            else:
                                from microservices.http_client import internal_client
                                res = await asyncio.to_thread(internal_client.check_institution_license, str(inst_id))
                                is_valid = res.get("valid", True) if res and "_error_status" not in res else True
                                reason = res.get("reason", "") if res else ""
                            if not is_valid:
                                return JSONResponse(
                                    status_code=403,
                                    content={
                                        "error_code": "LICENSE_REQUIRED",
                                        "detail": f"System Locked: {reason} All core banking operations are restricted until a valid cryptographic license is activated.",
                                    },
                                )
                    except Exception:
                        pass
        return await call_next(request)

    for r in routers:
        app.include_router(r, prefix=settings.API_V1_STR)

    uploads_dir = os.path.abspath(os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads"))
    os.makedirs(uploads_dir, exist_ok=True)
    app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")

    @app.get("/health", tags=["Service Health"])
    @app.get(f"{settings.API_V1_STR}/health", tags=["Service Health"])
    def health():
        return {
            "status": "healthy",
            "service": service_name,
            "title": title,
            "port": port,
            "database": db_name,
            "version": settings.VERSION,
        }

    return app
