import os
import uuid
import logging
import asyncio
from typing import List, Optional
from fastapi import FastAPI, Depends, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text
from pathlib import Path
from dotenv import load_dotenv

logger = logging.getLogger("momo_main")

env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path)

from .database import engine, Base, SessionLocal, get_momo_db
from . import models
from . import cbs_bridge
from .schemas import (
    MoMoPushRequest,
    MoMoPullRequest,
    MoMoTransactionOut,
    MoMoBalanceOut,
    CbsLookupResponse,
    CbsStatusResponse,
    ClientLoginRequest,
    ClientLoginResponse,
    ClientPinChangeRequest,
    ClientUpdatePhoneRequest,
    ClientOtpRequest,
    ClientOtpResponse,
    ClientOtpVerifyRequest,
)
from . import services

# Auto-create tables in dedicated doez_momo_db
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="DOEZ MoMo Standalone Microservice",
    version="1.0.0",
    description="Dedicated MTN Mobile Money Push & Pull Service with isolated database",
)

# Enable CORS for Mobile App & Web Clients
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Mount CBS Uploads Directory for Client Images ───────────────────────────
from fastapi.staticfiles import StaticFiles
uploads_path = Path(__file__).resolve().parent.parent / "backend" / "uploads"
if uploads_path.exists():
    app.mount("/uploads", StaticFiles(directory=str(uploads_path)), name="uploads")


# ── Background Resilience Worker (CBS Replay & Reconciliation) ────────────

async def run_cbs_outbox_worker():
    """Periodically checks if CBS is back online to replay queued transactions."""
    while True:
        try:
            await asyncio.sleep(15)
            if cbs_bridge.is_cbs_connected():
                db = SessionLocal()
                try:
                    pending = services.get_pending_cbs_sync_count(db)
                    if pending > 0:
                        logger.info(f"[OUTBOX WORKER] CBS online. Found {pending} queued transactions. Replaying...")
                        res = services.replay_queued_cbs_transactions(db)
                        logger.info(f"[OUTBOX WORKER] Replay completed: {res}")
                finally:
                    db.close()
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"[OUTBOX WORKER] Replay error: {e}")


@app.on_event("startup")
async def on_startup():
    asyncio.create_task(run_cbs_outbox_worker())


@app.get("/health", tags=["Health"])
def health_check(db: Session = Depends(get_momo_db)):
    """Health check for microservice, dedicated database, and CBS core connectivity."""
    try:
        db.execute(text("SELECT 1"))
        db_healthy = True
    except Exception:
        db_healthy = False

    cbs_online = cbs_bridge.is_cbs_connected()
    queued_syncs = services.get_pending_cbs_sync_count(db) if db_healthy else 0

    return {
        "status": "healthy" if db_healthy else "degraded",
        "service": "DOEZ MoMo Microservice",
        "database": "doez_momo_db",
        "database_connected": db_healthy,
        "cbs_connected": cbs_online,
        "cbs_status": "ONLINE" if cbs_online else "OFFLINE",
        "queued_cbs_syncs": queued_syncs,
        "momo_target": os.getenv("MOMO_TARGET_ENVIRONMENT", "sandbox"),
        "momo_api_configured": bool(os.getenv("MOMO_SUBSCRIPTION_KEY")),
    }


# ── Client Authentication & Profile Endpoints ──────────────────────────────

@app.post(
    "/api/v1/client/login",
    response_model=ClientLoginResponse,
    tags=["Client Authentication"],
    summary="Client Phone & PIN Login",
)
def client_login(req: ClientLoginRequest, db: Session = Depends(get_momo_db)):
    """
    Authenticates a client using their registered Rwanda phone number and PIN.
    Queries CBS live database and returns authenticated profile and accounts.
    """
    res = services.authenticate_client(db, req)
    if not res.get("success"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=res.get("message", "Authentication failed"),
        )
    return res


@app.post(
    "/api/v1/client/otp/send",
    response_model=ClientOtpResponse,
    tags=["Client Authentication"],
    summary="Send OTP Code to Client's Email",
)
def send_otp(req: ClientOtpRequest, db: Session = Depends(get_momo_db)):
    """
    Generates a 6-digit OTP code and dispatches it via Gmail SMTP to the client's email in CBS.
    """
    res = services.request_client_otp(db, req.identifier, req.purpose or "Mobile App Login")
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("message"))
    return res


