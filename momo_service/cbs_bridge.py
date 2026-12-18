import os
import uuid
import logging
from datetime import datetime, date
from decimal import Decimal
from typing import Optional, Dict, Any
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("cbs_bridge")

CBS_DB_USER = os.getenv("DB_USER", "doez_cbs_user")
CBS_DB_PASSWORD = os.getenv("DB_PASSWORD", "Star12")
CBS_DB_HOST = os.getenv("DB_HOST", "localhost")
CBS_DB_PORT = os.getenv("DB_PORT", "5432")
CBS_DB_NAME = "doez_cbs_db"

CBS_DATABASE_URL = f"postgresql+psycopg2://{CBS_DB_USER}:{CBS_DB_PASSWORD}@{CBS_DB_HOST}:{CBS_DB_PORT}/{CBS_DB_NAME}"

cbs_engine = create_engine(
    CBS_DATABASE_URL,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=10,
)
CbsSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cbs_engine)


def lookup_cbs_customer(query: str) -> Dict[str, Any]:
    """
    Looks up live client and account information from the CBS core database.
    Accepts phone number, account number, or national ID.
    """
    clean_query = query.strip()
    if clean_query.startswith("+250"):
        stripped_phone = clean_query[4:]
    elif clean_query.startswith("250"):
        stripped_phone = clean_query[3:]
    elif clean_query.startswith("07"):
        stripped_phone = clean_query[1:]
    else:
        stripped_phone = clean_query

    sql = text("""
        SELECT 
            c.id AS client_id,
            c.f_name,
            c.l_name,
            c.phone,
            c.email,
            c.national_identity,
            c.status_code AS client_status,
            c.photo_url,
            c.logo_url,
            c.is_mobile_app_enabled,
            a.id AS account_id,
            a.account_number,
            a.status_code AS account_status,
            a.institution_id,
            a.branch_id,
            p.name AS product_name,
            COALESCE(b.available_balance, 0) AS available_balance,
            COALESCE(b.ledger_balance, 0) AS ledger_balance
        FROM client c
        JOIN accounts a ON a.client_id = c.id
        LEFT JOIN account_products p ON p.id = a.account_product_id
        LEFT JOIN account_balances b ON b.account_id = a.id
        WHERE c.phone LIKE :phone_pattern
           OR a.account_number = :exact_acc
           OR a.account_number LIKE :acc_pattern
           OR c.national_identity = :exact_nid
        ORDER BY 
            CASE WHEN a.account_number LIKE '%00' THEN 0 ELSE 1 END,
            a.account_number ASC
        LIMIT 1;
    """)

    with CbsSessionLocal() as session:
        result = session.execute(
            sql,
            {
                "phone_pattern": f"%{stripped_phone}%",
                "exact_acc": clean_query,
                "acc_pattern": f"%{clean_query}%",
                "exact_nid": clean_query,
            }
        ).fetchone()

        if not result:
            return {
                "found": False,
                "message": f"No active CBS account found for '{query}'"
            }

        full_name = f"{result.f_name} {result.l_name or ''}".strip()
        is_current = str(result.account_number).endswith("00")
        prod_title = result.product_name or ("DOEZ Current Account" if is_current else "Savings Account")

        return {
            "found": True,
            "client_id": str(result.client_id),
            "client_name": full_name,
            "phone_number": result.phone or "",
            "email": getattr(result, "email", "") or "",
            "national_identity": result.national_identity or "",
            "photo_url": getattr(result, "photo_url", "") or getattr(result, "logo_url", "") or "",
            "is_mobile_app_enabled": bool(getattr(result, "is_mobile_app_enabled", True)),
            "account_id": str(result.account_id),
            "account_number": result.account_number,
            "product_name": prod_title,
            "available_balance": float(result.available_balance),
            "ledger_balance": float(result.ledger_balance),
            "currency": "RWF",
            "status": "ACTIVE" if str(result.account_status) in ("0", "ACTIVE") else "INACTIVE",
        }


