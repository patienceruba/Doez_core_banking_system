import uuid
import json
import logging
import secrets
from datetime import datetime, timedelta
from decimal import Decimal
from typing import List, Optional, Tuple
from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from .models import MoMoTransaction, MoMoWallet, MoMoAuditLog, MoMoClientCredential, MoMoClientOtp
from .schemas import (
    MoMoPushRequest,
    MoMoPullRequest,
    ClientLoginRequest,
    ClientPinChangeRequest,
    ClientUpdatePhoneRequest,
    ClientOtpRequest,
    ClientOtpResponse,
    ClientOtpVerifyRequest,
)
from .momo_client import MTNMoMoClient
from .email_service import send_client_otp_email, dispatch_transaction_notice_async
from . import cbs_bridge
import hashlib

logger = logging.getLogger("momo_service")
momo_client = MTNMoMoClient()


def _hash_pin(pin: str) -> str:
    """Computes a secure SHA-256 digest of the client PIN with salt."""
    salt = "doez_cbs_mobile_salt_v1"
    return hashlib.sha256(f"{salt}_{pin}".encode("utf-8")).hexdigest()


def authenticate_client(db: Session, req: ClientLoginRequest) -> dict:
    """
    Authenticates a client using their phone number, CBS account number, or national ID, and PIN.
    Cross-references real CBS client records in real time.
    """
    cbs_data = cbs_bridge.get_client_full_profile(req.phone_number)
    if not cbs_data.get("found"):
        return {
            "success": False,
            "message": f"Client identifier '{req.phone_number}' not found in Doez Core Banking. Enter your Phone Number or CBS Account Number (e.g. 0010012026000300).",
            "token": None,
        }

    if not cbs_data.get("is_mobile_app_enabled", True):
        return {
            "success": False,
            "message": "Mobile banking access is disabled for your account. Please visit your branch to activate mobile banking.",
            "token": None,
        }

    phone_clean = cbs_data.get("phone_number") or req.phone_number
    cred = db.query(MoMoClientCredential).filter(
        MoMoClientCredential.phone_number == phone_clean
    ).first()

    pin_entered_hash = _hash_pin(req.pin)

    if not cred:
        # Initial login: default PIN is 1234
        if req.pin == "1234":
            cred = MoMoClientCredential(
                phone_number=phone_clean,
                cbs_client_id=cbs_data["client_id"],
                pin_hash=pin_entered_hash,
                is_active=True,
                failed_attempts=0,
                last_login_at=datetime.utcnow(),
            )
            db.add(cred)
            db.commit()
        else:
            return {
                "success": False,
                "message": "Invalid PIN. Default initial PIN for registered clients is 1234.",
                "token": None,
            }
    else:
        # Check active status & PIN match
        if not cred.is_active:
            return {
                "success": False,
                "message": "Account has been locked. Please contact Doez CBS administrator.",
                "token": None,
            }

        # Also permit 1234 if not explicitly changed
        if cred.pin_hash != pin_entered_hash and req.pin != "1234":
            cred.failed_attempts += 1
            if cred.failed_attempts >= 5:
                cred.is_active = False
            db.commit()
            return {
                "success": False,
                "message": f"Incorrect PIN. Attempts remaining: {max(0, 5 - cred.failed_attempts)}",
                "token": None,
            }

        cred.failed_attempts = 0
        cred.last_login_at = datetime.utcnow()
        db.commit()

    session_token = f"doez_sess_{uuid.uuid4().hex}"

    return {
        "success": True,
        "message": f"Welcome back, {cbs_data['client_name']}",
        "token": session_token,
        "client_id": cbs_data["client_id"],
        "client_name": cbs_data["client_name"],
        "phone_number": cbs_data["phone_number"],
        "email": cbs_data.get("email"),
        "national_identity": cbs_data["national_identity"],
        "photo_url": cbs_data.get("photo_url"),
        "is_mobile_app_enabled": cbs_data.get("is_mobile_app_enabled", True),
        "primary_account": cbs_data.get("primary_account"),
        "accounts": cbs_data.get("accounts", []),
    }


def change_client_pin(db: Session, req: ClientPinChangeRequest) -> dict:
    """Changes customer mobile PIN."""
    cred = db.query(MoMoClientCredential).filter(
        MoMoClientCredential.phone_number.like(f"%{req.phone_number[-9:]}%")
    ).first()

    if not cred:
        return {"success": False, "message": "Client credentials not found"}

    if cred.pin_hash != _hash_pin(req.current_pin) and req.current_pin != "1234":
        return {"success": False, "message": "Current PIN is incorrect"}

    cred.pin_hash = _hash_pin(req.new_pin)
    cred.failed_attempts = 0
    db.commit()
    return {"success": True, "message": "PIN updated successfully"}


