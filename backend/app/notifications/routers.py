"""
Notifications Module â€” FastAPI Routers
Endpoints:
  /notifications/channels          â€” channel management
  /notifications/templates         â€” template management
  /notifications                   â€” notification queue & lifecycle
  /notifications/{id}/logs         â€” delivery attempt log
"""
from __future__ import annotations
import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status
from app.auth.core import get_current_active_user
from sqlalchemy.orm import Session

from app.database import get_db
from app.notifications import services
from app.notifications.schemas import (
    NotificationChannelCreate, NotificationChannelUpdate, NotificationChannelOut,
    NotificationTemplateCreate, NotificationTemplateUpdate, NotificationTemplateOut,
    NotificationCreate, NotificationOut, NotificationStatusUpdate,
    NotificationLogCreate, NotificationLogOut,
)

router = APIRouter(prefix="/notifications", tags=["Notifications"], dependencies=[Depends(get_current_active_user)])


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Channels â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/channels",
    response_model=NotificationChannelOut,
    status_code=status.HTTP_201_CREATED,
    summary="Register a notification channel (SMS, Email, Push, etc.)",
)
def create_channel(payload: NotificationChannelCreate, db: Session = Depends(get_db)):
    return services.create_channel(db, payload)


@router.get(
    "/channels",
    response_model=List[NotificationChannelOut],
    summary="List all notification channels",
)
def list_channels(
    active_only: bool = Query(False),
    db: Session = Depends(get_db),
):
    return services.list_channels(db, active_only)


