"""
Database-per-Service Provisioning & Data Migration for Doez CBS Microservices.

Maps every SQLAlchemy model in app.* to its owning domain microservice,
creates the dedicated PostgreSQL databases & schemas (stripping cross-DB FKs),
and migrates existing rows from doez_cbs_db into each service's database.
"""
from __future__ import annotations

from typing import Dict, List, Set
from sqlalchemy import MetaData, ForeignKeyConstraint, text
from sqlalchemy.engine import Engine

from app.config.database import (
    Base,
    engine as cbs_engine,
    identity_engine,
    accounts_engine,
    ledger_engine,
    payments_engine,
    reporting_engine,
    assets_engine,
    AssetsBase,
    loans_engine,
    LoansBase,
    ensure_all_service_databases_exist,
)

MODULE_TO_SERVICE: Dict[str, str] = {
    # Identity, Auth, RBAC & Institution Service (8001)
    "auth": "identity",
    "admin": "identity",
    "rbac": "identity",
    "security": "identity",
    "institution": "identity",
    "system": "identity",
    "licensing": "identity",
    "currencies": "identity",
    "notifications": "identity",
    # Customer & Accounts Service (8002)
    "client": "accounts",
    "account": "accounts",
    "savings": "accounts",
    "documents": "accounts",
    # Ledger, Transactions, GL, Fees & Reconciliation Service (8003)
    "transactions": "ledger",
    "gl": "ledger",
    "fees": "ledger",
    "reconciliation": "ledger",
    # Payments, Teller, Mobile & Integrations Service (8007)
    "payments": "payments",
    "teller": "payments",
    "mobile": "payments",
    "integration": "payments",
    "cheques": "payments",
    "atm": "payments",
    # EOD, Provisioning, Reporting & Dashboard Service (8009)
    "eod": "reporting",
    "provisioning": "reporting",
    "repoting": "reporting",
    "dashboard": "reporting",
}

SERVICE_DB_ENGINES: Dict[str, Engine] = {
    "identity": identity_engine,
    "accounts": accounts_engine,
    "ledger": ledger_engine,
    "payments": payments_engine,
    "reporting": reporting_engine,
}


def import_all_models() -> None:
    import app.institution.models       # noqa: F401
    import app.currencies.models        # noqa: F401
    import app.client.models            # noqa: F401
    import app.account.models           # noqa: F401
    import app.transactions.models      # noqa: F401
    import app.payments.models          # noqa: F401
    import app.savings.models           # noqa: F401
    import app.loans.models             # noqa: F401
    import app.gl.models                # noqa: F401
    import app.security.models          # noqa: F401
    import app.notifications.models     # noqa: F401
    import app.documents.models         # noqa: F401
    import app.integration.models       # noqa: F401
    import app.reconciliation.models    # noqa: F401
    import app.teller.models            # noqa: F401
    import app.repoting.models          # noqa: F401
    import app.system.models            # noqa: F401
    import app.eod.models               # noqa: F401
    import app.provisioning.models      # noqa: F401
    import app.licensing.models         # noqa: F401
    import app.fees.models              # noqa: F401
    import app.assets.models            # noqa: F401
    import app.mobile.models            # noqa: F401
    import app.cheques.models           # noqa: F401
    import app.atm.models               # noqa: F401


def get_service_table_map() -> Dict[str, Set[str]]:
    import_all_models()
    svc_tables: Dict[str, Set[str]] = {k: set() for k in SERVICE_DB_ENGINES}
    for mapper in Base.registry.mappers:
        mod_parts = mapper.class_.__module__.split(".")
        if len(mod_parts) >= 2 and mod_parts[0] == "app":
            mod_name = mod_parts[1]
            svc = MODULE_TO_SERVICE.get(mod_name)
            if svc and mapper.local_table is not None:
                svc_tables[svc].add(mapper.local_table.name)
    return svc_tables


def build_service_metadata(service_name: str, table_names: Set[str]) -> MetaData:
    """
    Build an isolated SQLAlchemy MetaData for a microservice containing only its
    owned tables, with cross-database ForeignKeyConstraints stripped.
    """
    svc_meta = MetaData()
    for tname in sorted(table_names):
        src_table = Base.metadata.tables.get(tname)
        if src_table is not None:
            src_table.to_metadata(svc_meta)

    for tbl in svc_meta.tables.values():
        to_remove = [
            c for c in list(tbl.constraints)
            if isinstance(c, ForeignKeyConstraint)
            and any(fk.target_fullname.split(".")[0] not in table_names for fk in c.elements)
        ]
        for c in to_remove:
            tbl.constraints.discard(c)
        for fk in [fk for fk in list(tbl.foreign_keys) if fk.target_fullname.split(".")[0] not in table_names]:
            tbl.foreign_keys.discard(fk)
        for col in tbl.columns:
            bad_fks = [fk for fk in list(col.foreign_keys) if fk.target_fullname.split(".")[0] not in table_names]
            for fk in bad_fks:
                col.foreign_keys.discard(fk)
    return svc_meta


