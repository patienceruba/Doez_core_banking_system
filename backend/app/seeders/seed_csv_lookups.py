"""
DOEZ CBS — Master CSV Lookups & Data Seeder
============================================
Parses all 87 reference/lookup CSV files from `database_schemas/csv/` and
synchronizes them into the PostgreSQL/SQLite `lookup_values` and `currencies` tables.

Usage from backend directory:
    python -m app.seeders.seed_csv_lookups
"""
import csv
import os
import uuid
import sys
from pathlib import Path
from typing import Dict, Any, List, Tuple, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text


def find_csv_dir() -> Path:
    """Finds the database_schemas/csv directory from multiple possible root paths."""
    candidates = [
        Path(__file__).resolve().parent.parent.parent / "database_schemas" / "csv",
        Path(__file__).resolve().parent.parent.parent.parent / "database_schemas" / "csv",
        Path.cwd() / "database_schemas" / "csv",
        Path.cwd().parent / "database_schemas" / "csv",
        Path("/opt/doez-cbs/database_schemas/csv"),
    ]
    for p in candidates:
        if p.exists() and p.is_dir():
            return p
    return candidates[0]


def _read_csv_file(file_path: Path) -> List[List[str]]:
    """Reads a CSV or TSV file safely with encoding and delimiter detection."""
    if not file_path.exists():
        return []

    content = None
    for enc in ("utf-8", "utf-8-sig", "latin-1", "cp1252"):
        try:
            with open(file_path, "r", encoding=enc) as f:
                content = f.read()
            break
        except Exception:
            continue

    if content is None:
        return []

    lines = [line for line in content.splitlines() if line.strip()]
    if not lines:
        return []

    first_line = lines[0]
    delimiter = "\t" if "\t" in first_line else ","

    reader = csv.reader(lines, delimiter=delimiter)
    rows = []
    for r in reader:
        if r and any(cell.strip() for cell in r):
            rows.append([cell.strip() for cell in r])
    return rows


