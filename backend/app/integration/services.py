"""
Integration Module — Business Logic / Service Layer
"""
from __future__ import annotations
from datetime import datetime
from typing import List, Optional
import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.integration.models import (
    IntegrationProvider, Integration, IntegrationCredential,
    IntegrationLog, Webhook, IntegrationTransaction,
    ApiClient, ApiLog,
)
from app.integration.schemas import (
    IntegrationProviderCreate, IntegrationProviderUpdate,
    IntegrationCreate, IntegrationUpdate, IntegrationHealthUpdate,
    IntegrationCredentialCreate,
    IntegrationLogCreate,
    WebhookCreate, WebhookUpdate,
    IntegrationTransactionCreate, IntegrationTransactionUpdate,
    ApiClientCreate, ApiClientUpdate,
    ApiLogCreate,
)


# ══════════════════════════════════════════════════════════════
#  Providers
# ══════════════════════════════════════════════════════════════

DEFAULT_PROVIDERS = [
    {
        "code": "MTN_MOMO",
        "name": "MTN Mobile Money (MoMo Open API)",
        "description": "Mobile wallet collections, disbursements, B2C payout, and balance inquiry via OpenAPI 2.0.",
        "provider_type_code": "MNO_WALLET",
        "base_url": "https://sandbox.momodeveloper.mtn.com",
        "docs_url": "https://momodeveloper.mtn.com/docs",
        "contact_email": "support.momo@mtn.com",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "AIRTEL_MONEY",
        "name": "Airtel Money Merchant Gateway",
        "description": "Airtel Money B2B settlement, USSD push push notifications, and C2B customer collections.",
        "provider_type_code": "MNO_WALLET",
        "base_url": "https://openapiuat.airtel.africa",
        "docs_url": "https://developers.airtel.africa",
        "contact_email": "developer@airtel.africa",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "RSWITCH",
        "name": "RSwitch eCash National Switch",
        "description": "National interbank retail payment switch, ATM sharing, POS acquiring, and ISO 8583 core bridge.",
        "provider_type_code": "NATIONAL_SWITCH",
        "base_url": "https://api.rswitch.rw/v2",
        "docs_url": "https://rswitch.rw/developer-portal",
        "contact_email": "switch-ops@rswitch.rw",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "BNR_RIS",
        "name": "National Bank of Rwanda (BNR RIS / ACH)",
        "description": "Central Bank Real-Time Interbank Settlement (RIS), Automated Clearing House (ACH), and regulatory compliance data feed.",
        "provider_type_code": "CENTRAL_BANK",
        "base_url": "https://ris.bnr.rw/api/v1",
        "docs_url": "https://www.bnr.rw/payment-systems",
        "contact_email": "ris-helpdesk@bnr.rw",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "TRANSUNION_CRB",
        "name": "TransUnion Africa CRB Portal",
        "description": "Real-time credit score checks, default listing, credit report pulling, and monthly borrower portfolio upload.",
        "provider_type_code": "CREDIT_BUREAU",
        "base_url": "https://api.transunionafrica.com/crb/v1",
        "docs_url": "https://transunionafrica.com/solutions/developers",
        "contact_email": "crb-support@transunion.com",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "VISA_DIRECT",
        "name": "Visa Direct & CyberSource",
        "description": "Card push-to-card disbursements, Visa debit issuing, 3D-Secure 2.0 authorization, and merchant acquiring.",
        "provider_type_code": "CARD_SCHEME",
        "base_url": "https://sandbox.api.visa.com",
        "docs_url": "https://developer.visa.com",
        "contact_email": "developer@visa.com",
        "country_code": "US",
        "is_active": True,
    },
    {
        "code": "INFOBIP_SMS",
        "name": "Infobip Omnichannel Gateway",
        "description": "Transactional SMS OTP delivery, WhatsApp customer alerts, and email notifications.",
        "provider_type_code": "NOTIFICATION_GATEWAY",
        "base_url": "https://api.infobip.com",
        "docs_url": "https://www.infobip.com/docs",
        "contact_email": "support@infobip.com",
        "country_code": "RW",
        "is_active": True,
    },
    {
        "code": "SWIFT_GATEWAY",
        "name": "SWIFT Alliance Lite2 Gateway",
        "description": "Cross-border MT103 wire transfers, MT940 daily customer statements, and ISO 20022 MX messages.",
        "provider_type_code": "CROSS_BORDER",
        "base_url": "https://alliance.swift.com/api/v1",
        "docs_url": "https://www.swift.com/standards",
        "contact_email": "cbs-gateway@swift.com",
        "country_code": "BE",
        "is_active": True,
    },
]