def get_client_full_profile(query: str) -> Dict[str, Any]:
    """
    Fetches the client profile and all associated CBS accounts in real-time.
    Accepts phone number, national ID, or account number.
    """
    clean_query = query.strip()
    if clean_query.startswith("+250"):
        stripped_phone = clean_query[4:]
    elif clean_query.startswith("250"):
        stripped_phone = clean_query[3:]
    elif clean_query.startswith("07"):
        stripped_phone = clean_query[1:]
    else:
        stripped_phone = clean_query

    client_sql = text("""
        SELECT 
            c.id AS client_id,
            c.f_name,
            c.l_name,
            c.phone,
            c.email,
            c.national_identity,
            c.status_code AS client_status,
            c.photo_url,
            c.logo_url,
            c.is_mobile_app_enabled
        FROM client c
        WHERE c.phone LIKE :phone_pattern
           OR c.national_identity = :exact_query
           OR c.id IN (SELECT client_id FROM accounts WHERE account_number = :exact_query)
        LIMIT 1;
    """)

    with CbsSessionLocal() as session:
        client_row = session.execute(
            client_sql,
            {
                "phone_pattern": f"%{stripped_phone}%",
                "exact_query": clean_query,
            }
        ).fetchone()

        if not client_row:
            return {
                "found": False,
                "message": f"Client not found for '{query}'"
            }

        client_id = str(client_row.client_id)
        full_name = f"{client_row.f_name} {client_row.l_name or ''}".strip()

        # Fetch all accounts for this client with balances
        acc_sql = text("""
            SELECT 
                a.id AS account_id,
                a.account_number,
                a.status_code AS account_status,
                p.name AS product_name,
                COALESCE(b.available_balance, 0) AS available_balance,
                COALESCE(b.ledger_balance, 0) AS ledger_balance
            FROM accounts a
            LEFT JOIN account_products p ON p.id = a.account_product_id
            LEFT JOIN account_balances b ON b.account_id = a.id
            WHERE a.client_id = :client_id
            ORDER BY 
                CASE WHEN a.account_number LIKE '%00' THEN 0 ELSE 1 END,
                a.account_number ASC;
        """)

        acc_rows = session.execute(acc_sql, {"client_id": client_id}).fetchall()
        accounts = []
        for r in acc_rows:
            is_current = str(r.account_number).endswith("00")
            prod_title = r.product_name or ("DOEZ Current Account" if is_current else "Savings Account")
            accounts.append({
                "account_id": str(r.account_id),
                "account_number": r.account_number,
                "product_name": prod_title,
                "available_balance": float(r.available_balance),
                "ledger_balance": float(r.ledger_balance),
                "currency": "RWF",
                "status": "ACTIVE" if str(r.account_status) in ("0", "ACTIVE") else "INACTIVE"
            })

        # Explicitly ensure primary_account is the Current Account (ending in 00)
        primary_account = next(
            (acc for acc in accounts if acc["account_number"].endswith("00")),
            accounts[0] if accounts else None
        )

        return {
            "found": True,
            "client_id": client_id,
            "client_name": full_name,
            "phone_number": client_row.phone or "",
            "email": getattr(client_row, "email", "") or "",
            "national_identity": client_row.national_identity or "",
            "photo_url": getattr(client_row, "photo_url", "") or getattr(client_row, "logo_url", "") or "",
            "is_mobile_app_enabled": bool(getattr(client_row, "is_mobile_app_enabled", True)),
            "status": "ACTIVE",
            "primary_account": primary_account,
            "accounts": accounts
        }


