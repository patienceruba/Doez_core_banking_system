from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, declarative_base, sessionmaker
from app.config import settings


def _make_engine(url: str, pool_size: int = 15, max_overflow: int = 25):
    return create_engine(
        url,
        echo=False,
        pool_size=pool_size,
        max_overflow=max_overflow,
        pool_timeout=30,
        pool_recycle=1800,
        pool_pre_ping=True,
    )


# ── Legacy / Core Monolith Engine (doez_cbs_db) ──────────────────────────────
engine = _make_engine(settings.get_database_url, pool_size=25, max_overflow=35)
cbs_engine = engine
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


# ── Per-Microservice Engines & Session Factories ─────────────────────────────
identity_engine = _make_engine(settings.get_identity_database_url)
IdentitySessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=identity_engine)

accounts_engine = _make_engine(settings.get_accounts_database_url)
AccountsSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=accounts_engine)

ledger_engine = _make_engine(settings.get_ledger_database_url)
LedgerSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=ledger_engine)

payments_engine = _make_engine(settings.get_payments_database_url)
PaymentsSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=payments_engine)

reporting_engine = _make_engine(settings.get_reporting_database_url)
ReportingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=reporting_engine)

assets_engine = _make_engine(settings.get_assets_database_url)
AssetsSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=assets_engine)
AssetsBase = declarative_base()

loans_engine = _make_engine(settings.get_loans_database_url, pool_size=20, max_overflow=30)
LoansSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=loans_engine)
LoansBase = declarative_base()


SERVICE_SESSION_FACTORIES = {
    "identity": IdentitySessionLocal,
    "accounts": AccountsSessionLocal,
    "ledger": LedgerSessionLocal,
    "payments": PaymentsSessionLocal,
    "reporting": ReportingSessionLocal,
}

SERVICE_ENGINES = {
    "cbs": engine,
    "identity": identity_engine,
    "accounts": accounts_engine,
    "ledger": ledger_engine,
    "loans": loans_engine,
    "assets": assets_engine,
    "payments": payments_engine,
    "reporting": reporting_engine,
}


_CROSS_SERVICE_BINDS = None


def _get_cross_service_binds():
    global _CROSS_SERVICE_BINDS
    if _CROSS_SERVICE_BINDS is not None:
        return _CROSS_SERVICE_BINDS

    from microservices.db_bootstrap import (
        SERVICE_DB_ENGINES,
        get_service_table_map,
    )

    svc_tables = get_service_table_map()
    binds = {}
    for svc, table_names in svc_tables.items():
        eng = SERVICE_DB_ENGINES.get(svc)
        if not eng:
            continue
        for tname in table_names:
            table = Base.metadata.tables.get(tname)
            if table is not None:
                binds[table] = eng
    for table in LoansBase.metadata.tables.values():
        binds[table] = loans_engine
    for table in AssetsBase.metadata.tables.values():
        binds[table] = assets_engine
    _CROSS_SERVICE_BINDS = binds
    return binds


def CrossServiceSessionLocal(twophase: bool = False) -> Session:
    """Return a SQLAlchemy Session that routes tables to their owning microservice DB."""
    role = (settings.SERVICE_ROLE or "monolith").strip().lower()
    default_engine = SERVICE_ENGINES.get(role, identity_engine)
    return Session(
        bind=default_engine,
        binds=_get_cross_service_binds(),
        autocommit=False,
        autoflush=False,
        twophase=twophase,
    )


def get_active_session_factory():
    role = (settings.SERVICE_ROLE or "monolith").strip().lower()
    if role == "monolith":
        return SessionLocal
    if role in SERVICE_SESSION_FACTORIES or role in ("loans", "assets"):
        return CrossServiceSessionLocal
    return SessionLocal


def get_db():
    factory = get_active_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()


def get_atomic_repayment_db():
    db = CrossServiceSessionLocal(twophase=True)
    try:
        yield db
    finally:
        db.close()


def get_identity_db():
    db = IdentitySessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_accounts_db():
    db = AccountsSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_ledger_db():
    db = LedgerSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_payments_db():
    db = PaymentsSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_reporting_db():
    db = ReportingSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_assets_db():
    db = AssetsSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_loans_db():
    db = LoansSessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_database_exists(db_name: str) -> None:
    if not db_name or not db_name.replace("_", "").isalnum():
        return
    admin_engine = create_engine(engine.url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            exists = conn.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": db_name},
            ).scalar()
            if not exists:
                conn.execute(text(f'CREATE DATABASE "{db_name}"'))
    finally:
        admin_engine.dispose()


def ensure_assets_database_exists() -> None:
    _ensure_database_exists(settings.ASSETS_DB_NAME)


def ensure_loans_database_exists() -> None:
    _ensure_database_exists(settings.LOANS_DB_NAME)


def ensure_reporting_database_exists() -> None:
    _ensure_database_exists(settings.REPORTING_DB_NAME)


def ensure_all_service_databases_exist() -> None:
    for db_name in (
        settings.IDENTITY_DB_NAME,
        settings.ACCOUNTS_DB_NAME,
        settings.LEDGER_DB_NAME,
        settings.LOANS_DB_NAME,
        settings.ASSETS_DB_NAME,
        settings.PAYMENTS_DB_NAME,
        settings.REPORTING_DB_NAME,
    ):
        _ensure_database_exists(db_name)