# Mapping of CSV filename -> list of tuples: (domain, code_idx, name_idx, desc_idx_or_None)
CSV_FILE_SPECS = {
    # 2-Column Datasets
    "Account_Ownership.csv": [("ACCOUNT_OWNERSHIP", 0, 1, None)],
    "Account_Status.csv": [("ACCOUNT_STATUS", 0, 1, None)],
    "Action_Taken.csv": [("ACTION_TAKEN", 0, 1, None)],
    "Age_Bucket.csv": [("AGE_BUCKET", 0, 1, None)],
    "Anticipated_Mat_Tenor_Code.csv": [("ANTICIPATED_MAT_TENOR_CODE", 0, 1, None)],
    "Assets_Liabilities_Flag.csv": [("ASSETS_LIABILITIES_FLAG", 0, 1, None)],
    "Bounce_Cheque_Reason.csv": [("BOUNCE_CHEQUE_REASON", 0, 1, None)],
    "Branch_Category.csv": [("BRANCH_CATEGORY", 0, 1, None)],
    "Branch_Category_2.csv": [("BRANCH_CATEGORY_2", 0, 1, None)],
    "Card_Product.csv": [("CARD_PRODUCT", 0, 1, None)],
    "Card_Type.csv": [("CARD_TYPE", 0, 1, None)],
    "CAR_Credit_Qty_List.csv": [("CAR_CREDIT_QTY_LIST", 0, 1, None)],
    "CAR_Level_Of_Application.csv": [("CAR_LEVEL_OF_APPLICATION", 0, 1, None)],
    "CAR_Lines.csv": [("CAR_LINES", 0, 1, None)],
    "CAR_Off_BS_Category.csv": [("CAR_OFF_BS_CATEGORY", 0, 1, None)],
    "CAR_Tier_Instrument_Type.csv": [("CAR_TIER_INSTRUMENT_TYPE", 0, 1, None)],
    "Coffee_Type.csv": [("COFFEE_TYPE", 0, 1, None)],
    "Committee_Type.csv": [("COMMITTEE_TYPE", 0, 1, None)],
    "Credit_Category.csv": [("CREDIT_CATEGORY", 0, 1, None)],
    "Credit_Nature.csv": [("CREDIT_NATURE", 0, 1, None)],
    "Cross_Border_Clearance_Type.csv": [("CROSS_BORDER_CLEARANCE_TYPE", 0, 1, None)],
    "CURRENCIES_CODE_AND_COUNTRY.CSV": [("CURRENCY", 0, 1, None)],
    "Custom_Category.csv": [("CUSTOM_CATEGORY", 0, 1, None)],
    "Day_Session.csv": [("DAY_SESSION", 0, 1, None)],
    "District_Code.csv": [("DISTRICT_CODE", 0, 1, None)],
    "DownTime_Reason_Type.csv": [("DOWNTIME_REASON_TYPE", 0, 1, None)],
    "economic_sector.csv": [("ECONOMIC_SECTOR", 0, 1, None)],
    "Education.csv": [("EDUCATION", 0, 1, None)],
    "fraud_by.csv": [("FRAUD_BY", 0, 1, None)],
    "Fraud_Report_Type.csv": [("FRAUD_REPORT_TYPE", 0, 1, None)],
    "Fraud_Txn_Status.csv": [("FRAUD_TXN_STATUS", 0, 1, None)],
    "Fraud_Type.csv": [("FRAUD_TYPE", 0, 1, None)],
    "Freeze_Status.csv": [("FREEZE_STATUS", 0, 1, None)],
    "fx_client_flag.csv": [("FX_CLIENT_FLAG", 0, 1, None)],
    "GL_Enrich_ID.csv": [("GL_ENRICH_ID", 0, 1, None)],
    "GL_Type.csv": [("GL_TYPE", 0, 1, None)],
    "Grade_Code.csv": [("GRADE_CODE", 0, 1, None)],
    "Identity_Verified.csv": [("IDENTITY_VERIFIED", 0, 1, None)],
    "id_type.csv": [("ID_TYPE", 0, 1, None)],
    "Import_Export_Ind.csv": [("IMPORT_EXPORT_INDICATOR", 0, 1, None)],
    "income_frequence.csv": [("INCOME_FREQUENCY", 0, 1, None)],
    "Insider_Type.csv": [("INSIDER_TYPE", 0, 1, None)],
    "legal_status.csv": [("LEGAL_STATUS", 0, 1, None)],
    "Loan_Reschedule_Type.csv": [("LOAN_RESCHEDULE_TYPE", 0, 1, None)],
    "marital_status.csv": [("MARITAL_STATUS", 0, 1, None)],
    "Material_Impact.csv": [("MATERIAL_IMPACT", 0, 1, None)],
    "Merchant_Type.csv": [("MERCHANT_TYPE", 0, 1, None)],
    "MGT_Member_Type.csv": [("MGT_MEMBER_TYPE", 0, 1, None)],
    "occupation.csv": [("OCCUPATION", 0, 1, None)],
    "Performance_Class.csv": [("PERFORMANCE_CLASS", 0, 1, None)],
    "Production_Company_List.csv": [("PRODUCTION_COMPANY_LIST", 0, 1, None)],
    "Province_List.csv": [("PROVINCE_LIST", 0, 1, None)],
    "Regime.csv": [("REGIME", 0, 1, None)],
    "relationship.csv": [("RELATIONSHIP_TYPE", 0, 1, None)],
    "Remittance_Type.csv": [("REMITTANCE_TYPE", 0, 1, None)],
    "Repayment_Frequency.csv": [("REPAYMENT_FREQUENCY", 0, 1, None)],
    "Report_Flag.csv": [("REPORT_FLAG", 0, 1, None)],
    "Residents_Flag.csv": [("RESIDENTS_FLAG", 0, 1, None)],
    "Revenue_Collection_Sub_Type.csv": [("REVENUE_COLLECTION_SUB_TYPE", 0, 1, None)],
    "Revenue_Collection_Type.csv": [("REVENUE_COLLECTION_TYPE", 0, 1, None)],
    "Revenue_Transaction_Type.csv": [("REVENUE_TRANSACTION_TYPE", 0, 1, None)],
    "Role_Code.csv": [("ROLE_CODE", 0, 1, None)],
    "salutations.csv": [("SALUTATION", 0, 1, None)],
    "Senior_MGT_Company_Type.csv": [("SENIOR_MGT_COMPANY_TYPE", 0, 1, None)],
    "Source_ID.csv": [("SOURCE_ID", 0, 1, None)],
    "Staff_Status.csv": [("STAFF_STATUS", 0, 1, None)],
    "Sub_Branch_Flag.csv": [("SUB_BRANCH_FLAG", 0, 1, None)],
    "Switch_Session_Category.csv": [("SWITCH_SESSION_CATEGORY", 0, 1, None)],
    "Terminal_Location.csv": [("TERMINAL_LOCATION", 0, 1, None)],
    "Terminal_Status.csv": [("TERMINAL_STATUS", 0, 1, None)],
    "transaction_channel.csv": [("TRANSACTION_CHANNEL", 0, 1, None)],
    "transaction_type.csv": [("TRANSACTION_TYPE", 0, 1, None)],
    "Trust_Account_Flag.csv": [("TRUST_ACCOUNT_FLAG", 0, 1, None)],

    # Multi-Column Datasets
    "account_type.csv": [("ACCOUNT_TYPE", 0, 1, 2)],
    "CAR_Nature_Of_Items.csv": [("CAR_NATURE_OF_ITEMS", 0, 1, 2)],
    "Collateral_Type.csv": [
        ("COLLATERAL_TYPE", 0, 1, 2),
        ("LOAN_COLLATERAL_TYPE", 0, 1, 2),
    ],
    "Contract_Status.csv": [("CONTRACT_STATUS", 0, 1, 2)],
    "Economic_Sub_Sector_Code_ISIC.csv": [
        ("ECONOMIC_SUB_SECTOR", 2, 3, 1),
        ("ECONOMIC_SECTOR_L5", 0, 1, None),
    ],
    "fraud_schema.csv": [("FRAUD_SCHEME", 0, 1, 2)],
    "FRL_Lines.csv": [
        ("FRL_LINES", 0, 1, 3),
        ("FRL_TYPE", 2, 3, None),
    ],
    "FX_Transaction_Type.csv": [("FX_TRANSACTION_TYPE", 0, 1, 2)],
    "Institutional_Sector_Code.csv": [("INSTITUTIONAL_SECTOR_CODE", 0, 1, 2)],
    "Product.csv": [("PRODUCT", 0, 1, None)],
    "Terminal_Functionality.csv": [("TERMINAL_FUNCTIONALITY", 0, 1, 2)],
    "Transaction_Code.csv": [("TRANSACTION_CODE", 2, 3, 4)],
}