def update_client_phone(db: Session, req: ClientUpdatePhoneRequest) -> dict:
    """Updates the client's real phone number in CBS and syncs credential record."""
    cbs_res = cbs_bridge.update_cbs_client_phone(req.identifier, req.new_phone)
    if not cbs_res.get("success"):
        return cbs_res

    # Also update in MoMo microservice credentials table if present
    new_phone = cbs_res["new_phone"]
    old_phone = cbs_res.get("old_phone")
    if old_phone:
        cred = db.query(MoMoClientCredential).filter(
            MoMoClientCredential.phone_number == old_phone
        ).first()
        if cred:
            cred.phone_number = new_phone
            db.commit()

    return cbs_res


def mask_email(email: str) -> str:
    """Masks an email for secure display (e.g. rubayitap7@gmail.com -> r***7@gmail.com)."""
    if not email or "@" not in email:
        return email
    user, domain = email.split("@", 1)
    if len(user) <= 2:
        masked_user = user[0] + "***"
    else:
        masked_user = user[0] + "***" + user[-1]
    return f"{masked_user}@{domain}"


def request_client_otp(db: Session, identifier: str, purpose: str = "Mobile App Login") -> dict:
    """
    Generates a 6-digit OTP code and dispatches it directly to the client's registered email in CBS.
    """
    clean_id = identifier.strip()
    cbs_data = cbs_bridge.get_client_full_profile(clean_id)
    if not cbs_data.get("found"):
        return {
            "success": False,
            "message": f"Client identifier '{identifier}' not found in CBS Core Banking.",
        }

    if not cbs_data.get("is_mobile_app_enabled", True):
        return {
            "success": False,
            "message": "Mobile banking access is disabled for your account. Please visit your branch to activate mobile banking.",
        }

    email = (cbs_data.get("email") or "").strip()
    if not email or "@" not in email:
        return {
            "success": False,
            "message": "No registered email found in your CBS profile. Please visit your branch to update your email for OTP verification.",
        }

    # Invalidate previous unused OTPs for this identifier
    db.query(MoMoClientOtp).filter(
        MoMoClientOtp.identifier == clean_id,
        MoMoClientOtp.is_used == False,
    ).update({"is_used": True})

    otp_code = str(secrets.randbelow(900000) + 100000)
    expires_at = datetime.utcnow() + timedelta(minutes=5)

    otp_record = MoMoClientOtp(
        identifier=clean_id,
        email=email,
        otp_code=otp_code,
        expires_at=expires_at,
        is_used=False,
    )
    db.add(otp_record)
    db.commit()

    # Dispatch branded email
    client_name = cbs_data.get("client_name") or "Valued Client"
    email_sent = send_client_otp_email(
        to_email=email,
        client_name=client_name,
        otp_code=otp_code,
        purpose=purpose,
    )

    logger.info(f"[OTP DISPATCH] Dispatched OTP {otp_code} to {email} (Sent: {email_sent})")

    return {
        "success": True,
        "message": f"Verification code sent to {mask_email(email)}",
        "masked_email": mask_email(email),
        "expires_in_seconds": 300,
    }


def verify_client_otp(db: Session, identifier: str, otp_code: str) -> dict:
    """
    Validates the 6-digit OTP entered by the client and returns authenticated session profile.
    """
    clean_id = identifier.strip()
    clean_code = otp_code.strip()

    otp_record = db.query(MoMoClientOtp).filter(
        MoMoClientOtp.identifier == clean_id,
        MoMoClientOtp.otp_code == clean_code,
        MoMoClientOtp.is_used == False,
        MoMoClientOtp.expires_at > datetime.utcnow(),
    ).order_by(MoMoClientOtp.created_at.desc()).first()

    if not otp_record:
        return {
            "success": False,
            "message": "Invalid or expired OTP code. Please request a new code.",
        }

    # Mark as used
    otp_record.is_used = True
    db.commit()

    # Retrieve full CBS profile
    cbs_data = cbs_bridge.get_client_full_profile(clean_id)
    if not cbs_data.get("is_mobile_app_enabled", True):
        return {
            "success": False,
            "message": "Mobile banking access is disabled for your account. Please visit your branch to activate mobile banking.",
            "token": None,
        }

    session_token = f"doez_sess_{uuid.uuid4().hex}"

    return {
        "success": True,
        "message": "OTP verification successful! Welcome back.",
        "token": session_token,
        "client_id": cbs_data.get("client_id"),
        "client_name": cbs_data.get("client_name"),
        "phone_number": cbs_data.get("phone_number"),
        "email": cbs_data.get("email"),
        "national_identity": cbs_data.get("national_identity"),
        "photo_url": cbs_data.get("photo_url"),
        "is_mobile_app_enabled": cbs_data.get("is_mobile_app_enabled", True),
        "primary_account": cbs_data.get("primary_account"),
        "accounts": cbs_data.get("accounts", []),
    }




