"""
Synchronous & Asynchronous Internal Service HTTP Client (httpx).
Used by microservices to communicate over HTTP with X-Internal-Service-Key
and forwarded user Bearer tokens.
"""
from __future__ import annotations

import hashlib
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
import httpx
from app.config import settings


class InternalServiceClient:
    """HTTP client for synchronous service-to-service communication with connection pooling & short TTL caching."""

    def __init__(self, timeout: float = 5.0):
        self.timeout = timeout
        self.headers = {
            "X-Internal-Service-Key": settings.INTERNAL_SERVICE_KEY,
            "Content-Type": "application/json",
        }
        self._client = httpx.Client(
            timeout=self.timeout,
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=30),
        )
        self._cache_lock = threading.Lock()
        self._cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def _cache_get(self, key: str) -> Optional[Dict[str, Any]]:
        now = time.monotonic()
        with self._cache_lock:
            entry = self._cache.get(key)
            if entry and entry[0] > now:
                return entry[1]
            if entry:
                self._cache.pop(key, None)
        return None

    def _cache_set(self, key: str, value: Dict[str, Any], ttl_seconds: float) -> None:
        if ttl_seconds <= 0 or "_error_status" in value:
            return
        expires = time.monotonic() + ttl_seconds
        with self._cache_lock:
            if len(self._cache) > 2048:
                self._cache.clear()
            self._cache[key] = (expires, value)

    def _req(
        self,
        method: str,
        url: str,
        token: Optional[str] = None,
        json_body: Optional[Dict[str, Any]] = None,
        params: Optional[Dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
        request_id: Optional[str] = None,
        max_retries: int = 2,
    ) -> Optional[Dict[str, Any]]:
        hdrs = dict(self.headers)
        if token:
            hdrs["Authorization"] = f"Bearer {token}" if not token.startswith("Bearer ") else token
        if idempotency_key:
            hdrs["Idempotency-Key"] = idempotency_key
        if request_id:
            hdrs["X-Request-ID"] = request_id

        can_retry = method.upper() in ("GET", "HEAD", "OPTIONS") or bool(idempotency_key)
        attempts = (max_retries + 1) if can_retry else 1

        for attempt in range(attempts):
            try:
                resp = self._client.request(method, url, headers=hdrs, json=json_body, params=params)
                if resp.status_code < 400:
                    return resp.json()
                if resp.status_code in (502, 503, 504) and attempt < attempts - 1:
                    time.sleep(0.15 * (2 ** attempt))
                    continue
                return {"_error_status": resp.status_code, "_detail": resp.text}
            except Exception:
                if attempt < attempts - 1:
                    time.sleep(0.15 * (2 ** attempt))
                    continue
                return None
        return None

    # ── Identity Service Calls ────────────────────────────────────────────────
    def verify_token_session(
        self,
        token: str,
        is_background_sync: bool = False,
    ) -> Optional[Dict[str, Any]]:
        tok_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()[:24]
        cache_key = f"verify:{tok_hash}:{int(is_background_sync)}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        url = f"{settings.IDENTITY_SERVICE_URL.rstrip('/')}/api/v1/internal/auth/verify"
        res = self._req(
            "POST",
            url,
            token=token,
            json_body={"is_background_sync": is_background_sync},
        )
        if res is not None:
            self._cache_set(cache_key, res, ttl_seconds=5.0)
        return res

    def check_user_permissions(
        self,
        user_id: str,
        permission_codes: List[str],
    ) -> Optional[Dict[str, Any]]:
        cache_key = f"perm:{user_id}:{','.join(sorted(permission_codes))}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        url = f"{settings.IDENTITY_SERVICE_URL.rstrip('/')}/api/v1/internal/auth/check-permissions"
        res = self._req(
            "POST",
            url,
            json_body={"user_id": str(user_id), "permission_codes": permission_codes},
        )
        if res is not None:
            self._cache_set(cache_key, res, ttl_seconds=10.0)
        return res

    def check_institution_license(self, institution_id: str) -> Optional[Dict[str, Any]]:
        cache_key = f"lic:{institution_id}"
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached

        url = f"{settings.IDENTITY_SERVICE_URL.rstrip('/')}/api/v1/internal/license/check/{institution_id}"
        res = self._req("GET", url)
        if res is not None:
            self._cache_set(cache_key, res, ttl_seconds=30.0)
        return res

    def dispatch_notification(self, payload: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        url = f"{settings.IDENTITY_SERVICE_URL.rstrip('/')}/api/v1/internal/notifications/dispatch"
        return self._req("POST", url, json_body=payload)

    # ── Accounts Service Calls ────────────────────────────────────────────────
    def get_account(self, account_id: str) -> Optional[Dict[str, Any]]:
        url = f"{settings.ACCOUNTS_SERVICE_URL.rstrip('/')}/api/v1/internal/accounts/{account_id}"
        return self._req("GET", url)

    def get_client(self, client_id: str) -> Optional[Dict[str, Any]]:
        url = f"{settings.ACCOUNTS_SERVICE_URL.rstrip('/')}/api/v1/internal/clients/{client_id}"
        return self._req("GET", url)

    # ── Ledger Service Calls ──────────────────────────────────────────────────
    def post_transaction(self, payload: Dict[str, Any], token: Optional[str] = None) -> Optional[Dict[str, Any]]:
        url = f"{settings.LEDGER_SERVICE_URL.rstrip('/')}/api/v1/internal/ledger/transactions"
        return self._req("POST", url, token=token, json_body=payload)


internal_client = InternalServiceClient()