@router.get(
    "/channels/{channel_id}",
    response_model=NotificationChannelOut,
    summary="Get a channel by ID",
)
def get_channel(channel_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_channel(db, channel_id)


@router.patch(
    "/channels/{channel_id}",
    response_model=NotificationChannelOut,
    summary="Update a channel's configuration",
)
def update_channel(
    channel_id: uuid.UUID,
    payload: NotificationChannelUpdate,
    db: Session = Depends(get_db),
):
    return services.update_channel(db, channel_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Templates â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/templates",
    response_model=NotificationTemplateOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a notification template with {{variable}} placeholders",
)
def create_template(payload: NotificationTemplateCreate, db: Session = Depends(get_db)):
    return services.create_template(db, payload)


@router.get(
    "/templates",
    response_model=List[NotificationTemplateOut],
    summary="List notification templates",
)
def list_templates(
    institution_id: Optional[uuid.UUID] = Query(None),
    channel_id: Optional[uuid.UUID] = Query(None),
    active_only: bool = Query(True),
    db: Session = Depends(get_db),
):
    return services.list_templates(db, institution_id, channel_id, active_only)


@router.get(
    "/templates/{template_id}",
    response_model=NotificationTemplateOut,
    summary="Get a template by ID",
)
def get_template(template_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_template(db, template_id)


@router.patch(
    "/templates/{template_id}",
    response_model=NotificationTemplateOut,
    summary="Update a template (bumps version)",
)
def update_template(
    template_id: uuid.UUID,
    payload: NotificationTemplateUpdate,
    db: Session = Depends(get_db),
):
    return services.update_template(db, template_id, payload)


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Notifications â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "",
    response_model=NotificationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Queue a notification for delivery",
)
def queue_notification(payload: NotificationCreate, db: Session = Depends(get_db)):
    return services.queue_notification(db, payload)


@router.get(
    "",
    response_model=List[NotificationOut],
    summary="Query notifications (filtered by staff department rights and activities)",
)
def list_notifications(
    institution_id: Optional[uuid.UUID] = Query(None),
    user_id: Optional[uuid.UUID] = Query(None),
    department_id: Optional[uuid.UUID] = Query(None),
    client_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="QUEUED|SENT|DELIVERED|READ|FAILED|RETRYING"),
    channel_id: Optional[uuid.UUID] = Query(None),
    activity_type: Optional[str] = Query(None, description="e.g. VAULT_APPROVAL, LOAN_DECISION, KYC_VERIFICATION, EOD_BATCH"),
    filter_by_permissions: bool = Query(True, description="Filter activities according to user's assigned department permissions"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    return services.list_notifications(
        db=db,
        institution_id=institution_id,
        user_id=user_id,
        department_id=department_id,
        client_id=client_id,
        status_code=status_code,
        channel_id=channel_id,
        activity_type=activity_type,
        current_user=current_user,
        filter_by_permissions=filter_by_permissions,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/queue/pending",
    response_model=List[NotificationOut],
    summary="Fetch pending notifications ready for dispatch (QUEUED / RETRYING)",
)
def pending_queue(limit: int = Query(100, ge=1, le=1000), db: Session = Depends(get_db)):
    return services.get_pending_queue(db, limit)


@router.get(
    "/{notification_id}",
    response_model=NotificationOut,
    summary="Get a notification by ID",
)
def get_notification(notification_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.get_notification(db, notification_id)


@router.patch(
    "/{notification_id}/status",
    response_model=NotificationOut,
    summary="Update notification delivery status",
)
def update_status(
    notification_id: uuid.UUID,
    payload: NotificationStatusUpdate,
    db: Session = Depends(get_db),
):
    return services.update_notification_status(db, notification_id, payload)


@router.post(
    "/{notification_id}/read",
    response_model=NotificationOut,
    summary="Mark an in-app notification as read",
)
def mark_read(notification_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.mark_read(db, notification_id)


@router.post(
    "/mark-all-read",
    summary="Mark all active notifications as read",
)
def mark_all_read(
    institution_id: Optional[uuid.UUID] = Query(None),
    user_id: Optional[uuid.UUID] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    is_admin = bool(
        getattr(current_user, "is_admin", False)
        or getattr(current_user, "username", "") in ("admin", "superuser")
    )
    # Non-admin users can ONLY mark their own notifications as read
    target_uid = user_id if (is_admin and user_id) else current_user.id
    target_inst = institution_id or current_user.institution_id
    updated = services.mark_all_read(db, target_inst, target_uid)
    return {"status": "success", "updated_count": updated}


# â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Delivery Logs â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

@router.post(
    "/{notification_id}/logs",
    response_model=NotificationLogOut,
    status_code=status.HTTP_201_CREATED,
    summary="Record a delivery attempt (sent by the dispatcher worker)",
)
def record_attempt(
    notification_id: uuid.UUID,
    payload: NotificationLogCreate,
    db: Session = Depends(get_db),
):
    payload.notification_id = notification_id
    return services.record_delivery_attempt(db, payload)


@router.get(
    "/{notification_id}/logs",
    response_model=List[NotificationLogOut],
    summary="List all delivery attempts for a notification",
)
def list_logs(notification_id: uuid.UUID, db: Session = Depends(get_db)):
    return services.list_delivery_logs(db, notification_id)


@router.post(
    "/send-direct",
    response_model=NotificationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Direct dispatch an instant SMS/Email/Push alert with live simulated delivery",
)
def send_direct_notification(payload: NotificationCreate, db: Session = Depends(get_db)):
    return services.send_direct(db, payload)


@router.post(
    "/seed-defaults",
    summary="Seed default banking channels and SMS/Email notification templates",
)
def seed_default_notifications(institution_id: Optional[uuid.UUID] = Query(None), db: Session = Depends(get_db)):
    return services.seed_default_channels_and_templates(db, institution_id)


@router.post(
    "/test-smtp",
    summary="Send a live test email to verify SMTP configuration",
)
def test_smtp_configuration(
    recipient: Optional[str] = Query(None, description="Recipient email (defaults to configured SMTP_EMAIL)"),
):
    from app.notifications.email_service import send_email
    from app.config.config import settings

    target = recipient or settings.SMTP_EMAIL
    if not target:
        return {"success": False, "error": "No recipient or SMTP_EMAIL configured"}

    ok = send_email(
        to_email=target,
        subject="DOEZ CBS — SMTP Verification Test",
        body_text=f"This is a test email from DOEZ Core Banking System to verify SMTP credentials.\nSMTP Server: {settings.SMTP_HOST}:{settings.SMTP_PORT}\nFrom: {settings.SMTP_EMAIL}",
        body_html=f"""
        <div style="font-family: sans-serif; padding: 20px; background: #0b0f19; color: #fff; border-radius: 12px;">
            <h2 style="color: #818cf8; margin-top: 0;">DOEZ CBS SMTP Test</h2>
            <p>Your Gmail SMTP application credentials have been successfully configured and verified.</p>
            <ul>
                <li><strong>Host:</strong> {settings.SMTP_HOST}</li>
                <li><strong>Port:</strong> {settings.SMTP_PORT} (SSL)</li>
                <li><strong>Sender:</strong> {settings.SMTP_EMAIL}</li>
            </ul>
            <p style="color: #10b981; font-weight: bold;">Status: 200 OK — Operational</p>
        </div>
        """,
    )
    return {
        "success": ok,
        "recipient": target,
        "message": f"Test email successfully dispatched to {target}" if ok else "Failed to dispatch email. Check server logs.",
    }