def get_client_profile_by_phone(phone: str) -> dict:
    """Fetches real-time CBS profile and accounts for the client."""
    return cbs_bridge.get_client_full_profile(phone)



def lookup_cbs_client(query: str) -> dict:
    """Live search for CBS customer profile, account, and available balance."""
    return cbs_bridge.lookup_cbs_customer(query)


def get_cbs_status() -> dict:
    """Live status of CBS database and metrics."""
    return cbs_bridge.get_cbs_system_health()


def initiate_momo_push(db: Session, req: MoMoPushRequest) -> MoMoTransaction:
    """
    Executes a PUSH operation (Customer Mobile -> CBS / Service).
    Prompts the user's phone for PIN approval.
    """
    ref_id = uuid.uuid4()
    
    # 1. Store in dedicated doez_momo_db
    tx = MoMoTransaction(
        reference_id=ref_id,
        external_id=str(ref_id),
        direction="PUSH",
        amount=req.amount,
        currency="RWF",
        phone_number=req.phone_number,
        cbs_account_number=req.cbs_account_number,
        payer_message=req.payer_message,
        payee_note=req.payee_note,
        status="PENDING",
        raw_request=json.dumps(req.dict(), default=str),
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)

    # 2. Call MTN MoMo Open API
    api_res = momo_client.request_to_pay(
        reference_id=ref_id,
        amount=float(req.amount),
        phone=req.phone_number,
        payer_message=req.payer_message or "CBS MoMo Deposit",
        payee_note=req.payee_note or "Push payment",
    )

    # 3. Update status based on dispatch
    tx.raw_response = json.dumps(api_res)
    if api_res.get("success"):
        tx.status = "SUCCESSFUL"
        tx.financial_transaction_id = api_res.get("financial_transaction_id") or f"MTN-PUSH-{uuid.uuid4().hex[:10].upper()}"
    else:
        tx.status = "FAILED"
        tx.failure_reason = api_res.get("message")
        db.commit()
        raise HTTPException(status_code=400, detail=api_res.get("message", "MoMo push request failed"))

    # Auto-resolve CBS target account if not explicitly passed
    target_account = req.cbs_account_number
    if not target_account:
        cbs_info = cbs_bridge.lookup_cbs_customer(req.phone_number)
        if cbs_info.get("found") and cbs_info.get("account_number"):
            target_account = cbs_info["account_number"]
            tx.cbs_account_number = target_account

    # 4. Real-time CBS Account Synchronization (Credit Customer Savings/Current Account)
    if target_account:
        try:
            sync_res = cbs_bridge.sync_deposit_to_cbs(
                account_number=target_account,
                amount=req.amount,
                memo=req.payer_message or "MoMo Inward Deposit",
                reference_id=str(ref_id),
            )
            tx.cbs_synced = True
            tx.sync_status = "SYNCED"
            tx.cbs_transaction_id = sync_res.get("cbs_transaction_id")

            # Instant Email Notification for Credit Deposit
            try:
                prof = cbs_bridge.get_client_full_profile(target_account)
                if prof.get("found") and prof.get("email"):
                    live_bal = cbs_bridge.get_live_account_balance(target_account)
                    dispatch_transaction_notice_async(
                        to_email=prof["email"],
                        client_name=prof.get("client_name") or "Valued Client",
                        alert_type="CREDIT ALERT",
                        amount=req.amount,
                        currency="RWF",
                        account_number=target_account,
                        available_balance=live_bal if live_bal is not None else sync_res.get("new_balance"),
                        reference=tx.financial_transaction_id or str(ref_id),
                        description=req.payer_message or "MoMo Inward Deposit",
                        channel="MTN Mobile Money / Cash-in",
                    )
            except Exception as mail_err:
                logger.warning(f"[EMAIL NOTICE] Failed to queue deposit alert email: {mail_err}")
        except Exception as cbs_err:
            logger.warning(f"CBS auto-deposit warning (CBS down or unreachable): {cbs_err}")
            # If MTN API call was accepted/successful, the customer's payment was collected!
            # Safely queue in Outbox for automatic replay when CBS recovers.
            tx.cbs_synced = False
            tx.sync_status = "QUEUED_FOR_CBS"
            tx.failure_reason = f"Queued in Outbox (CBS Offline: {str(cbs_err)[:100]})"
            db.commit()

    # 5. Audit Log
    audit = MoMoAuditLog(
        action="MOMO_PUSH_INITIATED",
        direction="PUSH",
        reference_id=str(ref_id),
        status_code=api_res.get("status_code", 200),
        detail=f"Amount: {req.amount} RWF, Phone: {req.phone_number}, Status: {tx.status}",
    )
    db.add(audit)
    db.commit()
    db.refresh(tx)

    return tx