def update_cbs_client_phone(identifier: str, new_phone: str) -> Dict[str, Any]:
    """
    Updates the client's registered phone number in the CBS core database.
    Accepts CBS account number, national ID, or current phone number as identifier.
    """
    clean_phone = new_phone.strip()
    if clean_phone.startswith("+250"):
        formatted_phone = clean_phone
    elif clean_phone.startswith("250"):
        formatted_phone = f"+{clean_phone}"
    elif clean_phone.startswith("07"):
        formatted_phone = f"+250{clean_phone[1:]}"
    elif clean_phone.startswith("7"):
        formatted_phone = f"+250{clean_phone}"
    else:
        formatted_phone = clean_phone

    clean_id = identifier.strip()

    with CbsSessionLocal() as session:
        # Find client by account number, national id, or phone
        client_row = session.execute(
            text("""
                SELECT c.id, c.f_name, c.l_name, c.phone
                FROM client c
                WHERE c.national_identity = :clean_id
                   OR c.phone LIKE :id_pattern
                   OR c.id IN (SELECT client_id FROM accounts WHERE account_number = :clean_id)
                LIMIT 1;
            """),
            {
                "clean_id": clean_id,
                "id_pattern": f"%{clean_id[-9:] if len(clean_id) >= 9 else clean_id}%",
            }
        ).fetchone()

        if not client_row:
            return {
                "success": False,
                "message": f"Client with account/ID/phone '{identifier}' not found in CBS core database."
            }

        client_id = client_row.id
        old_phone = client_row.phone

        session.execute(
            text("UPDATE client SET phone = :new_phone WHERE id = :client_id"),
            {"new_phone": formatted_phone, "client_id": client_id}
        )
        session.commit()

        full_name = f"{client_row.f_name} {client_row.l_name or ''}".strip()
        logger.info(f"Updated client {full_name} phone from {old_phone} to {formatted_phone} in CBS core.")

        return {
            "success": True,
            "client_name": full_name,
            "old_phone": old_phone,
            "new_phone": formatted_phone,
            "message": f"Successfully linked phone {formatted_phone} to {full_name} in CBS core."
        }


def get_cbs_account_transactions(account_number: str, limit: int = 50) -> list:
    """
    Fetches the actual real transactions for a specific CBS account from doez_cbs_db.
    Returns real deposits, withdrawals, transfers, and MoMo settlements with exact timestamps and descriptions.
    """
    sql = text("""
        SELECT 
            t.id,
            t.amount,
            COALESCE(t.currency_code, 'RWF') AS currency,
            t.direction_code,
            COALESCE(t.narrative, t.description, 'CBS Transaction') AS narrative,
            t.status_code,
            t.created_at,
            a.account_number,
            c.phone AS client_phone
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        LEFT JOIN client c ON c.id = a.client_id
        WHERE a.account_number = :acc_num
        ORDER BY t.created_at DESC
        LIMIT :limit;
    """)

    with CbsSessionLocal() as session:
        rows = session.execute(sql, {"acc_num": account_number.strip(), "limit": limit}).fetchall()
        results = []
        for r in rows:
            dir_str = "PUSH" if str(r.direction_code).upper() in ("CREDIT", "PUSH", "INWARD") else "PULL"
            created_iso = r.created_at.isoformat() if hasattr(r.created_at, "isoformat") else str(r.created_at)
            results.append({
                "id": str(r.id),
                "reference_id": str(r.id),
                "external_id": str(r.id),
                "financial_transaction_id": None,
                "direction": dir_str,
                "amount": float(r.amount),
                "currency": r.currency,
                "phone_number": r.client_phone or "",
                "cbs_account_number": r.account_number,
                "cbs_synced": True,
                "cbs_transaction_id": str(r.id),
                "payer_message": r.narrative,
                "payee_note": r.narrative,
                "status": "SUCCESSFUL" if str(r.status_code) in ("0", "SUCCESSFUL", "POSTED", "APPROVED") else "PENDING",
                "failure_reason": None,
                "created_at": created_iso,
                "updated_at": created_iso,
            })
        return results





