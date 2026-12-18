"""
Permission Seeder
==================
Seeds all permissions from app/permissions_csv/doez_cbs_permissions.csv
into the `permissions` table.

Usage (from backend/ directory inside pipenv shell):
    python -m app.seeders.seed_permissions

Or call the API endpoint:
    POST /api/v1/admin/seed-permissions
"""
import csv
import os
import uuid
from pathlib import Path

CSV_PATH = Path(__file__).parent.parent / "permissions_csv" / "doez_cbs_permissions.csv"


def load_csv_rows() -> list[dict]:
    rows = []
    with open(CSV_PATH, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows.append({
                "code":     row["permission_code"].strip(),
                "name":     row["description"].strip(),
                "module":   row["module"].strip(),
                "resource": row["resource"].strip(),
                "action":   row["action"].strip(),
            })
    return rows


def seed_permissions(db) -> dict:
    """
    Upsert all permissions from the CSV.
    Returns counts of inserted vs already-existing records.
    """
    from sqlalchemy import text
    from app.institution.models import Permission

    # Ensure table and all columns exist in PostgreSQL/SQLite
    try:
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS permissions (
                id UUID PRIMARY KEY,
                code VARCHAR(150) UNIQUE NOT NULL,
                name VARCHAR(500) NOT NULL,
                module VARCHAR(150) NOT NULL,
                resource VARCHAR(150),
                action VARCHAR(100)
            );
        """))
        db.execute(text("ALTER TABLE permissions ADD COLUMN IF NOT EXISTS module VARCHAR(150);"))
        db.execute(text("ALTER TABLE permissions ADD COLUMN IF NOT EXISTS resource VARCHAR(150);"))
        db.execute(text("ALTER TABLE permissions ADD COLUMN IF NOT EXISTS action VARCHAR(100);"))
        db.execute(text("ALTER TABLE permissions ALTER COLUMN name TYPE VARCHAR(500);"))
        db.execute(text("ALTER TABLE permissions ALTER COLUMN code TYPE VARCHAR(150);"))
        db.commit()
    except Exception as e:
        db.rollback()

    rows = load_csv_rows()
    # Ensure every module (plus sidebar modules) has a dedicated VIEW_<MODULE> permission
    # that controls whether the module is displayed on the sidebar.
    sidebar_modules = sorted(
        {r["module"].strip().upper() for r in rows if r.get("module")}
        | {"DASHBOARD", "CHEQUE", "ATM", "ASSET", "FEE", "DOCUMENT", "LICENSING", "INTEGRATION"}
    )
    existing_codes = {r["code"] for r in rows}
    for mod in sidebar_modules:
        if mod == "ALL":
            continue
        view_code = f"VIEW_{mod}"
        if view_code not in existing_codes:
            rows.append({
                "code": view_code,
                "name": f"View {mod.replace('_', ' ').title()} Module (Sidebar)",
                "module": mod,
                "resource": "SIDEBAR",
                "action": "VIEW",
            })
            existing_codes.add(view_code)

    # Ensure every individual report in report_definitions has a dedicated REPORT_<CODE>_VIEW permission
    try:
        from app.config.database import reporting_engine
        with reporting_engine.connect() as rconn:
            rep_rows = rconn.execute(
                text("SELECT code, name, category_code FROM report_definitions ORDER BY category_code, code")
            ).fetchall()
        for rep_code, rep_name, rep_cat in rep_rows:
            if not rep_code:
                continue
            p_code = f"REPORT_{rep_code.strip().upper()}_VIEW"
            if p_code not in existing_codes:
                rows.append({
                    "code": p_code,
                    "name": f"View Report: {rep_name} ({rep_cat})",
                    "module": "Report",
                    "resource": rep_code.strip().upper(),
                    "action": "VIEW",
                })
                existing_codes.add(p_code)
    except Exception:
        pass

    # Dedicated granular Sidebar Menu & Sub-Menu visibility permissions
    sidebar_menu_permissions = [
        # Top-level sidebar items
        ("SIDEBAR_DASHBOARD", "Sidebar Menu: Dashboard", "MENU"),
        ("SIDEBAR_CLIENTS", "Sidebar Menu: Customers", "MENU"),
        ("SIDEBAR_ACCOUNTS", "Sidebar Menu: Accounts", "MENU"),
        ("SIDEBAR_TELLER", "Sidebar Menu: Transactions & Teller", "MENU"),
        ("SIDEBAR_LOANS", "Sidebar Menu: Loans", "MENU"),
        ("SIDEBAR_DEPOSITS", "Sidebar Menu: Savings & Deposits", "MENU"),
        ("SIDEBAR_PAYMENTS", "Sidebar Menu: Payments", "MENU"),
        ("SIDEBAR_CHEQUES", "Sidebar Menu: Cheques", "MENU"),
        ("SIDEBAR_ATM", "Sidebar Menu: ATM & Cards", "MENU"),
        ("SIDEBAR_REPORTS", "Sidebar Menu: Reports", "MENU"),
        ("SIDEBAR_EOD", "Sidebar Menu: Audit Logs & EOD", "MENU"),
        ("SIDEBAR_GL", "Sidebar Menu: General Ledger", "MENU"),
        ("SIDEBAR_ASSETS", "Sidebar Menu: Fixed Assets", "MENU"),
        ("SIDEBAR_RECONCILIATION", "Sidebar Menu: Reconciliation", "MENU"),
        ("SIDEBAR_PROVISIONING", "Sidebar Menu: Risk & Compliance", "MENU"),
        ("SIDEBAR_FEES", "Sidebar Menu: Fee Tariffs", "MENU"),
        ("SIDEBAR_USERS", "Sidebar Menu: Administration (Users)", "MENU"),
        ("SIDEBAR_PERMISSIONS", "Sidebar Menu: Permissions Matrix", "MENU"),
        ("SIDEBAR_BRANCHES", "Sidebar Menu: Branches", "MENU"),
        ("SIDEBAR_INSTITUTIONS", "Sidebar Menu: Institution Profile", "MENU"),
        ("SIDEBAR_CURRENCIES", "Sidebar Menu: Currencies", "MENU"),
        ("SIDEBAR_CONVERTER", "Sidebar Menu: FX Converter", "MENU"),
        ("SIDEBAR_LOOKUPS", "Sidebar Menu: Lookups & Codes", "MENU"),
        ("SIDEBAR_NOTIFICATIONS", "Sidebar Menu: Notification Hub", "MENU"),
        ("SIDEBAR_BACKUPS", "Sidebar Menu: Backups", "MENU"),
        ("SIDEBAR_LICENSING", "Sidebar Menu: Licensing", "MENU"),
        ("SIDEBAR_INTEGRATIONS", "Sidebar Menu: Integrations", "MENU"),
        ("SIDEBAR_MOBILE_MONITORING", "Sidebar Menu: Mobile App Monitor", "MENU"),
        # Sub-menu items: Customers
        ("SIDEBAR_SUB_CLIENT_LIST", "Sidebar Sub-Menu: Customers -> Client List", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD", "Sidebar Sub-Menu: Customers -> Client Onboarding", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD_IND", "Sidebar Sub-Menu: Customers -> Onboard Individual Person", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD_CORP", "Sidebar Sub-Menu: Customers -> Onboard Corporate Entity", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD_GOV", "Sidebar Sub-Menu: Customers -> Onboard Government / Public", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD_NGO", "Sidebar Sub-Menu: Customers -> Onboard NGO / Non-Profit", "SUBMENU"),
        ("SIDEBAR_SUB_CLIENT_ONBOARD_GRP", "Sidebar Sub-Menu: Customers -> Onboard Group / Cooperative", "SUBMENU"),
        # Sub-menu items: Transactions & Teller
        ("SIDEBAR_SUB_TELLER_DEPOSIT", "Sidebar Sub-Menu: Transactions -> Cash Deposit", "SUBMENU"),
        ("SIDEBAR_SUB_TELLER_WITHDRAWAL_CASH", "Sidebar Sub-Menu: Transactions -> Cash Withdrawal", "SUBMENU"),
        ("SIDEBAR_SUB_TELLER_WITHDRAWAL_CHEQUE", "Sidebar Sub-Menu: Transactions -> Withdraw by Cheque", "SUBMENU"),
        ("SIDEBAR_SUB_TELLER_FX", "Sidebar Sub-Menu: Transactions -> FX Counter Exchange", "SUBMENU"),
        ("SIDEBAR_SUB_TELLER_VAULT_TRANSFER", "Sidebar Sub-Menu: Transactions -> Vault & Float Transfer", "SUBMENU"),
        ("SIDEBAR_SUB_TELLER_JOURNAL", "Sidebar Sub-Menu: Transactions -> Counter Journal", "SUBMENU"),
        # Sub-menu items: Reports
        ("SIDEBAR_SUB_REPORTS_ALL", "Sidebar Sub-Menu: Reports -> All Reports", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_ACCOUNTING", "Sidebar Sub-Menu: Reports -> Financial & Accounting", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_CUSTOMER", "Sidebar Sub-Menu: Reports -> Customer & CASA", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_LENDING", "Sidebar Sub-Menu: Reports -> Lending & Credit Risk", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_OPERATIONS", "Sidebar Sub-Menu: Reports -> Teller & Operations", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_COMPLIANCE", "Sidebar Sub-Menu: Reports -> Compliance & Audit", "SUBMENU"),
        ("SIDEBAR_SUB_REPORTS_REGULATORY", "Sidebar Sub-Menu: Reports -> Regulatory & BNR", "SUBMENU"),
    ]
    for s_code, s_name, s_res in sidebar_menu_permissions:
        if s_code not in existing_codes:
            rows.append({
                "code": s_code,
                "name": s_name,
                "module": "Sidebar",
                "resource": s_res,
                "action": "VIEW",
            })
            existing_codes.add(s_code)

    inserted = 0
    updated = 0

    try:
        existing_perms = {
            p.code: p for p in db.query(Permission).all()
        }
    except Exception:
        db.rollback()
        existing_perms = {}

    for row in rows:
        code = row["code"]
        if code in existing_perms:
            p = existing_perms[code]
            changed = False
            if p.module != row["module"]:
                p.module = row["module"]
                changed = True
            if p.resource != row["resource"]:
                p.resource = row["resource"]
                changed = True
            if p.action != row["action"]:
                p.action = row["action"]
                changed = True
            if p.name != row["name"]:
                p.name = row["name"]
                changed = True
            if changed:
                updated += 1
        else:
            p = Permission(
                id=uuid.uuid4(),
                code=code,
                name=row["name"],
                module=row["module"],
                resource=row["resource"],
                action=row["action"],
            )
            db.add(p)
            existing_perms[code] = p
            inserted += 1

    if inserted > 0 or updated > 0:
        db.commit()

    return {
        "total_in_csv": len(rows),
        "inserted": inserted,
        "updated": updated,
    }


# ── CLI entry point ────────────────────────────────────────────────────────────

if __name__ == "__main__":
    from app.config.database import SessionLocal
    db = SessionLocal()
    try:
        result = seed_permissions(db)
        print(f"✅ Seeding complete: {result}")
    except Exception as e:
        db.rollback()
        print(f"❌ Seeding failed: {e}")
    finally:
        db.close()