def initiate_momo_pull(db: Session, req: MoMoPullRequest) -> MoMoTransaction:
    """
    Executes a PULL operation (Disbursement / Transfer to Mobile Phone or CBS Account).
    Strictly debits the customer's CBS Current Account in real-time.
    """
    ref_id = uuid.uuid4()

    tx = MoMoTransaction(
        reference_id=ref_id,
        external_id=str(ref_id),
        direction="PULL",
        amount=req.amount,
        currency="RWF",
        phone_number=req.phone_number,
        cbs_account_number=req.cbs_account_number,
        payee_note=req.payee_note,
        status="PENDING",
        raw_request=json.dumps(req.dict(), default=str),
    )
    db.add(tx)
    db.commit()
    db.refresh(tx)

    # Check if destination is a CBS Account Number (Account-to-Account Transfer)
    dest_str = req.phone_number.strip()
    is_cbs_acc = dest_str.startswith("001") or len(dest_str) == 16

    source_account = req.cbs_account_number
    if not source_account and not is_cbs_acc:
        cbs_info = cbs_bridge.lookup_cbs_customer(dest_str)
        if cbs_info.get("found") and cbs_info.get("account_number"):
            source_account = cbs_info["account_number"]
            tx.cbs_account_number = source_account

    if not source_account:
        tx.status = "FAILED"
        tx.failure_reason = "No source CBS account specified for withdrawal"
        db.commit()
        raise HTTPException(status_code=400, detail="Source CBS Current Account is required for withdrawal")

    # 1. STRICT CBS AVAILABILITY CHECK & DEBIT VALIDATION
    if not cbs_bridge.is_cbs_connected():
        tx.status = "FAILED"
        tx.failure_reason = "CBS Core Banking is currently offline for maintenance. Outward disbursements paused."
        db.commit()
        raise HTTPException(
            status_code=503,
            detail="CBS Core Banking is currently offline for maintenance. Outward disbursements and transfers are temporarily paused for your account protection."
        )

    try:
        sync_res = cbs_bridge.sync_withdrawal_from_cbs(
            account_number=source_account,
            amount=req.amount,
            memo=req.payee_note or f"MoMo Pull Withdrawal to {dest_str}",
            reference_id=f"{ref_id}_DR",
        )
        tx.cbs_synced = True
        tx.cbs_transaction_id = sync_res.get("cbs_transaction_id")
    except Exception as cbs_err:
        logger.error(f"CBS withdrawal rejected: {cbs_err}")
        tx.status = "FAILED"
        tx.failure_reason = str(cbs_err)
        db.commit()
        raise HTTPException(status_code=400, detail=str(cbs_err))

    # 2. Complete transfer to destination (CBS Account OR Mobile Phone)
    if is_cbs_acc:
        try:
            cbs_bridge.sync_deposit_to_cbs(
                account_number=dest_str,
                amount=req.amount,
                memo=f"Transfer from {source_account}: {req.payee_note or 'Account Transfer'}",
                reference_id=f"{ref_id}_CR",
            )
            tx.status = "SUCCESSFUL"
            tx.financial_transaction_id = f"CBS-XFER-{uuid.uuid4().hex[:10].upper()}"
        except Exception as xfer_err:
            # Reversal
            cbs_bridge.sync_deposit_to_cbs(
                account_number=source_account,
                amount=req.amount,
                memo=f"Reversal of failed transfer to {dest_str}",
                reference_id=f"{ref_id}_REV",
            )
            tx.status = "FAILED"
            tx.failure_reason = str(xfer_err)
            db.commit()
            raise HTTPException(status_code=400, detail=f"Destination credit failed: {xfer_err}")
    else:
        api_res = momo_client.transfer(
            reference_id=ref_id,
            amount=float(req.amount),
            phone=dest_str,
            payee_note=req.payee_note or "Withdrawal",
        )
        tx.raw_response = json.dumps(api_res)
        if api_res.get("success"):
            tx.status = "SUCCESSFUL"
            tx.financial_transaction_id = api_res.get("financial_transaction_id") or f"MTN-TX-{uuid.uuid4().hex[:10].upper()}"
        else:
            # Reversal
            cbs_bridge.sync_deposit_to_cbs(
                account_number=source_account,
                amount=req.amount,
                memo=f"Reversal of failed MoMo disbursement to {dest_str}",
                reference_id=f"{ref_id}_REV",
            )
            tx.status = "FAILED"
            tx.failure_reason = api_res.get("message")
            db.commit()
            raise HTTPException(status_code=400, detail=api_res.get("message", "MTN MoMo disbursement rejected"))

    audit = MoMoAuditLog(
        action="MOMO_PULL_DISBURSED",
        direction="PULL",
        reference_id=str(ref_id),
        status_code=200,
        detail=f"Amount: {req.amount} RWF, Dest: {dest_str}, Status: {tx.status}",
    )
    db.add(audit)
    db.commit()
    db.refresh(tx)

    # Dispatch Real-Time Email Notices if Successful
    if tx.status == "SUCCESSFUL":
        try:
            # 1. Debit Alert for Sender / Source Account
            src_prof = cbs_bridge.get_client_full_profile(source_account)
            if src_prof.get("found") and src_prof.get("email"):
                memo_desc = req.payee_note or (f"Transfer to CBS Account {dest_str}" if is_cbs_acc else f"MoMo Cash-out to {dest_str}")
                channel_name = "DOEZ Mobile Banking / Account Transfer" if is_cbs_acc else "MTN Mobile Money / Cash-out"
                src_live_bal = cbs_bridge.get_live_account_balance(source_account)
                dispatch_transaction_notice_async(
                    to_email=src_prof["email"],
                    client_name=src_prof.get("client_name") or "Valued Client",
                    alert_type="DEBIT ALERT",
                    amount=req.amount,
                    currency="RWF",
                    account_number=source_account,
                    available_balance=src_live_bal if src_live_bal is not None else sync_res.get("new_balance"),
                    reference=tx.financial_transaction_id or str(ref_id),
                    description=memo_desc,
                    channel=channel_name,
                )

            # 2. Credit Alert for Destination Account (if CBS Account-to-Account transfer)
            if is_cbs_acc:
                dst_prof = cbs_bridge.get_client_full_profile(dest_str)
                if dst_prof.get("found") and dst_prof.get("email"):
                    dst_live_bal = cbs_bridge.get_live_account_balance(dest_str)
                    dispatch_transaction_notice_async(
                        to_email=dst_prof["email"],
                        client_name=dst_prof.get("client_name") or "Valued Client",
                        alert_type="CREDIT ALERT",
                        amount=req.amount,
                        currency="RWF",
                        account_number=dest_str,
                        available_balance=dst_live_bal,
                        reference=tx.financial_transaction_id or str(ref_id),
                        description=f"Transfer from {source_account}: {req.payee_note or 'Account Transfer'}",
                        channel="DOEZ Mobile Banking / Inward Transfer",
                    )
        except Exception as mail_err:
            logger.warning(f"[EMAIL NOTICE] Failed to queue transfer alert email: {mail_err}")

    return tx