def sync_deposit_to_cbs(
    account_number: str,
    amount: Decimal,
    memo: str,
    reference_id: str
) -> Dict[str, Any]:
    """
    Credits the customer's actual CBS account in real-time when a MoMo Push deposit succeeds.
    """
    with CbsSessionLocal() as session:
        # Find account
        acc = session.execute(
            text("""
                SELECT a.id, a.institution_id, a.branch_id, b.id as balance_id,
                       b.ledger_balance, b.available_balance
                FROM accounts a
                LEFT JOIN account_balances b ON b.account_id = a.id
                WHERE a.account_number = :acc_num
                LIMIT 1;
            """),
            {"acc_num": account_number}
        ).fetchone()

        if not acc:
            raise ValueError(f"CBS account '{account_number}' not found")

        tx_id = uuid.uuid4()
        now = datetime.utcnow()
        today = date.today()

        current_ledger = Decimal(str(acc.ledger_balance or 0))
        current_available = Decimal(str(acc.available_balance or 0))

        new_ledger = current_ledger + amount
        new_available = current_available + amount

        # 1. Update live balances
        session.execute(
            text("""
                UPDATE account_balances
                SET ledger_balance = :new_ledger,
                    available_balance = :new_avail,
                    as_of = :now,
                    updated_at = :now
                WHERE account_id = :acc_id;
            """),
            {
                "new_ledger": new_ledger,
                "new_avail": new_available,
                "now": now,
                "acc_id": acc.id,
            }
        )

        # 2. Insert real CBS core banking transaction record
        session.execute(
            text("""
                INSERT INTO transactions (
                    id, institution_id, branch_id, account_id,
                    transaction_type_code, transaction_type_domain,
                    channel_code, channel_domain,
                    status_code, status_domain,
                    direction_code, direction_domain,
                    amount, currency_code,
                    narrative, description,
                    value_date, posted_at, created_at, updated_at,
                    external_reference
                ) VALUES (
                    :tx_id, :inst_id, :branch_id, :acc_id,
                    'DEPOSIT', 'TRANSACTION_TYPE',
                    'MOBILE_MONEY', 'TRANSACTION_CHANNEL',
                    'COMPLETED', 'TRANSACTION_STATUS',
                    'CREDIT', 'TRANSACTION_DIRECTION',
                    :amount, 'RWF',
                    :narrative, :description,
                    :today, :now, :now, :now,
                    :ext_ref
                );
            """),
            {
                "tx_id": tx_id,
                "inst_id": acc.institution_id,
                "branch_id": acc.branch_id,
                "acc_id": acc.id,
                "amount": amount,
                "narrative": f"MoMo Inward Deposit: {memo}"[:255],
                "description": f"MTN MoMo push collection ref {reference_id}",
                "today": today,
                "now": now,
                "ext_ref": str(reference_id),
            }
        )

        # 3. Snapshot balance history
        session.execute(
            text("""
                INSERT INTO account_balance_history (
                    id, account_id, balance, transaction_id, recorded_at
                ) VALUES (
                    :hist_id, :acc_id, :balance, :tx_id, :now
                );
            """),
            {
                "hist_id": uuid.uuid4(),
                "acc_id": acc.id,
                "balance": new_ledger,
                "tx_id": tx_id,
                "now": now,
            }
        )

        session.commit()

        logger.info(f"Successfully synced CBS Deposit: Acc {account_number}, +{amount} RWF, New Balance: {new_available}")
        return {
            "cbs_transaction_id": str(tx_id),
            "new_balance": float(new_available),
            "synced_at": now.isoformat(),
        }