@app.post(
    "/api/v1/client/otp/verify",
    response_model=ClientLoginResponse,
    tags=["Client Authentication"],
    summary="Verify OTP Code and Authenticate Session",
)
def verify_otp(req: ClientOtpVerifyRequest, db: Session = Depends(get_momo_db)):
    """
    Verifies the 6-digit OTP code entered on the mobile app and grants an authenticated session.
    """
    res = services.verify_client_otp(db, req.identifier, req.otp_code)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("message"))
    return res



@app.get(
    "/api/v1/client/profile/{phone}",
    response_model=ClientLoginResponse,
    tags=["Client Authentication"],
    summary="Refresh Client CBS Profile and Balances",
)
def get_client_profile(phone: str):
    """
    Refreshes the client's live CBS balance, ledger balance, and account list.
    """
    profile = services.get_client_profile_by_phone(phone)
    if not profile.get("found"):
        raise HTTPException(status_code=404, detail=f"Client '{phone}' not found")
    return {
        "success": True,
        "message": "Client profile refreshed",
        "client_id": profile.get("client_id"),
        "client_name": profile.get("client_name"),
        "phone_number": profile.get("phone_number"),
        "email": profile.get("email"),
        "national_identity": profile.get("national_identity"),
        "photo_url": profile.get("photo_url"),
        "primary_account": profile.get("primary_account"),
        "accounts": profile.get("accounts", []),
    }


@app.get(
    "/api/v1/client/photo/{identifier}",
    tags=["Client Authentication"],
    summary="Get Client Photo Stream",
)
def get_client_photo_file(identifier: str):
    """Directly serves the client portrait image from CBS."""
    profile = services.get_client_profile_by_phone(identifier)
    if not profile.get("found"):
        raise HTTPException(status_code=404, detail="Client not found")
    photo = profile.get("photo_url")
    if not photo:
        raise HTTPException(status_code=404, detail="No photo registered for client")
    
    clean_path = photo.lstrip("/")
    backend_path = Path(__file__).resolve().parent.parent / "backend" / clean_path
    if not backend_path.exists():
        backend_path = Path(clean_path)
    if not backend_path.exists():
        raise HTTPException(status_code=404, detail="Photo file not found on disk")
    from fastapi.responses import FileResponse
    return FileResponse(str(backend_path), media_type="image/jpeg")


@app.post(
    "/api/v1/client/pin/change",
    tags=["Client Authentication"],
    summary="Change Client Mobile PIN",
)
def change_client_pin(req: ClientPinChangeRequest, db: Session = Depends(get_momo_db)):
    """Changes the client's mobile access PIN."""
    res = services.change_client_pin(db, req)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("message"))
    return res


@app.post(
    "/api/v1/client/update-phone",
    tags=["Client Authentication"],
    summary="Link / Update Client Real Phone Number in CBS",
)
def update_client_phone(req: ClientUpdatePhoneRequest, db: Session = Depends(get_momo_db)):
    """
    Links a real mobile phone number to an existing CBS account or client record.
    Accepts CBS account number (e.g. 0010012026000300) or national ID as identifier.
    """
    res = services.update_client_phone(db, req)
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("message"))
    return res


@app.get(
    "/api/v1/client/transactions/{account_number}",
    tags=["Client Authentication"],
    summary="Get Real CBS Account Transactions",
)
def get_client_cbs_transactions(
    account_number: str,
    limit: int = Query(50, ge=1, le=100)
):
    """
    Fetches real ledger and transfer transactions that actually occurred
    for this specific account in the Core Banking System database.
    """
    from . import cbs_bridge
    return cbs_bridge.get_cbs_account_transactions(account_number, limit)




# ── Live CBS Core Banking Integration Endpoints ──────────────────────────────

@app.get(
    "/api/v1/cbs/lookup",
    response_model=CbsLookupResponse,
    tags=["CBS Live Integration"],
    summary="Real-time CBS Client & Account Search",
)
def cbs_lookup(query: str = Query(..., min_length=2, description="Phone, Account Number, or National ID")):
    """
    Directly queries the live Core Banking System database in real-time.
    Returns client name, linked CBS account number, live ledger balance, and account status.
    """
    return services.lookup_cbs_client(query)