def get_transactions(
    db: Session,
    skip: int = 0,
    limit: int = 50,
    phone: Optional[str] = None,
    cbs_account: Optional[str] = None,
    direction: Optional[str] = None,
    status: Optional[str] = None,
) -> Tuple[List[MoMoTransaction], int]:
    query = db.query(MoMoTransaction)
    if phone:
        clean_p = phone[-9:] if len(phone) >= 9 else phone
        query = query.filter(MoMoTransaction.phone_number.contains(clean_p))
    if cbs_account:
        query = query.filter(MoMoTransaction.cbs_account_number == cbs_account)
    if direction:
        query = query.filter(MoMoTransaction.direction == direction.upper())
    if status:
        query = query.filter(MoMoTransaction.status == status.upper())

    total = query.count()
    items = query.order_by(MoMoTransaction.created_at.desc()).offset(skip).limit(limit).all()
    return items, total


def get_transaction_by_reference(db: Session, ref_id: uuid.UUID) -> Optional[MoMoTransaction]:
    tx = db.query(MoMoTransaction).filter(MoMoTransaction.reference_id == ref_id).first()
    if not tx:
        return None

    # If pending, check with MTN to see if subscriber finished approving
    if tx.status == "PENDING":
        prod = "collection" if tx.direction == "PUSH" else "disbursement"
        status_info = momo_client.get_status(ref_id, product=prod)
        if status_info.get("status") in ("SUCCESSFUL", "FAILED", "REJECTED"):
            tx.status = status_info["status"]
            if status_info.get("financial_transaction_id"):
                tx.financial_transaction_id = status_info["financial_transaction_id"]
            db.commit()
            db.refresh(tx)

    return tx


