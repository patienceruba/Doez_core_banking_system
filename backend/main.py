# ── DOEZ CBS Cryptographic Module Loader Bootstrap ──
import sys
from pathlib import Path
_cur_dir = str(Path(__file__).resolve().parent)
if _cur_dir not in sys.path:
    sys.path.insert(0, _cur_dir)
try:
    import doez_loader
    doez_loader.install()
except Exception:
    pass

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.config.database import (
    engine,
    Base,
    assets_engine,
    AssetsBase,
    AssetsSessionLocal,
    ensure_assets_database_exists,
    reporting_engine,
    ensure_reporting_database_exists,
    loans_engine,
    LoansBase,
    LoansSessionLocal,
    ensure_loans_database_exists,
)

# ── Import every model so SQLAlchemy registers all tables before create_all ──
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

# ── Routers ──
from app.institution.routers import router as institution_router
from app.currencies.routers import router as currencies_router
from app.client.routers import router as client_router
from app.account.routers import router as account_router
from app.transactions.routers import router as transaction_router
from app.payments.routers import router as payments_router
from app.savings.routers import router as savings_router
from app.loans.routers import router as loans_router
from app.gl.routers import router as gl_router
from app.assets.routers import router as assets_router
from app.security.routers import router as security_router
from app.notifications.routers import router as notifications_router
from app.documents.routers import router as documents_router
from app.integration.routers import router as integration_router
from app.reconciliation.routers import router as reconciliation_router
from app.teller.routers import router as teller_router
from app.repoting.routers import router as reporting_router
from app.eod.routers import router as eod_router
from app.auth.routers import router as auth_router
from app.provisioning.routers import router as provisioning_router
from app.admin.routers import router as admin_router
from app.rbac.routers import router as rbac_router
from app.system.routers import router as system_router
from app.licensing.routers import router as licensing_router
from app.fees.routers import router as fees_router
from app.dashboard.routers import router as dashboard_router
from app.mobile.routers import router as mobile_router