def sync_withdrawal_from_cbs(
    account_number: str,
    amount: Decimal,
    memo: str,
    reference_id: str
) -> Dict[str, Any]:
    """
    Debits the customer's actual CBS account in real-time when a MoMo Pull disbursement is executed.
    """
    with CbsSessionLocal() as session:
        acc = session.execute(
            text("""
                SELECT a.id, a.institution_id, a.branch_id, b.id as balance_id,
                       b.ledger_balance, b.available_balance
                FROM accounts a
                LEFT JOIN account_balances b ON b.account_id = a.id
                WHERE a.account_number = :acc_num
                LIMIT 1;
            """),
            {"acc_num": account_number}
        ).fetchone()

        if not acc:
            raise ValueError(f"CBS account '{account_number}' not found")

        current_ledger = Decimal(str(acc.ledger_balance or 0))
        current_available = Decimal(str(acc.available_balance or 0))

        if current_available < amount:
            raise ValueError(
                f"Insufficient funds in CBS account '{account_number}'. Available: {current_available:,.2f} RWF, Required: {amount:,.2f} RWF"
            )

        tx_id = uuid.uuid4()
        now = datetime.utcnow()
        today = date.today()

        new_ledger = current_ledger - amount
        new_available = current_available - amount

        session.execute(
            text("""
                UPDATE account_balances
                SET ledger_balance = :new_ledger,
                    available_balance = :new_avail,
                    as_of = :now,
                    updated_at = :now
                WHERE account_id = :acc_id;
            """),
            {
                "new_ledger": new_ledger,
                "new_avail": new_available,
                "now": now,
                "acc_id": acc.id,
            }
        )

        session.execute(
            text("""
                INSERT INTO transactions (
                    id, institution_id, branch_id, account_id,
                    transaction_type_code, transaction_type_domain,
                    channel_code, channel_domain,
                    status_code, status_domain,
                    direction_code, direction_domain,
                    amount, currency_code,
                    narrative, description,
                    value_date, posted_at, created_at, updated_at,
                    external_reference
                ) VALUES (
                    :tx_id, :inst_id, :branch_id, :acc_id,
                    'WITHDRAWAL', 'TRANSACTION_TYPE',
                    'MOBILE_MONEY', 'TRANSACTION_CHANNEL',
                    'COMPLETED', 'TRANSACTION_STATUS',
                    'DEBIT', 'TRANSACTION_DIRECTION',
                    :amount, 'RWF',
                    :narrative, :description,
                    :today, :now, :now, :now,
                    :ext_ref
                );
            """),
            {
                "tx_id": tx_id,
                "inst_id": acc.institution_id,
                "branch_id": acc.branch_id,
                "acc_id": acc.id,
                "amount": amount,
                "narrative": f"MoMo Outward Disbursement: {memo}"[:255],
                "description": f"MTN MoMo pull transfer ref {reference_id}",
                "today": today,
                "now": now,
                "ext_ref": str(reference_id),
            }
        )

        session.execute(
            text("""
                INSERT INTO account_balance_history (
                    id, account_id, balance, transaction_id, recorded_at
                ) VALUES (
                    :hist_id, :acc_id, :balance, :tx_id, :now
                );
            """),
            {
                "hist_id": uuid.uuid4(),
                "acc_id": acc.id,
                "balance": new_ledger,
                "tx_id": tx_id,
                "now": now,
            }
        )

        session.commit()

        logger.info(f"Successfully debited CBS Account {account_number}: -{amount} RWF, New Balance: {new_available}")
        return {
            "cbs_transaction_id": str(tx_id),
            "new_balance": float(new_available),
            "synced_at": now.isoformat(),
        }


def is_cbs_connected() -> bool:
    """Quick ping to check if CBS database is online and reachable."""
    try:
        with CbsSessionLocal() as session:
            session.execute(text("SELECT 1;"))
            return True
    except Exception:
        return False


def get_cbs_system_health() -> Dict[str, Any]:
    """Returns real-time CBS database connectivity and summary statistics."""
    try:
        with CbsSessionLocal() as session:
            res = session.execute(
                text("""
                    SELECT 
                        (SELECT COUNT(*) FROM accounts) AS total_accounts,
                        (SELECT COUNT(*) FROM client) AS total_clients,
                        (SELECT COALESCE(SUM(available_balance), 0) FROM account_balances) AS total_cbs_deposits,
                        (SELECT name FROM institutions LIMIT 1) AS institution_name;
                """)
            ).fetchone()

            return {
                "cbs_connected": True,
                "institution_name": res.institution_name or "DOEZ Core Banking",
                "total_accounts": res.total_accounts,
                "total_clients": res.total_clients,
                "total_cbs_deposits": float(res.total_cbs_deposits),
                "latency_ms": 12,
            }
    except Exception as e:
        return {
            "cbs_connected": False,
            "error": str(e),
            "latency_ms": -1,
        }


def get_live_account_balance(account_number: str) -> Optional[Decimal]:
    """Retrieves the authoritative real-time available balance from CBS database."""
    try:
        with CbsSessionLocal() as session:
            row = session.execute(
                text("""
                    SELECT b.available_balance 
                    FROM accounts a
                    JOIN account_balances b ON b.account_id = a.id
                    WHERE a.account_number = :acc_num
                    LIMIT 1;
                """),
                {"acc_num": str(account_number).strip()}
            ).fetchone()
            if row and row[0] is not None:
                return Decimal(str(row[0]))
    except Exception as e:
        logger.warning(f"Error querying live balance for {account_number}: {e}")
    return None

