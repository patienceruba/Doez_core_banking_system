"""
DOEZ CBS — System Parameters Seeder
Initializes and synchronizes standard global configuration parameters in the system_parameters table.
"""
from typing import Dict, Any, List
from sqlalchemy.orm import Session
from app.system.models import SystemParameter

DEFAULT_SYSTEM_PARAMETERS: List[Dict[str, Any]] = [
    # ── GENERAL / CORE CBS PARAMETERS ──
    {
        "key": "CBS_DEFAULT_BASE_CURRENCY",
        "value": "RWF",
        "description": "Default base operating currency code for core banking accounting and GL ledgers.",
        "value_type_code": "STRING",
        "allowed_values": ["RWF", "USD", "EUR", "GBP", "KES", "UGX", "TZS"],
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "CBS_SYSTEM_VERSION",
        "value": "2.4.0-LTS",
        "description": "Core banking engine release version and build artifact identifier.",
        "value_type_code": "STRING",
        "category": "GENERAL",
        "is_editable": False,
        "is_public": True,
    },
    {
        "key": "CBS_SYSTEM_NAME",
        "value": "DOEZ CBS Enterprise",
        "description": "Official Core Banking System platform name displayed across receipts and customer statements.",
        "value_type_code": "STRING",
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "CBS_OPERATING_TIMEZONE",
        "value": "Africa/Kigali",
        "description": "Official banking operational timezone for transaction timestamps and business day schedules.",
        "value_type_code": "STRING",
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "CBS_DEFAULT_DATE_FORMAT",
        "value": "YYYY-MM-DD",
        "description": "Standard display format for financial dates across customer reports and statements.",
        "value_type_code": "STRING",
        "allowed_values": ["YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"],
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "CBS_ACCOUNTING_DECIMALS",
        "value": "2",
        "description": "Default decimal precision for financial balance formatting and ledger rounding.",
        "value_type_code": "INTEGER",
        "min_value": 0,
        "max_value": 4,
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "CBS_INSTITUTION_COUNTRY",
        "value": "RWA",
        "description": "ISO 3166-1 alpha-3 operating country code (e.g. RWA for Rwanda).",
        "value_type_code": "STRING",
        "category": "GENERAL",
        "is_editable": True,
        "is_public": True,
    },

    # ── SECURITY & AUTHENTICATION ──
    {
        "key": "AUTH_SESSION_TIMEOUT_MINUTES",
        "value": "30",
        "description": "Inactive user session idle timeout in minutes before automatic token revocation.",
        "value_type_code": "INTEGER",
        "min_value": 5,
        "max_value": 480,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "AUTH_MAX_FAILED_LOGIN_ATTEMPTS",
        "value": "5",
        "description": "Maximum consecutive failed login attempts before staff account is locked.",
        "value_type_code": "INTEGER",
        "min_value": 3,
        "max_value": 10,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "AUTH_LOCKOUT_DURATION_MINUTES",
        "value": "15",
        "description": "Duration in minutes for staff account lockout following exceeded failed login attempts.",
        "value_type_code": "INTEGER",
        "min_value": 5,
        "max_value": 1440,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "AUTH_PASSWORD_MIN_LENGTH",
        "value": "8",
        "description": "Minimum required password character length for user accounts.",
        "value_type_code": "INTEGER",
        "min_value": 8,
        "max_value": 64,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": True,
    },
    {
        "key": "AUTH_PASSWORD_EXPIRY_DAYS",
        "value": "90",
        "description": "Staff password mandatory rotation interval in days.",
        "value_type_code": "INTEGER",
        "min_value": 30,
        "max_value": 365,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "AUTH_REQUIRE_2FA_SENSITIVE",
        "value": "FALSE",
        "description": "Enforce Two-Factor Authentication for administrative and supervisor roles.",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "AUTH_BIOMETRIC_MATCH_THRESHOLD",
        "value": "78.0",
        "description": "Minimum facial vector cosine similarity percentage required for 3D face login verification.",
        "value_type_code": "DECIMAL",
        "min_value": 50.0,
        "max_value": 99.0,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "SECURITY_AUDIT_LOG_RETENTION_DAYS",
        "value": "365",
        "description": "Retention window in days for access audit logs and security event logs.",
        "value_type_code": "INTEGER",
        "min_value": 90,
        "max_value": 3650,
        "category": "SECURITY",
        "is_editable": True,
        "is_public": False,
    },

    # ── TELLER & CASH OPERATIONS ──
    {
        "key": "TELLER_DAILY_CASH_LIMIT",
        "value": "50000000.00",
        "description": "Default daily cumulative cash transaction threshold per teller till in base currency.",
        "value_type_code": "DECIMAL",
        "min_value": 1000000.00,
        "max_value": 500000000.00,
        "category": "TELLER",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "TELLER_DRAWER_MAX_BALANCE",
        "value": "20000000.00",
        "description": "Maximum physical cash allowed in teller drawer before requiring transfer to main vault.",
        "value_type_code": "DECIMAL",
        "min_value": 500000.00,
        "max_value": 100000000.00,
        "category": "TELLER",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "TELLER_ALLOW_NEGATIVE_CASH",
        "value": "FALSE",
        "description": "Permit teller till cash balance to drop below zero (strictly FALSE for regulatory compliance).",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "TELLER",
        "is_editable": False,
        "is_public": False,
    },
    {
        "key": "TELLER_SUPERVISOR_OVERRIDE_THRESHOLD",
        "value": "10000000.00",
        "description": "Cash transaction amount threshold requiring four-eyes supervisor authorization.",
        "value_type_code": "DECIMAL",
        "min_value": 100000.00,
        "max_value": 50000000.00,
        "category": "TELLER",
        "is_editable": True,
        "is_public": False,
    },

    # ── END-OF-DAY (EOD) & ACCRUALS ──
    {
        "key": "EOD_INTEREST_DAY_COUNT_CONVENTION",
        "value": "ACTUAL_365",
        "description": "Day count convention used for calculating daily interest accruals on savings and deposit products.",
        "value_type_code": "STRING",
        "allowed_values": ["ACTUAL_365", "ACTUAL_360", "30_360"],
        "category": "EOD",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "EOD_AUTO_POST_INTEREST",
        "value": "TRUE",
        "description": "Automatically post General Ledger journal entries for EOD interest accruals.",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "EOD",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "EOD_AUTO_DORMANCY_DETECTION",
        "value": "TRUE",
        "description": "Automatically flag inactive accounts as DORMANT during EOD batch processing.",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "EOD",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "DORMANCY_INACTIVE_DAYS_THRESHOLD",
        "value": "365",
        "description": "Number of consecutive customer inactivity days before an account is marked DORMANT.",
        "value_type_code": "INTEGER",
        "min_value": 90,
        "max_value": 1095,
        "category": "EOD",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "LOAN_DEFAULT_GRACE_PERIOD_DAYS",
        "value": "5",
        "description": "Default repayment grace period in days before overdue loans incur penalty accruals.",
        "value_type_code": "INTEGER",
        "min_value": 0,
        "max_value": 30,
        "category": "LOANS",
        "is_editable": True,
        "is_public": True,
    },

    # ── PAYMENTS & INTERBANK INTEGRATION ──
    {
        "key": "PAYMENT_RSWITCH_INSTANT_SETTLEMENT",
        "value": "TRUE",
        "description": "Enable instant Straight-Through Processing (STP) settlement for RSwitch eCash transfers.",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "PAYMENTS",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "TRANSACTION_DUPLICATE_CHECK_WINDOW_SECONDS",
        "value": "60",
        "description": "Time window in seconds to detect and reject accidental duplicate transaction submissions.",
        "value_type_code": "INTEGER",
        "min_value": 10,
        "max_value": 300,
        "category": "TRANSACTIONS",
        "is_editable": True,
        "is_public": False,
    },
    {
        "key": "BNR_REGULATORY_REPORTING_ENABLED",
        "value": "TRUE",
        "description": "Enable automated aggregation of central bank regulatory and prudential reporting data.",
        "value_type_code": "BOOLEAN",
        "allowed_values": ["TRUE", "FALSE"],
        "category": "COMPLIANCE",
        "is_editable": True,
        "is_public": False,
    },
]


def seed_system_parameters(db: Session) -> Dict[str, int]:
    """
    Inserts default system parameters if they don't already exist.
    Preserves any existing customized values.
    """
    inserted = 0
    updated = 0

    for param_def in DEFAULT_SYSTEM_PARAMETERS:
        existing = db.query(SystemParameter).filter(SystemParameter.key == param_def["key"]).first()
        if not existing:
            new_param = SystemParameter(**param_def)
            db.add(new_param)
            inserted += 1
        else:
            # Update metadata while preserving any user-modified value
            existing.description = param_def.get("description", existing.description)
            existing.category = param_def.get("category", existing.category)
            existing.allowed_values = param_def.get("allowed_values", existing.allowed_values)
            existing.is_public = param_def.get("is_public", existing.is_public)
            updated += 1

    db.commit()
    return {
        "inserted": inserted,
        "updated": updated,
        "total_defined": len(DEFAULT_SYSTEM_PARAMETERS),
    }