# Standard System Lookups (Core Enums & Business Rules)
CORE_SYSTEM_LOOKUPS = [
    # Institution / Branch Status
    ("INSTITUTION_STATUS", "ACTIVE", "Active & Licensed", "Active", 0),
    ("INSTITUTION_STATUS", "INACTIVE", "Inactive", "Inactive", 1),
    ("INSTITUTION_STATUS", "SUSPENDED", "Suspended / Under Review", "Suspended", 2),
    ("BRANCH_STATUS", "ACTIVE", "Active - Operational", "Operational", 0),
    ("BRANCH_STATUS", "INACTIVE", "Inactive - Suspended / Closed", "Inactive", 1),
    ("BRANCH_STATUS", "UNDER_MAINTENANCE", "Under Maintenance", "Maintenance", 2),
    ("BRANCH_STATUS", "CLOSED", "Permanently Closed", "Closed", 3),

    # Employee / User / KYC Statuses
    ("EMPLOYEE_STATUS", "ACTIVE", "Active", "Active", 0),
    ("EMPLOYEE_STATUS", "INACTIVE", "Inactive", "Inactive", 1),
    ("EMPLOYEE_STATUS", "TERMINATED", "Terminated", "Terminated", 2),
    ("EMPLOYEE_STATUS", "ON_LEAVE", "On Leave", "On Leave", 3),
    ("CLIENT_STATUS", "0", "0 - Active", "Active", 0),
    ("CLIENT_STATUS", "1", "1 - Inactive", "Inactive", 1),
    ("CLIENT_STATUS", "2", "2 - Closed", "Closed", 2),
    ("CLIENT_STATUS", "3", "3 - Dormant", "Dormant", 3),
    ("CLIENT_STATUS", "9", "9 - Blacklisted", "Blacklisted / Restricted", 4),
    ("CLIENT_STATUS", "PENDING_APPROVAL", "Pending Approval", "Pending Approval", 5),
    ("CLIENT_STATUS", "REJECTED", "Rejected", "Rejected", 6),
    ("KYC_STATUS", "PENDING", "Pending Verification", "Pending", 0),
    ("KYC_STATUS", "VERIFIED", "Verified", "Verified", 1),
    ("KYC_STATUS", "REJECTED", "Rejected", "Rejected", 2),
    ("KYC_STATUS", "EXPIRED", "Expired", "Expired", 3),

    # Gender & Client Types
    ("GENDER", "M", "Male", "Male", 0),
    ("GENDER", "F", "Female", "Female", 1),
    ("GENDER", "O", "Other", "Other", 2),
    ("GENDER", "NA", "Not Applicable (Corporate)", "Corporate", 3),
    ("CLIENT_TYPE", "IND", "Individual", "Individual Client", 0),
    ("CLIENT_TYPE", "CORP", "Corporate", "Corporate Client", 1),
    ("CLIENT_TYPE", "GOV", "Government / Parastatal", "Government", 2),
    ("CLIENT_TYPE", "NGO", "Non-Government Organisation", "NGO", 3),
    ("CLIENT_TYPE", "GRP", "Group / Joint Account Holders", "Group", 4),

    # Address & Contact Types
    ("ADDRESS_TYPE", "HOME", "Home / Residential Address", "Home", 0),
    ("ADDRESS_TYPE", "WORK", "Work / Business Office", "Work", 1),
    ("ADDRESS_TYPE", "POSTAL", "Postal Box Address", "Postal", 2),
    ("ADDRESS_TYPE", "PERMANENT", "Permanent Legal Residence", "Permanent", 3),
    ("CONTACT_TYPE", "MOBILE", "Mobile Phone", "Mobile", 0),
    ("CONTACT_TYPE", "PHONE", "Landline Phone", "Landline", 1),
    ("CONTACT_TYPE", "EMAIL", "Email Address", "Email", 2),
    ("CONTACT_TYPE", "WHATSAPP", "WhatsApp Messenger", "WhatsApp", 3),

    # Accounts & Limits
    ("ACCOUNT_HOLDER_ROLE", "PRIMARY", "Primary Account Holder", "Primary", 0),
    ("ACCOUNT_HOLDER_ROLE", "JOINT", "Joint Account Holder", "Joint", 1),
    ("ACCOUNT_HOLDER_ROLE", "AUTHORIZED", "Authorized Signatory", "Signatory", 2),
    ("ACCOUNT_HOLDER_ROLE", "BENEFICIARY", "Beneficiary", "Beneficiary", 3),
    ("ACCOUNT_HOLDER_ROLE", "GUARDIAN", "Legal Guardian / Custodian", "Guardian", 4),
    ("ACCOUNT_LIMIT_TYPE", "WITHDRAWAL", "Cash Withdrawal Limit", "Withdrawal Cap", 0),
    ("ACCOUNT_LIMIT_TYPE", "TRANSFER", "Fund Transfer Limit", "Transfer Cap", 1),
    ("ACCOUNT_LIMIT_TYPE", "POS", "POS Transaction Limit", "POS Cap", 2),
    ("ACCOUNT_LIMIT_TYPE", "ATM", "ATM Cash Limit", "ATM Cap", 3),
    ("ACCOUNT_LIMIT_TYPE", "ONLINE", "Online Banking Limit", "Online Cap", 4),
    ("ACCOUNT_LIMIT_TYPE", "MOBILE", "Mobile Banking Limit", "Mobile Cap", 5),
    ("ACCOUNT_LIMIT_TYPE", "PER_TRANSACTION", "Single Transaction Cap", "Per-Txn Cap", 6),
    ("ACCOUNT_LIMIT_PERIOD", "PER_TXN", "Per Transaction", "Per Txn", 0),
    ("ACCOUNT_LIMIT_PERIOD", "DAILY", "Daily (24h)", "Daily", 1),
    ("ACCOUNT_LIMIT_PERIOD", "WEEKLY", "Weekly (7 Days)", "Weekly", 2),
    ("ACCOUNT_LIMIT_PERIOD", "MONTHLY", "Monthly (30 Days)", "Monthly", 3),
    ("ACCOUNT_LIMIT_PERIOD", "ANNUAL", "Annual / Yearly", "Annual", 4),
]