def ensure_service_schema(service_name: str) -> MetaData:
    ensure_all_service_databases_exist()
    if service_name == "assets":
        AssetsBase.metadata.create_all(bind=assets_engine)
        return AssetsBase.metadata
    if service_name == "loans":
        LoansBase.metadata.create_all(bind=loans_engine)
        _migrate_loan_disbursement_links()
        return LoansBase.metadata

    svc_tables = get_service_table_map().get(service_name, set())
    svc_meta = build_service_metadata(service_name, svc_tables)
    svc_engine = SERVICE_DB_ENGINES[service_name]
    svc_meta.create_all(bind=svc_engine)
    if service_name == "reporting":
        _migrate_provision_rerun_link()
    elif service_name == "identity":
        _migrate_user_preferred_language()
    return svc_meta


def _migrate_user_preferred_language() -> None:
    with identity_engine.begin() as conn:
        conn.execute(text(
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
            "preferred_language VARCHAR(2) NOT NULL DEFAULT 'en'"
        ))


def _migrate_loan_disbursement_links() -> None:
    with loans_engine.begin() as conn:
        conn.execute(text(
            "ALTER TABLE loan_disbursements ADD COLUMN IF NOT EXISTS disbursement_request_id UUID"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursements ADD COLUMN IF NOT EXISTS teller_transaction_id UUID"
        ))
        conn.execute(text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_disbursements_request_id "
            "ON loan_disbursements(disbursement_request_id)"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursement_requests "
            "DROP CONSTRAINT IF EXISTS chk_loan_disbursement_request_status"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursement_requests "
            "ALTER COLUMN teller_session_id DROP NOT NULL"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursement_requests "
            "ALTER COLUMN teller_drawer_id DROP NOT NULL"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursement_requests "
            "ADD COLUMN IF NOT EXISTS disbursement_account_id UUID"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_loan_disbursement_requests_disbursement_account_id "
            "ON loan_disbursement_requests(disbursement_account_id)"
        ))
        conn.execute(text(
            "ALTER TABLE loan_disbursement_requests "
            "ADD CONSTRAINT chk_loan_disbursement_request_status "
            "CHECK (status_code IN "
            "('PENDING_APPROVAL','AWAITING_TELLER_CONFIRMATION','PROCESSING','APPROVED','REJECTED','FAILED'))"
        ))


def _migrate_provision_rerun_link() -> None:
    with reporting_engine.begin() as conn:
        conn.execute(text(
            "ALTER TABLE provision_runs ADD COLUMN IF NOT EXISTS "
            "rerun_of_run_id UUID REFERENCES provision_runs(id) ON DELETE SET NULL"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_provision_runs_rerun_of_run_id "
            "ON provision_runs(rerun_of_run_id)"
        ))


def bootstrap_all_service_schemas() -> Dict[str, int]:
    ensure_all_service_databases_exist()
    counts: Dict[str, int] = {}
    tmap = get_service_table_map()
    for svc_name, tnames in tmap.items():
        meta = build_service_metadata(svc_name, tnames)
        meta.create_all(bind=SERVICE_DB_ENGINES[svc_name])
        counts[svc_name] = len(meta.tables)
        if svc_name == "reporting":
            _migrate_provision_rerun_link()
        elif svc_name == "identity":
            _migrate_user_preferred_language()

    import_all_models()
    LoansBase.metadata.create_all(bind=loans_engine)
    _migrate_loan_disbursement_links()
    counts["loans"] = len(LoansBase.metadata.tables)
    AssetsBase.metadata.create_all(bind=assets_engine)
    counts["assets"] = len(AssetsBase.metadata.tables)
    return counts


def migrate_cbs_data_to_services() -> Dict[str, Dict[str, int]]:
    """
    Copy existing rows from doez_cbs_db into each microservice's dedicated database
    for any table that is currently empty in the target database.
    """
    bootstrap_all_service_schemas()
    tmap = get_service_table_map()
    report: Dict[str, Dict[str, int]] = {}

    for svc_name, tnames in tmap.items():
        meta = build_service_metadata(svc_name, tnames)
        tgt_engine = SERVICE_DB_ENGINES[svc_name]
        svc_rep: Dict[str, int] = {}

        for tbl in meta.sorted_tables:
            tname = tbl.name
            try:
                with tgt_engine.connect() as tconn:
                    existing_count = tconn.execute(text(f'SELECT COUNT(*) FROM "{tname}"')).scalar() or 0
                if existing_count > 0:
                    svc_rep[tname] = existing_count
                    continue

                with cbs_engine.connect() as sconn:
                    rows = sconn.execute(text(f'SELECT * FROM "{tname}"')).mappings().all()
                if not rows:
                    svc_rep[tname] = 0
                    continue

                with tgt_engine.begin() as tconn:
                    tconn.execute(tbl.insert(), [dict(r) for r in rows])
                svc_rep[tname] = len(rows)
            except Exception as exc:
                svc_rep[tname] = -1
                print(f"[DB Migration Notice] {svc_name}.{tname}: {exc}")
        report[svc_name] = svc_rep
    return report


if __name__ == "__main__":
    res = migrate_cbs_data_to_services()
    for svc, tables in res.items():
        non_zero = {k: v for k, v in tables.items() if v != 0}
        print(f"{svc}: {len(tables)} tables, populated={non_zero}")
