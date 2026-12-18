"""
Integration Module â€” FastAPI Routers
Endpoints:
  /integrations/providers          â€” external system catalogue
  /integrations                    â€” configured connections
  /integrations/{id}/credentials   â€” encrypted credentials
  /integrations/{id}/logs          â€” outbound call log
  /integrations/{id}/transactions  â€” CBS â†” external txn mapping
  /integrations/webhooks           â€” outbound webhook management
  /integrations/api-clients        â€” inbound API consumer management
  /integrations/api-logs           â€” inbound API access log
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.integration import services
from app.integration.schemas import (
    IntegrationProviderCreate, IntegrationProviderUpdate, IntegrationProviderOut,
    IntegrationCreate, IntegrationUpdate, IntegrationOut, IntegrationHealthUpdate,
    IntegrationCredentialCreate, IntegrationCredentialOut,
    IntegrationLogCreate, IntegrationLogOut,
    WebhookCreate, WebhookUpdate, WebhookOut,
    IntegrationTransactionCreate, IntegrationTransactionUpdate, IntegrationTransactionOut,
    ApiClientCreate, ApiClientUpdate, ApiClientOut,
    ApiLogCreate, ApiLogOut,
)

router = APIRouter(prefix="/integrations", tags=["Integrations"], dependencies=[Depends(get_current_active_user)])


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Providers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/providers",
    response_model=IntegrationProviderOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register an external system provider",
)
def create_provider(payload: IntegrationProviderCreate, db: Session = Depends(get_db)):
    return services.create_provider(db, payload)


@router.get(
    "/providers",
    response_model=List[IntegrationProviderOut],
    summary="List integration providers",
)
def list_providers(
    institution_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_providers(db, institution_id, active_only)


@router.get(
    "/providers/{provider_id}",
    response_model=IntegrationProviderOut,
    summary="Get a provider by ID",
)
def get_provider(provider_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_provider(db, provider_id)


@router.patch(
    "/providers/{provider_id}",
    response_model=IntegrationProviderOut,
    summary="Update an integration provider",
)
def update_provider(
    provider_id: uuid.UUID,
    payload: IntegrationProviderUpdate,
    db: Session = Depends(get_db),
):
    return services.update_provider(db, provider_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Integrations â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "",
    response_model=IntegrationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a configured integration",
)
def create_integration(payload: IntegrationCreate, db: Session = Depends(get_db)):
    return services.create_integration(db, payload)


@router.get(
    "",
    response_model=List[IntegrationOut],
    summary="List integrations",
)
def list_integrations(
    institution_id: Optional[uuid.UUID] = Query(None),
    provider_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_integrations(db, institution_id, provider_id, status_code, active_only)


@router.get(
    "/{integration_id}",
    response_model=IntegrationOut,
    summary="Get integration details",
)
def get_integration(integration_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_integration(db, integration_id)


@router.patch(
    "/{integration_id}",
    response_model=IntegrationOut,
    summary="Update integration configuration",
)
def update_integration(
    integration_id: uuid.UUID,
    payload: IntegrationUpdate,
    db: Session = Depends(get_db),
):
    return services.update_integration(db, integration_id, payload)


@router.post(
    "/{integration_id}/health",
    response_model=IntegrationOut,
    summary="Record health-check result",
)
def health_check(
    integration_id: uuid.UUID,
    payload: IntegrationHealthUpdate,
    db: Session = Depends(get_db),
):
    return services.record_health_check(db, integration_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Credentials â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/{integration_id}/credentials",
    response_model=IntegrationCredentialOut,
    status_code=status.HTTP_201_CREATED,
    summary="Add an encrypted credential to an integration",
)
def add_credential(
    integration_id: uuid.UUID,
    payload: IntegrationCredentialCreate,
    db: Session = Depends(get_db),
):
    payload.integration_id = integration_id
    return services.add_credential(db, payload)


@router.get(
    "/{integration_id}/credentials",
    response_model=List[IntegrationCredentialOut],
    summary="List credentials for an integration (values excluded)",
)
def list_credentials(
    integration_id: uuid.UUID,
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
):
    return services.list_credentials(db, integration_id, active_only)


@router.post(
    "/credentials/{credential_id}/rotate",
    response_model=IntegrationCredentialOut,
    summary="Rotate a credential (replace its value)",
)
def rotate_credential(
    credential_id: uuid.UUID,
    new_value: str = Query(...),
    rotated_by: Optional[uuid.UUID] = Query(None),
    db: Session = Depends(get_db),
):
    return services.rotate_credential(db, credential_id, new_value, rotated_by)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Integration Logs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/{integration_id}/logs",
    response_model=IntegrationLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Write an outbound integration call log entry",
)
def write_log(
    integration_id: uuid.UUID,
    payload: IntegrationLogCreate,
    db: Session = Depends(get_db),
):
    payload.integration_id = integration_id
    return services.write_integration_log(db, payload)


@router.get(
    "/logs",
    response_model=List[IntegrationLogOut],
    summary="Query integration call logs",
)
def list_logs(
    integration_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    entity_type: Optional[str] = Query(None),
    entity_id: Optional[uuid.UUID] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_integration_logs(db, integration_id, status_code, entity_type, entity_id, limit, offset)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Webhooks â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/webhooks",
    response_model=WebhookOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register an outbound webhook",
)
def create_webhook(payload: WebhookCreate, db: Session = Depends(get_db)):
    return services.create_webhook(db, payload)


@router.get(
    "/webhooks",
    response_model=List[WebhookOut],
    summary="List webhooks",
)
def list_webhooks(
    institution_id: Optional[uuid.UUID] = Query(None),
    event_type_code: Optional[str] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_webhooks(db, institution_id, event_type_code, active_only)


@router.get(
    "/webhooks/{webhook_id}",
    response_model=WebhookOut,
    summary="Get a webhook by ID",
)
def get_webhook(webhook_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_webhook(db, webhook_id)


@router.patch(
    "/webhooks/{webhook_id}",
    response_model=WebhookOut,
    summary="Update a webhook",
)
def update_webhook(
    webhook_id: uuid.UUID,
    payload: WebhookUpdate,
    db: Session = Depends(get_db),
):
    return services.update_webhook(db, webhook_id, payload)


@router.post(
    "/webhooks/{webhook_id}/delivery",
    response_model=WebhookOut,
    summary="Record a webhook delivery result (auto-disables after N consecutive failures)",
)
def record_webhook_delivery(
    webhook_id: uuid.UUID,
    success: bool = Query(...),
    db: Session = Depends(get_db),
):
    return services.record_webhook_delivery(db, webhook_id, success)


@router.post(
    "/webhooks/{webhook_id}/test",
    response_model=WebhookOut,
    summary="Trigger a test webhook delivery ping",
)
def test_webhook(
    webhook_id: uuid.UUID,
    db: Session = Depends(get_db),
):
    return services.record_webhook_delivery(db, webhook_id, success=True)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Integration Transactions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/transactions",
    response_model=IntegrationTransactionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Map a CBS transaction to an external system reference",
)
def create_itxn(payload: IntegrationTransactionCreate, db: Session = Depends(get_db)):
    return services.create_integration_transaction(db, payload)


@router.get(
    "/transactions",
    response_model=List[IntegrationTransactionOut],
    summary="List integration transaction mappings",
)
def list_itxns(
    integration_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_integration_transactions(db, integration_id, status_code, limit, offset)


@router.get(
    "/transactions/{txn_id}",
    response_model=IntegrationTransactionOut,
    summary="Get an integration transaction by ID",
)
def get_itxn(txn_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_integration_transaction(db, txn_id)


@router.patch(
    "/transactions/{txn_id}",
    response_model=IntegrationTransactionOut,
    summary="Update integration transaction status",
)
def update_itxn(
    txn_id: uuid.UUID,
    payload: IntegrationTransactionUpdate,
    db: Session = Depends(get_db),
):
    return services.update_integration_transaction(db, txn_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ API Clients â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/api-clients",
    response_model=ApiClientOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register an external API consumer",
)
def create_api_client(payload: ApiClientCreate, db: Session = Depends(get_db)):
    return services.create_api_client(db, payload)


@router.get(
    "/api-clients",
    response_model=List[ApiClientOut],
    summary="List API clients",
)
def list_api_clients(
    institution_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_api_clients(db, institution_id, active_only)


@router.get(
    "/api-clients/{client_id}",
    response_model=ApiClientOut,
    summary="Get an API client by ID",
)
def get_api_client(client_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_api_client(db, client_id)


@router.patch(
    "/api-clients/{client_id}",
    response_model=ApiClientOut,
    summary="Update an API client",
)
def update_api_client(
    client_id: uuid.UUID,
    payload: ApiClientUpdate,
    db: Session = Depends(get_db),
):
    return services.update_api_client(db, client_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ API Logs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/api-logs",
    response_model=ApiLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Write an inbound API access log entry",
)
def write_api_log(payload: ApiLogCreate, db: Session = Depends(get_db)):
    return services.write_api_log(db, payload)


@router.get(
    "/api-logs",
    response_model=List[ApiLogOut],
    summary="Query inbound API access logs",
)
def list_api_logs(
    api_client_id: Optional[uuid.UUID] = Query(None),
    status_log_code: Optional[str] = Query(None, description="SUCCESS | CLIENT_ERROR | SERVER_ERROR"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return services.list_api_logs(db, api_client_id, status_log_code, limit, offset)