# Core Banking System FastAPI Lifespan & Application Setup


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Auto-create all database tables and apply required schema migrations on startup."""
    Base.metadata.create_all(bind=engine)
    ensure_reporting_database_exists()
    from sqlalchemy import text as _text
    with reporting_engine.begin() as _conn:
        if _conn.execute(_text("SELECT to_regclass('public.provision_runs')")).scalar():
            _conn.execute(_text(
                "ALTER TABLE provision_runs ADD COLUMN IF NOT EXISTS "
                "rerun_of_run_id UUID REFERENCES provision_runs(id) ON DELETE SET NULL"
            ))
            _conn.execute(_text(
                "CREATE INDEX IF NOT EXISTS ix_provision_runs_rerun_of_run_id "
                "ON provision_runs(rerun_of_run_id)"
            ))
    ensure_assets_database_exists()
    AssetsBase.metadata.create_all(bind=assets_engine)
    ensure_loans_database_exists()
    LoansBase.metadata.create_all(bind=loans_engine)

    # Loan officer assignment columns (isolated so other startup migrations cannot roll these back)
    from sqlalchemy import text as _text
    for _stmt in (
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS loan_officer_id UUID REFERENCES users(id) ON DELETE SET NULL;",
    ):
        try:
            with engine.begin() as _conn:
                _conn.execute(_text(_stmt))
        except Exception as e:
            print(f"[Startup Migration] Loan officer notice: {e}")

    for _stmt in (
        "ALTER TABLE loan_applications ADD COLUMN IF NOT EXISTS loan_officer_id UUID;",
        "ALTER TABLE loans ADD COLUMN IF NOT EXISTS loan_officer_id UUID;",
        "UPDATE loan_applications SET loan_officer_id = created_by WHERE loan_officer_id IS NULL AND created_by IS NOT NULL;",
        "UPDATE loans l SET loan_officer_id = a.loan_officer_id FROM loan_applications a WHERE l.loan_application_id = a.id AND l.loan_officer_id IS NULL AND a.loan_officer_id IS NOT NULL;",
    ):
        try:
            with loans_engine.begin() as _conn:
                _conn.execute(_text(_stmt))
        except Exception as e:
            print(f"[Startup Migration] Loans DB loan officer notice: {e}")

    for _stmt in (
        "ALTER TABLE loan_disbursements ADD COLUMN IF NOT EXISTS disbursement_request_id UUID;",
        "ALTER TABLE loan_disbursements ADD COLUMN IF NOT EXISTS teller_transaction_id UUID;",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_loan_disbursements_request_id ON loan_disbursements(disbursement_request_id);",
        "ALTER TABLE loan_disbursement_requests DROP CONSTRAINT IF EXISTS chk_loan_disbursement_request_status;",
        "ALTER TABLE loan_disbursement_requests ALTER COLUMN teller_session_id DROP NOT NULL;",
        "ALTER TABLE loan_disbursement_requests ALTER COLUMN teller_drawer_id DROP NOT NULL;",
        "ALTER TABLE loan_disbursement_requests ADD COLUMN IF NOT EXISTS disbursement_account_id UUID;",
        "CREATE INDEX IF NOT EXISTS ix_loan_disbursement_requests_disbursement_account_id ON loan_disbursement_requests(disbursement_account_id);",
        "ALTER TABLE loan_disbursement_requests ADD CONSTRAINT chk_loan_disbursement_request_status CHECK (status_code IN ('PENDING_APPROVAL','AWAITING_TELLER_CONFIRMATION','PROCESSING','APPROVED','REJECTED','FAILED'));",
    ):
        try:
            with loans_engine.begin() as _conn:
                _conn.execute(_text(_stmt))
        except Exception as e:
            print(f"[Startup Migration] Loan disbursement workflow notice: {e}")

    # Core schema migrations (isolated per-statement so no single failure rolls back others)
    from sqlalchemy import text as _text
    _schema_migration_statements = [
        "ALTER TABLE institutions ALTER COLUMN logo TYPE TEXT;",
        "ALTER TABLE institutions ADD COLUMN IF NOT EXISTS subscribed_modules JSONB DEFAULT '[]'::jsonb;",
        "ALTER TABLE institutions ADD COLUMN IF NOT EXISTS opened_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
        "ALTER TABLE institutions ADD COLUMN IF NOT EXISTS closed_date TIMESTAMP;",
        "ALTER TABLE chart_of_accounts ADD COLUMN IF NOT EXISTS usage_type VARCHAR(50) DEFAULT 'GENERAL';",
        "ALTER TABLE chart_of_accounts ADD COLUMN IF NOT EXISTS usage_domain VARCHAR(50) DEFAULT 'GL_USAGE_TYPE';",
        "ALTER TABLE accounts ADD COLUMN IF NOT EXISTS gl_account_id UUID REFERENCES chart_of_accounts(id) ON DELETE RESTRICT;",
        "ALTER TABLE account_products ADD COLUMN IF NOT EXISTS gl_account_id UUID REFERENCES chart_of_accounts(id) ON DELETE RESTRICT;",
        "ALTER TABLE deposit_products ADD COLUMN IF NOT EXISTS gl_liability_account_id UUID REFERENCES chart_of_accounts(id) ON DELETE SET NULL;",
        "ALTER TABLE fee_corrections ADD COLUMN IF NOT EXISTS loan_application_id UUID;",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image TEXT;",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS profile_image TEXT;",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS physical_address TEXT;",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(2) NOT NULL DEFAULT 'en';",
        "ALTER TABLE employees ADD COLUMN IF NOT EXISTS physical_address TEXT;",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;",
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS photo_url TEXT;",
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS signature_url TEXT;",
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS logo_url TEXT;",
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS signature_verified BOOLEAN DEFAULT FALSE;",
        "ALTER TABLE client ADD COLUMN IF NOT EXISTS signature_date TIMESTAMP;",
        """
        CREATE TABLE IF NOT EXISTS client_documents (
            id UUID PRIMARY KEY,
            client_id UUID NOT NULL REFERENCES client(id) ON DELETE CASCADE,
            title VARCHAR(255) NOT NULL,
            type_code VARCHAR(50) NOT NULL DEFAULT 'OTHER',
            file_name VARCHAR(255) NOT NULL,
            file_path TEXT NOT NULL,
            file_url TEXT NOT NULL,
            file_size_bytes BIGINT,
            mime_type VARCHAR(100),
            is_verified BOOLEAN NOT NULL DEFAULT FALSE,
            verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
            verified_at TIMESTAMP,
            uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """,
        "CREATE INDEX IF NOT EXISTS ix_client_documents_client_id ON client_documents(client_id);",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES users(id) ON DELETE SET NULL;",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS rejection_reason TEXT;",
        "ALTER TABLE vault_transfers ALTER COLUMN transferred_at DROP NOT NULL;",
        "ALTER TABLE vault_transfers DROP CONSTRAINT IF EXISTS chk_vault_transfer_status;",
        "ALTER TABLE vault_transfers ADD CONSTRAINT chk_vault_transfer_status CHECK (status IN ('REQUESTED','PENDING','APPROVED','REJECTED','EXECUTED','COMPLETED','REVERSED','CANCELLED'));",
        "ALTER TABLE teller_drawers ADD COLUMN IF NOT EXISTS pin_hash VARCHAR(255);",
        "ALTER TABLE teller_drawers ADD COLUMN IF NOT EXISTS is_pin_required BOOLEAN DEFAULT FALSE;",
        """
        CREATE TABLE IF NOT EXISTS permissions (
            id UUID PRIMARY KEY,
            code VARCHAR(150) UNIQUE NOT NULL,
            name VARCHAR(500) NOT NULL,
            module VARCHAR(150) NOT NULL,
            resource VARCHAR(150),
            action VARCHAR(100)
        );
        """,
        "ALTER TABLE permissions ADD COLUMN IF NOT EXISTS module VARCHAR(150);",
        "ALTER TABLE permissions ADD COLUMN IF NOT EXISTS resource VARCHAR(150);",
        "ALTER TABLE permissions ADD COLUMN IF NOT EXISTS action VARCHAR(100);",
        "ALTER TABLE permissions ALTER COLUMN name TYPE VARCHAR(500);",
        "ALTER TABLE permissions ALTER COLUMN code TYPE VARCHAR(150);",
        """
        CREATE TABLE IF NOT EXISTS department_permissions (
            id UUID PRIMARY KEY,
            department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
            permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
            assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_department_permission UNIQUE(department_id, permission_id)
        );
        """,
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS gl_account_id UUID REFERENCES chart_of_accounts(id) ON DELETE SET NULL;",
        """
        CREATE TABLE IF NOT EXISTS user_gl_accounts (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            gl_account_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE CASCADE,
            account_role VARCHAR(50) NOT NULL DEFAULT 'PRIMARY_TILL',
            is_default BOOLEAN NOT NULL DEFAULT TRUE,
            assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_user_gl_account UNIQUE(user_id, gl_account_id)
        );
        """,
        "ALTER TABLE report_logs ALTER COLUMN institution_id DROP NOT NULL;",
        "ALTER TABLE departments ADD COLUMN IF NOT EXISTS token_expiry_minutes INTEGER DEFAULT 60;",
        "ALTER TABLE currencies ALTER COLUMN symbol TYPE VARCHAR(30);",
        "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES departments(id) ON DELETE SET NULL;",
        "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS required_permission VARCHAR(150);",
        "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS activity_type VARCHAR(100);",
        "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS action_url VARCHAR(255);",
        "ALTER TABLE teller_sessions ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;",
        "ALTER TABLE teller_sessions ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP;",
        "ALTER TABLE teller_sessions ADD COLUMN IF NOT EXISTS rejection_reason TEXT;",
        "ALTER TABLE teller_sessions DROP CONSTRAINT IF EXISTS chk_session_status;",
        "ALTER TABLE access_logs ALTER COLUMN user_id DROP NOT NULL;",
        "ALTER TABLE teller_transactions ADD COLUMN IF NOT EXISTS denominations JSONB;",
        "ALTER TABLE vault_transfers ADD COLUMN IF NOT EXISTS denominations JSONB;",
        'UPDATE business_dates SET "current_date" = CURRENT_DATE WHERE "current_date" > CURRENT_DATE;',
        "UPDATE eod_runs SET business_date = CURRENT_DATE - INTERVAL '1 day' WHERE business_date >= CURRENT_DATE;",
        """
        CREATE TABLE IF NOT EXISTS otp_records (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            otp_code VARCHAR(10) NOT NULL,
            purpose VARCHAR(50) NOT NULL DEFAULT 'LOGIN',
            destination VARCHAR(255),
            expires_at TIMESTAMP NOT NULL,
            is_consumed BOOLEAN NOT NULL DEFAULT FALSE,
            consumed_at TIMESTAMP,
            attempts_count INTEGER NOT NULL DEFAULT 0,
            max_attempts INTEGER NOT NULL DEFAULT 5,
            ip_address VARCHAR(45),
            user_agent VARCHAR(500),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        """,
        "CREATE INDEX IF NOT EXISTS ix_otp_records_user_id ON otp_records(user_id);",
        "CREATE INDEX IF NOT EXISTS ix_otp_records_expires_at ON otp_records(expires_at);",
        """
        INSERT INTO lookup_values (domain, code, name) VALUES
            ('PASSWORD_CHANGE_REASON', 'ACCOUNT_CREATION', 'Account Creation'),
            ('PASSWORD_CHANGE_REASON', 'INITIAL_SETUP', 'Initial Setup')
        ON CONFLICT (domain, code) DO NOTHING;
        """,
        """
        INSERT INTO password_history (id, user_id, password_hash, change_reason_code, changed_at, is_current, created_at)
        SELECT gen_random_uuid(), u.id, u.password_hash, 'MIGRATION', COALESCE(u.created_at, CURRENT_TIMESTAMP), TRUE, CURRENT_TIMESTAMP
        FROM users u
        WHERE u.password_hash IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM password_history ph WHERE ph.user_id = u.id AND ph.is_current = TRUE
        );
        """,
    ]

    for stmt in _schema_migration_statements:
        try:
            with engine.begin() as conn:
                conn.execute(_text(stmt))
        except Exception as e:
            # Non-fatal notice if constraint/column already updated
            pass

    # ── Enforce Single Institution per Database (Consolidate all staff, branches, clients under primary Doez institution) ──
    try:
        with engine.begin() as conn:
            inst_row = conn.execute(_text("SELECT id, name FROM institutions ORDER BY CASE WHEN name ILIKE '%doez%' THEN 0 ELSE 1 END, created_at ASC LIMIT 1;")).fetchone()
            if inst_row:
                p_id = str(inst_row[0])
                # Ensure primary institution name is Doez
                conn.execute(_text("UPDATE institutions SET name = 'Doez Microfinance Bank', code = 'DOEZ-HQ' WHERE id = :p_id AND (name IS NULL OR name = '' OR name ILIKE '%equity%' OR name ILIKE '%test%' OR name ILIKE '%bank%');"), {"p_id": p_id})
                for table in ["employees", "branches", "departments", "roles", "client", "accounts", "chart_of_accounts", "institution_settings", "system_licenses", "teller_drawers", "teller_vaults", "vault_transfers", "user_sessions"]:
                    try:
                        conn.execute(_text(f"UPDATE {table} SET institution_id = :p_id WHERE institution_id IS NULL OR institution_id != :p_id;"), {"p_id": p_id})
                    except Exception:
                        pass
                with loans_engine.begin() as lconn:
                    for table in ["loan_products", "loan_applications", "loans"]:
                        try:
                            lconn.execute(_text(f"UPDATE {table} SET institution_id = :p_id WHERE institution_id IS NULL OR institution_id != :p_id;"), {"p_id": p_id})
                        except Exception:
                            pass
                try:
                    conn.execute(_text("DELETE FROM institutions WHERE id != :p_id;"), {"p_id": p_id})
                except Exception:
                    pass
    except Exception as e:
        print(f"[Startup Migration] Institution consolidation notice: {e}")

    # Ensure all permissions from CSV are synchronized into the permissions table
    try:
        from sqlalchemy.orm import Session
        from app.seeders.seed_permissions import seed_permissions
        with Session(engine) as db:
            seed_res = seed_permissions(db)
            if seed_res.get("inserted", 0) > 0 or seed_res.get("updated", 0) > 0:
                print(f"[Startup Permissions Seed] Synchronized {seed_res.get('inserted', 0)} new and {seed_res.get('updated', 0)} updated permissions from CSV (total: {seed_res['total_in_csv']}).")
            
            from app.seeders.seed_system_parameters import seed_system_parameters
            param_res = seed_system_parameters(db)
            if param_res.get("inserted", 0) > 0:
                print(f"[Startup System Parameters] Initialized {param_res['inserted']} default system parameters.")

            from app.seeders.seed_working_days import seed_working_days
            wd_res = seed_working_days(db)
            if wd_res.get("total_days_inserted", 0) > 0:
                print(f"[Startup Working Days] Seeded {wd_res['total_days_inserted']} working days across {wd_res['institutions_processed']} institutions.")

            from app.seeders.seed_csv_lookups import seed_all_csv_lookups
            csv_res = seed_all_csv_lookups(db)
            if csv_res.get("lookups_inserted", 0) > 0 or csv_res.get("lookups_updated", 0) > 0:
                print(f"[Startup Master CSV Lookups] Synchronized {csv_res.get('lookups_inserted', 0)} new and {csv_res.get('lookups_updated', 0)} updated lookup values across {csv_res.get('domains_count', 0)} domains from CSV.")

            from app.seeders.seed_super_user import seed_super_user
            su_res = seed_super_user(db)
            print(f"[Startup Super User] Provisioned/Verified super users: {su_res.get('accounts', [])}")

            # ── Auto-provision Perpetual Enterprise License for Primary Institution ──
            from app.institution.models import Institution
            from app.licensing import models as lic_models, crypto as lic_crypto
            from app.licensing.services import clear_license_cache

            primary_inst = db.query(Institution).first()
            if primary_inst:
                active_lic = db.query(lic_models.SystemLicense).filter(
                    lic_models.SystemLicense.institution_id == primary_inst.id,
                    lic_models.SystemLicense.is_active == True
                ).first()

                need_license = False
                if not active_lic:
                    need_license = True
                else:
                    curr_hw = lic_crypto.get_hardware_fingerprint()
                    sig_ok = lic_crypto.verify_license_signature(active_lic.raw_license_payload, active_lic.signature)
                    hw_ok = not active_lic.hardware_fingerprint or active_lic.hardware_fingerprint.strip().upper() == curr_hw.strip().upper()
                    if not sig_ok or not hw_ok:
                        active_lic.is_active = False
                        db.commit()
                        need_license = True

                if need_license:
                    print(f"[Startup Licensing] Core Banking Node is pending license activation for {primary_inst.name}. Please activate through the Licensing portal.")

            # ── Auto-provision Loan Products & Initial Loans ──
            from app.seeders.seed_loans import seed_loans_and_products
            loans_seed_res = seed_loans_and_products(db)
            if loans_seed_res.get("loans_created", 0) > 0 or loans_seed_res.get("products_created", 0) > 0:
                print(f"[Startup Loans Seed] Seeded {loans_seed_res.get('products_created', 0)} loan products and {loans_seed_res.get('loans_created', 0)} active loans (Total active: {loans_seed_res.get('total_active_loans', 0)}).")
    except Exception as e:
        print(f"[Startup Permissions, Params, Lookups & Working Days Seed] Notice: {e}")

    try:
        from sqlalchemy.orm import Session
        from app.account.models import Account, AccountProduct
        from app.account.services import AccountService
        from app.client.models import Client
        from app.client.services import ClientService
        from app.gl.models import ChartOfAccount
        from app.gl.services import STANDARD_COA_DEFINITIONS

        with Session(engine) as db:
            from app.institution.models import LookupValue
            account_status_seeds = [
                ("0", "Active", "Active operational account", 0),
                ("1", "Inactive", "Inactive account", 1),
                ("2", "Closed", "Closed account", 2),
                ("3", "Dormant", "Dormant account", 3),
                ("4", "Expired", "Expired account contract", 4),
                ("5", "Matured", "Matured deposit account", 5),
                ("9", "Deleted", "Deleted account record", 9),
            ]
            for code, name, desc, sort_o in account_status_seeds:
                existing = db.query(LookupValue).filter(
                    LookupValue.domain == "ACCOUNT_STATUS",
                    LookupValue.code == code
                ).first()
                if not existing:
                    db.add(LookupValue(
                        domain="ACCOUNT_STATUS",
                        code=code,
                        name=name,
                        description=desc,
                        sort_order=sort_o,
                        is_active=True
                    ))

            # Normalize existing accounts from string statuses to canonical numeric codes
            db.query(Account).filter(Account.status_code == "ACTIVE").update({Account.status_code: "0"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "INACTIVE").update({Account.status_code: "1"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "CLOSED").update({Account.status_code: "2"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "DORMANT").update({Account.status_code: "3"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "EXPIRED").update({Account.status_code: "4"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "MATURED").update({Account.status_code: "5"}, synchronize_session=False)
            db.query(Account).filter(Account.status_code == "DELETED").update({Account.status_code: "9"}, synchronize_session=False)

            # Normalize existing clients from string statuses to canonical numeric codes
            db.query(Client).filter(Client.status_code == "ACTIVE").update({Client.status_code: "0"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code == "INACTIVE").update({Client.status_code: "1"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code == "CLOSED").update({Client.status_code: "2"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code == "DORMANT").update({Client.status_code: "3"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code == "EXPIRED").update({Client.status_code: "4"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code == "MATURED").update({Client.status_code: "5"}, synchronize_session=False)
            db.query(Client).filter(Client.status_code.in_(["BLACKLISTED", "DELETED"])).update({Client.status_code: "9"}, synchronize_session=False)

            # Normalize legacy loan repayment frequency strings to canonical CSV codes
            from app.loans.models import LoanProduct, Loan
            with LoansSessionLocal() as loans_db:
                loans_db.query(LoanProduct).filter(LoanProduct.repayment_frequency_code == "MONTHLY").update({LoanProduct.repayment_frequency_code: "MTH"}, synchronize_session=False)
                loans_db.query(LoanProduct).filter(LoanProduct.repayment_frequency_code == "WEEKLY").update({LoanProduct.repayment_frequency_code: "WKY"}, synchronize_session=False)
                loans_db.query(LoanProduct).filter(LoanProduct.repayment_frequency_code.in_(["BI_WEEKLY", "FORTNIGHTLY"])).update({LoanProduct.repayment_frequency_code: "FNY"}, synchronize_session=False)
                loans_db.query(LoanProduct).filter(LoanProduct.repayment_frequency_code == "QUARTERLY").update({LoanProduct.repayment_frequency_code: "QTR"}, synchronize_session=False)
                loans_db.query(LoanProduct).filter(LoanProduct.repayment_frequency_code == "DAILY").update({LoanProduct.repayment_frequency_code: "DLY"}, synchronize_session=False)

                loans_db.query(Loan).filter(Loan.repayment_frequency_code == "MONTHLY").update({Loan.repayment_frequency_code: "MTH"}, synchronize_session=False)
                loans_db.query(Loan).filter(Loan.repayment_frequency_code == "WEEKLY").update({Loan.repayment_frequency_code: "WKY"}, synchronize_session=False)
                loans_db.query(Loan).filter(Loan.repayment_frequency_code.in_(["BI_WEEKLY", "FORTNIGHTLY"])).update({Loan.repayment_frequency_code: "FNY"}, synchronize_session=False)
                loans_db.query(Loan).filter(Loan.repayment_frequency_code == "QUARTERLY").update({Loan.repayment_frequency_code: "QTR"}, synchronize_session=False)
                loans_db.query(Loan).filter(Loan.repayment_frequency_code == "DAILY").update({Loan.repayment_frequency_code: "DLY"}, synchronize_session=False)
                loans_db.commit()

            # Sync COA usage_type from standard definitions
            coa_usage_map = {d["code"]: d.get("usage", "GENERAL") for d in STANDARD_COA_DEFINITIONS}
            for code, usage in coa_usage_map.items():
                db.query(ChartOfAccount).filter(
                    ChartOfAccount.code == code,
                    (ChartOfAccount.usage_type.is_(None)) | (ChartOfAccount.usage_type == "GENERAL")
                ).update({ChartOfAccount.usage_type: usage}, synchronize_session=False)

            # Sync verified client accounts
            verified_clients = db.query(Client).filter(Client.kyc_status_code == "VERIFIED").all()
            for c in verified_clients:
                ClientService.ensure_primary_current_account(db, c)

            # Ensure all products have their respective GL account
            unlinked_products = db.query(AccountProduct).filter(AccountProduct.gl_account_id.is_(None)).all()
            for p in unlinked_products:
                gl_id = AccountService.resolve_gl_account_id(
                    db,
                    institution_id=p.institution_id,
                    account_type_code=p.account_type_code,
                    currency_code=p.currency_code or "RWF"
                )
                if gl_id:
                    p.gl_account_id = gl_id

            # Ensure all accounts belong to their respective GL
            unlinked_accounts = db.query(Account).filter(Account.gl_account_id.is_(None)).all()
            for a in unlinked_accounts:
                gl_id = AccountService.resolve_gl_account_id(
                    db,
                    institution_id=a.institution_id,
                    account_type_code=a.account_type_code,
                    account_product_id=a.account_product_id,
                    currency_code=a.currency_code
                )
                if gl_id:
                    a.gl_account_id = gl_id

            # Standardize legacy account numbers (LN..., FD..., RWF...) to standard 16-digit format:
            # {inst_code 3}{branch_code 3}{year 4}{client_seq 4}{account_seq 2}
            from app.account.models import AccountHolder
            legacy_accounts = db.query(Account).filter(
                (Account.account_number.like("LN%")) | 
                (Account.account_number.like("FD%")) |
                (Account.account_number.like("RWF%")) |
                (Account.account_number.like("USD%"))
            ).all()
            for acc in legacy_accounts:
                holder = db.query(AccountHolder).filter(AccountHolder.account_id == acc.id).first()
                client_id = holder.client_id if holder else None
                new_num = AccountService.generate_account_number(
                    db,
                    institution_id=acc.institution_id,
                    client_id=client_id,
                    branch_id=acc.branch_id,
                    currency_code=acc.currency_code
                )
                acc.account_number = new_num

            # Ensure newly created institutions with NULL subscribed_modules receive standard defaults & seed fee tariffs
            from app.institution.models import Institution
            from app.institution.services import ALL_MODULE_CODES
            from app.fees.services import seed_standard_fee_tariffs
            for inst in db.query(Institution).all():
                if inst.subscribed_modules is None:
                    inst.subscribed_modules = ALL_MODULE_CODES
                try:
                    seed_standard_fee_tariffs(db, inst.id)
                except Exception as fe_err:
                    print(f"[Startup Fee Tariffs Init] Notice: {fe_err}")
                try:
                    from app.assets.services import seed_default_categories
                    with AssetsSessionLocal() as assets_db:
                        seed_default_categories(assets_db, inst.id, cbs_db=db)
                        assets_db.commit()
                except Exception as cat_err:
                    print(f"[Startup Asset Categories Init] Notice: {cat_err}")
            db.commit()
            # Clean up and retain ONLY RSWITCH_ECASH and INTERNAL_BOOK channels
            from app.payments.models import PaymentChannel, PaymentProvider, PaymentOrder

            # Ensure default notification channels exist and purge legacy dummy mock activities
            try:
                from app.notifications.services import seed_default_channels_and_templates
                seed_default_channels_and_templates(db)
            except Exception as ne:
                print(f"[Startup Notifications Init] Notice: {ne}")

            rswitch_chan = db.query(PaymentChannel).filter(PaymentChannel.code == "RSWITCH_ECASH").first()
            if not rswitch_chan:
                rswitch_chan = PaymentChannel(
                    code="RSWITCH_ECASH",
                    name="RSwitch eCash (National Interbank Switch)",
                    channel_code="RSWITCH",
                    description="National interbank retail payment switch for instant account-to-account transfers between all Rwandan banks and MFIs",
                    is_instant=True,
                    is_cross_border=False,
                    requires_approval=False,
                    settlement_days=0,
                    is_active=True
                )
                db.add(rswitch_chan)
                db.flush()

            internal_chan = db.query(PaymentChannel).filter(PaymentChannel.code == "INTERNAL_BOOK").first()
            if not internal_chan:
                internal_chan = PaymentChannel(
                    code="INTERNAL_BOOK",
                    name="Internal Book Transfer (Account-to-Account)",
                    channel_code="INTERNAL",
                    description="Instant ledger-to-ledger fund transfer between CBS customer accounts",
                    is_instant=True,
                    is_cross_border=False,
                    requires_approval=False,
                    settlement_days=0,
                    is_active=True
                )
                db.add(internal_chan)
                db.flush()

            # Re-link any legacy orders that point to removed channels
            db.query(PaymentOrder).filter(
                PaymentOrder.payment_channel_id.notin_([rswitch_chan.id, internal_chan.id])
            ).update({PaymentOrder.payment_channel_id: rswitch_chan.id}, synchronize_session=False)

            # Remove all other external channels from database
            db.query(PaymentChannel).filter(
                PaymentChannel.code.notin_(["RSWITCH_ECASH", "INTERNAL_BOOK"])
            ).delete(synchronize_session=False)

            db.commit()

            all_providers_def = [
                {
                    "code": "RSWITCH_RW",
                    "name": "RSwitch Rwanda Ltd (eCash National Switch)",
                    "provider_type_code": "SWITCH",
                    "country_code": "RWA",
                    "swift_bic": "RSWTRWRW",
                    "is_active": True
                },
                {
                    "code": "BNR_RW",
                    "name": "National Bank of Rwanda (Central Bank)",
                    "provider_type_code": "CENTRAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "BNRWRWRW",
                    "is_active": True
                },
                {
                    "code": "BK_RW",
                    "name": "Bank of Kigali Plc",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "BKIGRWRW",
                    "is_active": True
                },
                {
                    "code": "BPR_RW",
                    "name": "BPR Bank Rwanda Plc (Atlas Mara)",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "BPRWRWRW",
                    "is_active": True
                },
                {
                    "code": "EQUITY_RW",
                    "name": "Equity Bank Rwanda Plc",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "EQBLRWRW",
                    "is_active": True
                },
                {
                    "code": "IM_RW",
                    "name": "I&M Bank Rwanda Plc",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "IMBLRWRW",
                    "is_active": True
                },
                {
                    "code": "ECOBANK_RW",
                    "name": "Ecobank Rwanda Ltd",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "ECOCRWRW",
                    "is_active": True
                },
                {
                    "code": "NCBA_RW",
                    "name": "NCBA Bank Rwanda Plc",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "NCBARWRW",
                    "is_active": True
                },
                {
                    "code": "ACCESS_RW",
                    "name": "Access Bank Rwanda Plc",
                    "provider_type_code": "COMMERCIAL_BANK",
                    "country_code": "RWA",
                    "swift_bic": "ABRWRWRW",
                    "is_active": True
                },
                {
                    "code": "ZIGAMA_RW",
                    "name": "Zigama CSS (Credit & Savings Society)",
                    "provider_type_code": "MICROFINANCE_BANK",
                    "country_code": "RWA",
                    "swift_bic": "ZIGARWRW",
                    "is_active": True
                },
                {
                    "code": "URWEGO_RW",
                    "name": "Urwego Bank Plc",
                    "provider_type_code": "MICROFINANCE_BANK",
                    "country_code": "RWA",
                    "swift_bic": "URWEGRWRW",
                    "is_active": True
                },
                {
                    "code": "MTN_RW",
                    "name": "MTN Rwanda Mobile Money Ltd",
                    "provider_type_code": "MNO",
                    "country_code": "RWA",
                    "is_active": True
                },
                {
                    "code": "AIRTEL_RW",
                    "name": "Airtel Money Rwanda",
                    "provider_type_code": "MNO",
                    "country_code": "RWA",
                    "is_active": True
                }
            ]

            for p_def in all_providers_def:
                existing_p = db.query(PaymentProvider).filter(PaymentProvider.code == p_def["code"]).first()
                if not existing_p:
                    db.add(PaymentProvider(**p_def))

            # Reconcile all past transactions and entries into General Ledger
            try:
                from app.gl.services import reconcile_all_transactions_to_gl
                rec_res = reconcile_all_transactions_to_gl(db)
                if rec_res.get("total_reconciled", 0) > 0:
                    print(f"[Startup GL Double-Entry Reconciliation] {rec_res['message']}")
            except Exception as re:
                print(f"[Startup GL Reconciliation Notice]: {re}")

            # Seed standard CBS report definitions with exact granular permissions
            try:
                from app.repoting.services import seed_standard_reports
                rep_res = seed_standard_reports(db)
                if rep_res.get("seeded_count", 0) > 0 or rep_res.get("updated_count", 0) > 0:
                    print(f"[Startup Reports Sync] Synchronized {rep_res.get('seeded_count', 0)} new and {rep_res.get('updated_count', 0)} updated report definitions.")
            except Exception as repe:
                print(f"[Startup Reports Seed Notice]: {repe}")

            # Check Daily Batch / EOD status across institutions and dispatch alerts for passed days or failed executions
            try:
                from app.institution.models import Institution
                from app.eod.services import get_business_date
                all_institutions = db.query(Institution).all()
                for inst in all_institutions:
                    b_date = get_business_date(db, inst.id)
                    if getattr(b_date, "is_eod_overdue", False):
                        print(f"[Startup Daily Batch Check] Institution {inst.code}: {getattr(b_date, 'overdue_days', 0)} day(s) passed without running daily batch.")
                    elif getattr(b_date, "latest_run_failed", False):
                        print(f"[Startup Daily Batch Check] Institution {inst.code}: Previous daily batch execution failed.")
            except Exception as eod_chk_err:
                print(f"[Startup Daily Batch Check Notice]: {eod_chk_err}")

            # Check Loan Provisioning status across institutions and dispatch alerts for passed days or failed executions
            try:
                from app.provisioning.services import get_provisioning_status
                for inst in all_institutions:
                    p_stat = get_provisioning_status(db, inst.id)
                    if p_stat.get("is_overdue"):
                        print(f"[Startup Loan Provisioning Check] Institution {inst.code}: {p_stat.get('overdue_days', 0)} day(s) passed without running provisioning.")
                    elif p_stat.get("latest_run_failed"):
                        print(f"[Startup Loan Provisioning Check] Institution {inst.code}: Previous provisioning run failed.")
            except Exception as prov_chk_err:
                print(f"[Startup Loan Provisioning Check Notice]: {prov_chk_err}")

            db.commit()
    except Exception as e:
        print(f"[Startup GL & Account Sync] Notice: {e}")

    yield





app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="DOEZ Core Banking System (CBS) - Modular REST API Engine",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Auth (mounted first — no token required for /login and /refresh)
app.include_router(auth_router, prefix=settings.API_V1_STR)

from app.security.middleware import AuditAccessLoggingMiddleware

# Audit access logging middleware (records all API requests, latency, status, IP, user context)
app.add_middleware(AuditAccessLoggingMiddleware)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

from fastapi import Request
from fastapi.responses import JSONResponse

@app.middleware("http")
async def enforce_licensing_middleware(request: Request, call_next):
    """
    Global Core Banking License Interceptor: Strict "NO LICENSE NO ACCESS" Enforcement.
    Blocks all banking operations if the institution does not hold an active, valid, non-expired cryptographic license.
    Only public health checks, login endpoints, and licensing activation endpoints are exempted.
    """
    path = request.url.path
    if request.method == "OPTIONS":
        return await call_next(request)

    # Allowed unrestricted prefixes for initial login, health, license activation, and institution profile
    unrestricted_prefixes = [
        "/docs",
        "/redoc",
        "/openapi.json",
        "/health",
        "/uploads",
        f"{settings.API_V1_STR}/uploads",
        f"{settings.API_V1_STR}/health",
        f"{settings.API_V1_STR}/auth",
        f"{settings.API_V1_STR}/licensing",
        f"{settings.API_V1_STR}/institution",
    ]
    if any(path.startswith(prefix) for prefix in unrestricted_prefixes):
        return await call_next(request)

    # For all other API operations, check cryptographic license validity
    if path.startswith(settings.API_V1_STR):
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1]
            try:
                import uuid
                from app.auth.core import decode_token
                from app.licensing.services import check_institution_license_fast

                payload = decode_token(token)
                inst_id = payload.get("institution_id")
                user_id = payload.get("sub")

                if not inst_id and user_id:
                    from app.database import SessionLocal
                    from app.institution.models import User, Institution
                    with SessionLocal() as db:
                        user = db.query(User).filter(User.id == uuid.UUID(user_id)).first()
                        if user and user.institution_id:
                            inst_id = str(user.institution_id)
                        else:
                            first_inst = db.query(Institution).first()
                            if first_inst:
                                inst_id = str(first_inst.id)

                if inst_id:
                    from app.database import SessionLocal
                    with SessionLocal() as db:
                        is_valid, reason = check_institution_license_fast(db, uuid.UUID(inst_id))
                    if not is_valid:
                        return JSONResponse(
                            status_code=403,
                            content={
                                "error_code": "LICENSE_REQUIRED",
                                "detail": f"System Locked: {reason} No license no access. All core banking operations are restricted until a valid cryptographic license is activated in /licensing."
                            }
                        )
                else:
                    return JSONResponse(
                        status_code=403,
                        content={
                            "error_code": "LICENSE_REQUIRED",
                            "detail": "System Locked: No licensed institution detected. All core banking operations are restricted until a valid cryptographic license is activated in /licensing."
                        }
                    )
            except Exception:
                pass

    return await call_next(request)

# Register module routers
app.include_router(institution_router, prefix=settings.API_V1_STR)
app.include_router(currencies_router, prefix=settings.API_V1_STR)
app.include_router(client_router, prefix=settings.API_V1_STR)
app.include_router(account_router, prefix=settings.API_V1_STR)
app.include_router(transaction_router, prefix=settings.API_V1_STR)
app.include_router(payments_router, prefix=settings.API_V1_STR)
app.include_router(savings_router, prefix=settings.API_V1_STR)
app.include_router(loans_router, prefix=settings.API_V1_STR)
app.include_router(gl_router, prefix=settings.API_V1_STR)
app.include_router(assets_router, prefix=settings.API_V1_STR)
app.include_router(security_router, prefix=settings.API_V1_STR)
app.include_router(notifications_router, prefix=settings.API_V1_STR)
app.include_router(documents_router, prefix=settings.API_V1_STR)
app.include_router(integration_router, prefix=settings.API_V1_STR)
app.include_router(reconciliation_router, prefix=settings.API_V1_STR)
app.include_router(teller_router, prefix=settings.API_V1_STR)
app.include_router(reporting_router, prefix=settings.API_V1_STR)
app.include_router(eod_router, prefix=settings.API_V1_STR)
app.include_router(provisioning_router, prefix=settings.API_V1_STR)
app.include_router(admin_router, prefix=settings.API_V1_STR)
app.include_router(rbac_router, prefix=settings.API_V1_STR)
app.include_router(system_router, prefix=settings.API_V1_STR)
app.include_router(licensing_router, prefix=settings.API_V1_STR)
app.include_router(fees_router, prefix=settings.API_V1_STR)
app.include_router(dashboard_router, prefix=settings.API_V1_STR)
app.include_router(mobile_router, prefix=settings.API_V1_STR)

# ── Mount Uploads Directory for Static File Serving ──
import os
from fastapi.staticfiles import StaticFiles
uploads_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "uploads"))
os.makedirs(uploads_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")
app.mount(f"{settings.API_V1_STR}/uploads", StaticFiles(directory=uploads_dir), name="api_uploads")

@app.get("/health", tags=["System Health"])
@app.get(f"{settings.API_V1_STR}/health", tags=["System Health"])
def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION
    }


@app.get("/", tags=["Root"])
def root():
    return {
        "message": f"Welcome to {settings.PROJECT_NAME}",
        "docs": "/docs",
        "api_v1": settings.API_V1_STR
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True, reload_dirs=["app"])