@app.get(
    "/api/v1/cbs/status",
    response_model=CbsStatusResponse,
    tags=["CBS Live Integration"],
    summary="Real-time CBS Database & Core Health",
)
def cbs_status():
    """Returns real-time connectivity to CBS core database and statistics."""
    return services.get_cbs_status()


@app.post(
    "/api/v1/momo/push",
    response_model=MoMoTransactionOut,
    status_code=status.HTTP_201_CREATED,
    tags=["MoMo Operations"],
    summary="MoMo Push (Collection / Deposit)",
)
def create_push(req: MoMoPushRequest, db: Session = Depends(get_momo_db)):
    """
    Initiates a PUSH payment from customer's MTN Mobile Money wallet.
    Prompts the customer to approve payment via USSD PIN prompt.
    """
    return services.initiate_momo_push(db, req)


@app.post(
    "/api/v1/momo/pull",
    response_model=MoMoTransactionOut,
    status_code=status.HTTP_201_CREATED,
    tags=["MoMo Operations"],
    summary="MoMo Pull (Disbursement / Withdrawal)",
)
def create_pull(req: MoMoPullRequest, db: Session = Depends(get_momo_db)):
    """
    Initiates a PULL disbursement to customer's MTN Mobile Money phone number.
    Transfers funds directly to their mobile wallet.
    """
    return services.initiate_momo_pull(db, req)


@app.get(
    "/api/v1/momo/transactions",
    response_model=List[MoMoTransactionOut],
    tags=["MoMo Transactions"],
    summary="List MoMo Transactions",
)
def list_transactions(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    phone: Optional[str] = Query(None),
    cbs_account: Optional[str] = Query(None, alias="account_number"),
    direction: Optional[str] = Query(None, description="PUSH or PULL"),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_momo_db),
):
    """Retrieves paginated transactions from dedicated doez_momo_db."""
    items, _ = services.get_transactions(
        db, skip=skip, limit=limit, phone=phone, cbs_account=cbs_account, direction=direction, status=status_filter
    )
    return items



@app.get(
    "/api/v1/momo/transactions/{ref_id}",
    response_model=MoMoTransactionOut,
    tags=["MoMo Transactions"],
    summary="Get Transaction Status by Reference ID",
)
def get_transaction(ref_id: uuid.UUID, db: Session = Depends(get_momo_db)):
    """Fetches details and triggers a live status inquiry against MTN."""
    tx = services.get_transaction_by_reference(db, ref_id)
    if not tx:
        raise HTTPException(status_code=404, detail="MoMo transaction not found")
    return tx


@app.get(
    "/api/v1/momo/balance",
    response_model=MoMoBalanceOut,
    tags=["MoMo Operations"],
    summary="Get MoMo Service Balance",
)
def get_balance(db: Session = Depends(get_momo_db)):
    """Returns MoMo float and transaction metrics."""
    return services.get_balance_summary(db)


# ── CBS Resilience & Outbox Management ─────────────────────────────────────

@app.get(
    "/api/v1/cbs/outbox/pending",
    response_model=List[MoMoTransactionOut],
    tags=["CBS Resilience"],
    summary="List Transactions Queued for CBS Replay",
)
def get_pending_outbox(db: Session = Depends(get_momo_db)):
    """Returns deposits that succeeded with MTN but are pending CBS ledger sync."""
    return db.query(models.MoMoTransaction).filter(
        models.MoMoTransaction.cbs_synced == False,
        models.MoMoTransaction.sync_status == "QUEUED_FOR_CBS",
    ).order_by(models.MoMoTransaction.created_at.desc()).all()


@app.post(
    "/api/v1/cbs/outbox/replay",
    tags=["CBS Resilience"],
    summary="Manually Trigger CBS Outbox Replay",
)
def trigger_replay(db: Session = Depends(get_momo_db)):
    """Manually triggers replay of all queued outbox deposits to CBS."""
    return services.replay_queued_cbs_transactions(db)


@app.get(
    "/api/v1/cbs/health",
    tags=["CBS Resilience"],
    summary="Check CBS Core Connectivity",
)
def get_cbs_health():
    """Checks CBS database connectivity and returns statistics."""
    return cbs_bridge.get_cbs_system_health()


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 8001))
    uvicorn.run("momo_service.main:app", host="0.0.0.0", port=port, reload=True)