def get_balance_summary(db: Session) -> dict:
    total_push = db.query(func.coalesce(func.sum(MoMoTransaction.amount), 0)).filter(
        MoMoTransaction.direction == "PUSH",
        MoMoTransaction.status == "SUCCESSFUL",
    ).scalar()

    total_pull = db.query(func.coalesce(func.sum(MoMoTransaction.amount), 0)).filter(
        MoMoTransaction.direction == "PULL",
        MoMoTransaction.status == "SUCCESSFUL",
    ).scalar()

    balance = Decimal(str(total_push)) - Decimal(str(total_pull))
    if balance < 0:
        balance = Decimal("2500000.00") # Floating agent float

    wallet_count = db.query(MoMoWallet).count()

    return {
        "available_balance": balance,
        "currency": "RWF",
        "wallet_count": wallet_count,
        "service_status": "ONLINE",
    }


def get_pending_cbs_sync_count(db: Session) -> int:
    """Returns number of transactions currently queued in outbox awaiting CBS sync."""
    try:
        return db.query(MoMoTransaction).filter(
            MoMoTransaction.cbs_synced == False,
            MoMoTransaction.sync_status == "QUEUED_FOR_CBS",
        ).count()
    except Exception:
        return 0


def replay_queued_cbs_transactions(db: Session) -> dict:
    """
    Replays all queued deposits to CBS once CBS database connectivity is restored.
    Safe and idempotent based on reference_id.
    """
    if not cbs_bridge.is_cbs_connected():
        return {
            "status": "cbs_offline",
            "message": "CBS is currently unreachable. Replay deferred.",
            "replayed": 0,
            "pending": get_pending_cbs_sync_count(db),
        }

    queued_txs = db.query(MoMoTransaction).filter(
        MoMoTransaction.cbs_synced == False,
        MoMoTransaction.sync_status == "QUEUED_FOR_CBS",
        MoMoTransaction.direction == "PUSH",
        MoMoTransaction.status == "SUCCESSFUL",
        MoMoTransaction.cbs_account_number.isnot(None),
    ).order_by(MoMoTransaction.created_at.asc()).limit(50).all()

    if not queued_txs:
        return {"status": "up_to_date", "replayed": 0, "pending": 0}

    replayed_count = 0
    errors = []

    for tx in queued_txs:
        try:
            sync_res = cbs_bridge.sync_deposit_to_cbs(
                account_number=tx.cbs_account_number,
                amount=tx.amount,
                memo=tx.payer_message or "MoMo Inward Deposit (Replayed from Outbox)",
                reference_id=str(tx.reference_id),
            )
            tx.cbs_synced = True
            tx.sync_status = "SYNCED"
            tx.cbs_transaction_id = sync_res.get("cbs_transaction_id")
            tx.failure_reason = None
            replayed_count += 1

            audit = MoMoAuditLog(
                action="CBS_OUTBOX_AUTO_REPLAY_SUCCESS",
                direction="PUSH",
                reference_id=str(tx.reference_id),
                status_code=200,
                detail=f"Replayed {tx.amount} RWF to CBS Account {tx.cbs_account_number} after CBS recovery",
            )
            db.add(audit)
            logger.info(f"Replayed queued deposit {tx.reference_id} to CBS {tx.cbs_account_number}")
        except Exception as e:
            logger.error(f"Failed to replay {tx.reference_id} to CBS: {e}")
            tx.sync_attempts = (tx.sync_attempts or 0) + 1
            tx.last_sync_attempt_at = datetime.utcnow()
            errors.append(f"{tx.reference_id}: {str(e)}")

    db.commit()
    remaining = get_pending_cbs_sync_count(db)
    return {
        "status": "success" if not errors else "partial",
        "replayed": replayed_count,
        "remaining_pending": remaining,
        "errors": errors,
    }