def seed_all_csv_lookups(db: Session) -> Dict[str, Any]:
    """
    Reads and seeds all CSV files from database_schemas/csv/ into lookup_values and currencies.
    """
    csv_dir = find_csv_dir()
    if not csv_dir.exists():
        return {"error": f"CSV directory not found: {csv_dir}", "inserted": 0, "updated": 0}

    from app.institution.models import LookupValue
    from app.currencies.models import Currency

    # Ensure table exists
    try:
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS lookup_values (
                id UUID PRIMARY KEY,
                domain VARCHAR(50) NOT NULL,
                code VARCHAR(50) NOT NULL,
                name VARCHAR(255) NOT NULL,
                description TEXT,
                sort_order INTEGER DEFAULT 0 NOT NULL,
                is_active BOOLEAN DEFAULT TRUE NOT NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE,
                updated_at TIMESTAMP WITHOUT TIME ZONE,
                CONSTRAINT uq_lookup_domain_code UNIQUE (domain, code)
            );
        """))
        db.commit()
    except Exception:
        db.rollback()

    total_inserted = 0
    total_updated = 0
    files_processed = 0
    domain_counts: Dict[str, int] = {}

    # 1. Process all mapped CSV files
    for filename, specs in CSV_FILE_SPECS.items():
        file_path = csv_dir / filename
        if not file_path.exists():
            continue

        rows = _read_csv_file(file_path)
        if len(rows) <= 1:
            continue

        data_rows = rows[1:]  # Skip header
        files_processed += 1

        for domain, code_idx, name_idx, desc_idx in specs:
            domain_clean = domain.upper().strip()
            count_for_domain = 0

            for r in data_rows:
                if len(r) <= max(code_idx, name_idx):
                    continue
                code_val = r[code_idx].strip()
                name_val = r[name_idx].strip()
                if not code_val:
                    continue

                desc_val = None
                if desc_idx is not None and len(r) > desc_idx:
                    desc_val = r[desc_idx].strip() or None

                existing = db.query(LookupValue).filter(
                    LookupValue.domain == domain_clean,
                    LookupValue.code == code_val
                ).first()

                if existing:
                    changed = False
                    if existing.name != name_val:
                        existing.name = name_val
                        changed = True
                    if desc_val and existing.description != desc_val:
                        existing.description = desc_val
                        changed = True
                    if changed:
                        total_updated += 1
                else:
                    new_item = LookupValue(
                        id=uuid.uuid4(),
                        domain=domain_clean,
                        code=code_val,
                        name=name_val,
                        description=desc_val,
                        sort_order=count_for_domain,
                        is_active=True
                    )
                    db.add(new_item)
                    total_inserted += 1

                count_for_domain += 1

            db.commit()
            domain_counts[domain_clean] = domain_counts.get(domain_clean, 0) + count_for_domain

    # 2. Process Sector_List.csv for Administrative Hierarchies (if present)
    sector_file = csv_dir / "Sector_List.csv"
    if sector_file.exists():
        sector_rows = _read_csv_file(sector_file)
        if len(sector_rows) > 1:
            # We seed top administrative provinces and districts to avoid huge DB bloat (top 500)
            seen_provinces = set()
            seen_districts = set()
            for r in sector_rows[1:]:
                if len(r) >= 10:
                    # p_code, p_name (col 8, 9)
                    p_code, p_name = r[8].strip(), r[9].strip()
                    if p_code and p_code not in seen_provinces:
                        seen_provinces.add(p_code)
                        if not db.query(LookupValue).filter(LookupValue.domain == "PROVINCE_LIST", LookupValue.code == p_code).first():
                            db.add(LookupValue(id=uuid.uuid4(), domain="PROVINCE_LIST", code=p_code, name=p_name, sort_order=0, is_active=True))
                            total_inserted += 1

                    # d_code, d_name (col 6, 7)
                    d_code, d_name = r[6].strip(), r[7].strip()
                    if d_code and d_code not in seen_districts:
                        seen_districts.add(d_code)
                        if not db.query(LookupValue).filter(LookupValue.domain == "DISTRICT_LIST", LookupValue.code == d_code).first():
                            db.add(LookupValue(id=uuid.uuid4(), domain="DISTRICT_LIST", code=d_code, name=d_name, sort_order=0, is_active=True))
                            total_inserted += 1
            db.commit()

    # 3. Seed Core System Lookups
    for domain, code, name, desc, sort_o in CORE_SYSTEM_LOOKUPS:
        existing = db.query(LookupValue).filter(
            LookupValue.domain == domain,
            LookupValue.code == code
        ).first()
        if not existing:
            db.add(LookupValue(
                id=uuid.uuid4(),
                domain=domain,
                code=code,
                name=name,
                description=desc,
                sort_order=sort_o,
                is_active=True
            ))
            total_inserted += 1
    db.commit()

    # 4. Seed Standard Currencies from CURRENCIES_CODE_AND_COUNTRY.CSV into currencies table
    currencies_file = csv_dir / "CURRENCIES_CODE_AND_COUNTRY.CSV"
    currencies_seeded = 0
    if currencies_file.exists():
        curr_rows = _read_csv_file(currencies_file)
        if len(curr_rows) > 1:
            for r in curr_rows[1:]:
                if len(r) >= 2:
                    code_val = r[0].strip().upper()
                    name_val = r[1].strip()
                    if len(code_val) >= 2 and len(code_val) <= 5:
                        existing_curr = db.query(Currency).filter(Currency.code == code_val).first()
                        if not existing_curr:
                            new_curr = Currency(
                                id=uuid.uuid4(),
                                code=code_val,
                                name=name_val,
                                symbol=code_val,
                                decimal_places=0 if code_val in ("RWF", "UGX", "JPY", "BIF") else 2,
                                is_active=True
                            )
                            db.add(new_curr)
                            currencies_seeded += 1
            db.commit()

    # Ensure baseline RWF, USD, EUR exist
    for baseline_code, baseline_name, symbol, decs in [
        ("RWF", "Rwandan Franc", "FRW", 0),
        ("USD", "US Dollar", "$", 2),
        ("EUR", "Euro", "€", 2),
        ("GBP", "British Pound", "£", 2),
        ("KES", "Kenyan Shilling", "KSh", 2),
        ("UGX", "Ugandan Shilling", "USh", 0),
        ("TZS", "Tanzanian Shilling", "TSh", 2),
    ]:
        if not db.query(Currency).filter(Currency.code == baseline_code).first():
            db.add(Currency(
                id=uuid.uuid4(),
                code=baseline_code,
                name=baseline_name,
                symbol=symbol,
                decimal_places=decs,
                is_active=True
            ))
            currencies_seeded += 1
    db.commit()

    return {
        "status": "success",
        "csv_dir": str(csv_dir),
        "files_processed": files_processed,
        "lookups_inserted": total_inserted,
        "lookups_updated": total_updated,
        "currencies_seeded": currencies_seeded,
        "domains_count": len(domain_counts),
        "domain_counts": domain_counts,
    }


if __name__ == "__main__":
    from app.config.database import engine
    with Session(engine) as session:
        res = seed_all_csv_lookups(session)
        print(f"[Master CSV Seeder] Completed successfully:")
        print(f"  • Files processed: {res['files_processed']}")
        print(f"  • Lookups inserted: {res['lookups_inserted']}")
        print(f"  • Lookups updated: {res['lookups_updated']}")
        print(f"  • Currencies seeded: {res['currencies_seeded']}")
        print(f"  • Total domains populated: {res['domains_count']}")