def seed_default_providers_if_empty(db: Session):
    count = db.query(IntegrationProvider).count()
    if count == 0:
        for pdata in DEFAULT_PROVIDERS:
            p = IntegrationProvider(**pdata)
            db.add(p)
        try:
            db.commit()
        except Exception:
            db.rollback()

def create_provider(db: Session, payload: IntegrationProviderCreate) -> IntegrationProvider:
    p = IntegrationProvider(**payload.model_dump())
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def list_providers(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    active_only: bool = False,
) -> List[IntegrationProvider]:
    seed_default_providers_if_empty(db)
    q = db.query(IntegrationProvider)
    if institution_id:
        q = q.filter(
            (IntegrationProvider.institution_id == institution_id) |
            (IntegrationProvider.institution_id == None)
        )
    if active_only:
        q = q.filter(IntegrationProvider.is_active == True)
    return q.order_by(IntegrationProvider.name).all()


def get_provider(db: Session, provider_id: uuid.UUID) -> IntegrationProvider:
    p = db.query(IntegrationProvider).filter(IntegrationProvider.id == provider_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Integration provider not found")
    return p


def update_provider(db: Session, provider_id: uuid.UUID, payload: IntegrationProviderUpdate) -> IntegrationProvider:
    p = get_provider(db, provider_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(p, field, val)
    db.commit()
    db.refresh(p)
    return p


# ══════════════════════════════════════════════════════════════
#  Integrations
# ══════════════════════════════════════════════════════════════

def create_integration(db: Session, payload: IntegrationCreate) -> Integration:
    get_provider(db, payload.provider_id)   # validates provider exists
    intg = Integration(**payload.model_dump())
    db.add(intg)
    db.commit()
    db.refresh(intg)
    return intg


def list_integrations(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    provider_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    active_only: bool = False,
) -> List[Integration]:
    q = db.query(Integration)
    if institution_id:
        q = q.filter(Integration.institution_id == institution_id)
    if provider_id:
        q = q.filter(Integration.provider_id == provider_id)
    if status_code:
        q = q.filter(Integration.status_code == status_code)
    if active_only:
        q = q.filter(Integration.is_active == True)
    return q.order_by(Integration.name).all()


def get_integration(db: Session, integration_id: uuid.UUID) -> Integration:
    intg = db.query(Integration).filter(Integration.id == integration_id).first()
    if not intg:
        raise HTTPException(status_code=404, detail="Integration not found")
    return intg


def update_integration(db: Session, integration_id: uuid.UUID, payload: IntegrationUpdate) -> Integration:
    intg = get_integration(db, integration_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(intg, field, val)
    db.commit()
    db.refresh(intg)
    return intg


def record_health_check(db: Session, integration_id: uuid.UUID, payload: IntegrationHealthUpdate) -> Integration:
    intg = get_integration(db, integration_id)
    intg.last_health_check_at = datetime.utcnow()
    intg.last_health_ok = payload.last_health_ok
    intg.last_error_message = payload.last_error_message
    if payload.last_health_ok:
        intg.status_code = "ACTIVE"
    db.commit()
    db.refresh(intg)
    return intg


# ══════════════════════════════════════════════════════════════
#  Credentials
# ══════════════════════════════════════════════════════════════

def _mask_value(val: Optional[str]) -> str:
    if not val:
        return "••••••••"
    if len(val) <= 6:
        return "••••" + val[-2:]
    return val[:3] + "••••••••" + val[-4:]


def add_credential(db: Session, payload: IntegrationCredentialCreate) -> IntegrationCredential:
    get_integration(db, payload.integration_id)
    existing = (
        db.query(IntegrationCredential)
        .filter(
            IntegrationCredential.integration_id == payload.integration_id,
            IntegrationCredential.credential_key == payload.credential_key,
        )
        .first()
    )
    if existing:
        existing.credential_value = payload.credential_value
        existing.credential_type_code = payload.credential_type_code
        existing.is_encrypted = payload.is_encrypted
        existing.valid_from = payload.valid_from
        existing.expires_at = payload.expires_at
        existing.last_rotated_at = datetime.utcnow()
        existing.is_active = True
        db.commit()
        db.refresh(existing)
        setattr(existing, "credential_value_masked", _mask_value(existing.credential_value))
        return existing

    cred = IntegrationCredential(**payload.model_dump())
    db.add(cred)
    db.commit()
    db.refresh(cred)
    setattr(cred, "credential_value_masked", _mask_value(cred.credential_value))
    return cred


def rotate_credential(
    db: Session,
    credential_id: uuid.UUID,
    new_value: str,
    rotated_by: Optional[uuid.UUID] = None,
) -> IntegrationCredential:
    cred = db.query(IntegrationCredential).filter(IntegrationCredential.id == credential_id).first()
    if not cred:
        raise HTTPException(status_code=404, detail="Credential not found")
    cred.credential_value = new_value
    cred.last_rotated_at = datetime.utcnow()
    cred.rotated_by = rotated_by
    db.commit()
    db.refresh(cred)
    setattr(cred, "credential_value_masked", _mask_value(cred.credential_value))
    return cred


def list_credentials(db: Session, integration_id: uuid.UUID, active_only: bool = True) -> List[IntegrationCredential]:
    q = db.query(IntegrationCredential).filter(IntegrationCredential.integration_id == integration_id)
    if active_only:
        q = q.filter(IntegrationCredential.is_active == True)
    results = q.all()
    for c in results:
        setattr(c, "credential_value_masked", _mask_value(c.credential_value))
    return results


# ══════════════════════════════════════════════════════════════
#  Integration Logs
# ══════════════════════════════════════════════════════════════

def write_integration_log(db: Session, payload: IntegrationLogCreate) -> IntegrationLog:
    log = IntegrationLog(**payload.model_dump())
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def list_integration_logs(
    db: Session,
    integration_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[uuid.UUID] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[IntegrationLog]:
    q = db.query(IntegrationLog)
    if integration_id:
        q = q.filter(IntegrationLog.integration_id == integration_id)
    if status_code:
        q = q.filter(IntegrationLog.status_code == status_code)
    if entity_type:
        q = q.filter(IntegrationLog.entity_type == entity_type)
    if entity_id:
        q = q.filter(IntegrationLog.entity_id == entity_id)
    return q.order_by(IntegrationLog.logged_at.desc()).offset(offset).limit(limit).all()


# ══════════════════════════════════════════════════════════════
#  Webhooks
# ══════════════════════════════════════════════════════════════

def create_webhook(db: Session, payload: WebhookCreate) -> Webhook:
    wh = Webhook(**payload.model_dump())
    db.add(wh)
    db.commit()
    db.refresh(wh)
    return wh


def list_webhooks(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    event_type_code: Optional[str] = None,
    active_only: bool = False,
) -> List[Webhook]:
    q = db.query(Webhook)
    if institution_id:
        q = q.filter(Webhook.institution_id == institution_id)
    if event_type_code:
        q = q.filter(Webhook.event_type_code == event_type_code)
    if active_only:
        q = q.filter(Webhook.status_code == "ACTIVE")
    return q.order_by(Webhook.name).all()


def get_webhook(db: Session, webhook_id: uuid.UUID) -> Webhook:
    wh = db.query(Webhook).filter(Webhook.id == webhook_id).first()
    if not wh:
        raise HTTPException(status_code=404, detail="Webhook not found")
    return wh


def update_webhook(db: Session, webhook_id: uuid.UUID, payload: WebhookUpdate) -> Webhook:
    wh = get_webhook(db, webhook_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(wh, field, val)
    db.commit()
    db.refresh(wh)
    return wh


def record_webhook_delivery(
    db: Session,
    webhook_id: uuid.UUID,
    success: bool,
) -> Webhook:
    wh = get_webhook(db, webhook_id)
    wh.last_triggered_at = datetime.utcnow()
    if success:
        wh.last_success_at = datetime.utcnow()
        wh.consecutive_failures = 0
    else:
        wh.last_failure_at = datetime.utcnow()
        wh.consecutive_failures += 1
        if wh.consecutive_failures >= wh.auto_disable_after:
            wh.status_code = "DISABLED"
    db.commit()
    db.refresh(wh)
    return wh


# ══════════════════════════════════════════════════════════════
#  Integration Transactions
# ══════════════════════════════════════════════════════════════

def create_integration_transaction(db: Session, payload: IntegrationTransactionCreate) -> IntegrationTransaction:
    txn = IntegrationTransaction(**payload.model_dump())
    db.add(txn)
    db.commit()
    db.refresh(txn)
    return txn


def get_integration_transaction(db: Session, txn_id: uuid.UUID) -> IntegrationTransaction:
    txn = db.query(IntegrationTransaction).filter(IntegrationTransaction.id == txn_id).first()
    if not txn:
        raise HTTPException(status_code=404, detail="Integration transaction not found")
    return txn


def update_integration_transaction(
    db: Session,
    txn_id: uuid.UUID,
    payload: IntegrationTransactionUpdate,
) -> IntegrationTransaction:
    txn = get_integration_transaction(db, txn_id)
    txn.status_code = payload.status_code
    txn.attempt_count += 1
    txn.last_attempt_at = datetime.utcnow()
    if payload.error_message:
        txn.error_message = payload.error_message
    if payload.completed_at:
        txn.completed_at = payload.completed_at
    elif payload.status_code in ("SUCCESS", "COMPLETED"):
        txn.completed_at = datetime.utcnow()
    if payload.external_reference:
        txn.external_reference = payload.external_reference
    db.commit()
    db.refresh(txn)
    return txn


def list_integration_transactions(
    db: Session,
    integration_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[IntegrationTransaction]:
    q = db.query(IntegrationTransaction)
    if integration_id:
        q = q.filter(IntegrationTransaction.integration_id == integration_id)
    if status_code:
        q = q.filter(IntegrationTransaction.status_code == status_code)
    return q.order_by(IntegrationTransaction.created_at.desc()).offset(offset).limit(limit).all()


# ══════════════════════════════════════════════════════════════
#  API Clients
# ══════════════════════════════════════════════════════════════

def create_api_client(db: Session, payload: ApiClientCreate) -> ApiClient:
    if db.query(ApiClient).filter(ApiClient.api_key == payload.api_key).first():
        raise HTTPException(status_code=409, detail="API key already registered")
    client = ApiClient(**payload.model_dump())
    db.add(client)
    db.commit()
    db.refresh(client)
    return client


def get_api_client(db: Session, client_id: uuid.UUID) -> ApiClient:
    client = db.query(ApiClient).filter(ApiClient.id == client_id).first()
    if not client:
        raise HTTPException(status_code=404, detail="API client not found")
    return client


def get_api_client_by_key(db: Session, api_key: str) -> ApiClient:
    client = db.query(ApiClient).filter(ApiClient.api_key == api_key, ApiClient.is_active == True).first()
    if not client:
        raise HTTPException(status_code=404, detail="API client not found or inactive")
    return client


def list_api_clients(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    active_only: bool = False,
) -> List[ApiClient]:
    q = db.query(ApiClient)
    if institution_id:
        q = q.filter(ApiClient.institution_id == institution_id)
    if active_only:
        q = q.filter(ApiClient.is_active == True)
    return q.order_by(ApiClient.name).all()


def update_api_client(db: Session, client_id: uuid.UUID, payload: ApiClientUpdate) -> ApiClient:
    client = get_api_client(db, client_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(client, field, val)
    db.commit()
    db.refresh(client)
    return client


def record_api_client_use(db: Session, client_id: uuid.UUID, ip_address: Optional[str]) -> None:
    client = get_api_client(db, client_id)
    client.last_used_at = datetime.utcnow()
    client.last_used_ip = ip_address
    db.commit()


# ══════════════════════════════════════════════════════════════
#  API Logs
# ══════════════════════════════════════════════════════════════

def write_api_log(db: Session, payload: ApiLogCreate) -> ApiLog:
    log = ApiLog(**payload.model_dump())
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


def list_api_logs(
    db: Session,
    api_client_id: Optional[uuid.UUID] = None,
    status_log_code: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[ApiLog]:
    q = db.query(ApiLog)
    if api_client_id:
        q = q.filter(ApiLog.api_client_id == api_client_id)
    if status_log_code:
        q = q.filter(ApiLog.status_log_code == status_log_code)
    return q.order_by(ApiLog.requested_at.desc()).offset(offset).limit(limit).all()
