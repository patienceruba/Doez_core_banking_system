"""
Central Microservices Registry & Route Table for Doez CBS.
Maps each domain microservice to its port, URL, dedicated PostgreSQL database,
owned backend modules, and API v1 prefixes.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple
from app.config import settings


@dataclass(frozen=True)
class ServiceSpec:
    name: str
    display_name: str
    port: int
    db_name: str
    url: str
    modules: Tuple[str, ...]
    prefixes: Tuple[str, ...]
    health_path: str = "/health"


def get_service_registry() -> Dict[str, ServiceSpec]:
    return {
        "identity": ServiceSpec(
            name="identity",
            display_name="Identity, Auth, RBAC & Institution Service",
            port=8001,
            db_name=settings.IDENTITY_DB_NAME,
            url=settings.IDENTITY_SERVICE_URL.rstrip("/"),
            modules=(
                "auth", "admin", "rbac", "security",
                "institution", "system", "licensing", "currencies", "notifications",
            ),
            prefixes=(
                "/api/v1/auth",
                "/api/v1/admin",
                "/api/v1/rbac",
                "/api/v1/security",
                "/api/v1/institution",
                "/api/v1/system",
                "/api/v1/licensing",
                "/api/v1/currencies",
                "/api/v1/notifications",
                "/api/v1/internal/auth",
                "/api/v1/internal/license",
                "/api/v1/internal/notifications",
            ),
        ),
        "accounts": ServiceSpec(
            name="accounts",
            display_name="Customer, Accounts, Savings & Documents Service",
            port=8002,
            db_name=settings.ACCOUNTS_DB_NAME,
            url=settings.ACCOUNTS_SERVICE_URL.rstrip("/"),
            modules=("client", "account", "savings", "documents"),
            prefixes=(
                "/api/v1/clients",
                "/api/v1/accounts",
                "/api/v1/savings",
                "/api/v1/documents",
                "/api/v1/internal/accounts",
                "/api/v1/internal/clients",
            ),
        ),
        "ledger": ServiceSpec(
            name="ledger",
            display_name="Ledger, Transactions, GL, Fees & Reconciliation Service",
            port=8003,
            db_name=settings.LEDGER_DB_NAME,
            url=settings.LEDGER_SERVICE_URL.rstrip("/"),
            modules=("transactions", "gl", "fees", "reconciliation"),
            prefixes=(
                "/api/v1/transactions",
                "/api/v1/gl",
                "/api/v1/fees",
                "/api/v1/reconciliation",
                "/api/v1/internal/ledger",
            ),
        ),
        "loans": ServiceSpec(
            name="loans",
            display_name="Loans, Origination, Collateral & IFRS 9 Service",
            port=8004,
            db_name=settings.LOANS_DB_NAME,
            url=settings.LOANS_SERVICE_URL.rstrip("/"),
            modules=("loans",),
            prefixes=("/api/v1/loans",),
        ),
        "assets": ServiceSpec(
            name="assets",
            display_name="Fixed Assets & Depreciation Service",
            port=8006,
            db_name=settings.ASSETS_DB_NAME,
            url=settings.ASSETS_SERVICE_URL.rstrip("/"),
            modules=("assets",),
            prefixes=("/api/v1/assets",),
        ),
        "payments": ServiceSpec(
            name="payments",
            display_name="Payments, Teller, Mobile, Cheques & ATM Service",
            port=8007,
            db_name=settings.PAYMENTS_DB_NAME,
            url=settings.PAYMENTS_SERVICE_URL.rstrip("/"),
            modules=("payments", "teller", "mobile", "integration", "cheques", "atm"),
            prefixes=(
                "/api/v1/payments",
                "/api/v1/teller",
                "/api/v1/mobile",
                "/api/v1/integrations",
                "/api/v1/cheques",
                "/api/v1/atm",
            ),
        ),
        "reporting": ServiceSpec(
            name="reporting",
            display_name="EOD, Provisioning, Reporting & Dashboard Service",
            port=8009,
            db_name=settings.REPORTING_DB_NAME,
            url=settings.REPORTING_SERVICE_URL.rstrip("/"),
            modules=("eod", "provisioning", "repoting", "dashboard"),
            prefixes=(
                "/api/v1/eod",
                "/api/v1/provisioning",
                "/api/v1/reports",
                "/api/v1/dashboard",
            ),
        ),
    }


def get_external_services() -> Dict[str, ServiceSpec]:
    return {
        "momo": ServiceSpec(
            name="momo",
            display_name="MTN MoMo Gateway Microservice",
            port=8008,
            db_name="doez_momo_db",
            url=settings.MOMO_SERVICE_URL.rstrip("/"),
            modules=("momo_service",),
            prefixes=("/api/v1/momo",),
        ),
        "license_engine": ServiceSpec(
            name="license_engine",
            display_name="Sovereign License Authority Engine",
            port=8005,
            db_name="license_authority",
            url=settings.LICENSE_ENGINE_URL.rstrip("/"),
            modules=("doez_license_engine",),
            prefixes=("/api/v1/license-authority",),
        ),
    }


def resolve_service_for_path(path: str) -> Optional[ServiceSpec]:
    """Longest-prefix match from incoming request path to target microservice."""
    registry = get_service_registry()
    all_services: List[ServiceSpec] = list(registry.values()) + list(get_external_services().values())

    best_match: Optional[ServiceSpec] = None
    best_len = -1
    for svc in all_services:
        for pref in svc.prefixes:
            if path == pref or path.startswith(pref + "/"):
                if len(pref) > best_len:
                    best_len = len(pref)
                    best_match = svc
    return best_match
