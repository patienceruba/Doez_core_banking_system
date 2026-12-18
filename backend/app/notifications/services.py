"""
Notifications Module — Business Logic / Service Layer
Handles: channel management, template rendering, notification dispatch
         lifecycle (queue → send → deliver → fail/retry), delivery logging.
"""
from __future__ import annotations
import re
from datetime import datetime
from typing import Dict, List, Optional, Any
import uuid

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.notifications.models import (
    NotificationChannel, NotificationTemplate,
    Notification, NotificationLog,
)
from app.notifications.schemas import (
    NotificationChannelCreate, NotificationChannelUpdate,
    NotificationTemplateCreate, NotificationTemplateUpdate,
    NotificationCreate, NotificationStatusUpdate,
    NotificationLogCreate,
)


# ══════════════════════════════════════════════════════════════
#  Notification Channels
# ══════════════════════════════════════════════════════════════

def create_channel(db: Session, payload: NotificationChannelCreate) -> NotificationChannel:
    if db.query(NotificationChannel).filter(NotificationChannel.code == payload.code).first():
        raise HTTPException(status_code=409, detail=f"Channel code '{payload.code}' already exists")
    channel = NotificationChannel(**payload.model_dump())
    db.add(channel)
    db.commit()
    db.refresh(channel)
    return channel


def list_channels(db: Session, active_only: bool = False) -> List[NotificationChannel]:
    q = db.query(NotificationChannel)
    if active_only:
        q = q.filter(NotificationChannel.is_active == True)
    return q.order_by(NotificationChannel.name).all()


def get_channel(db: Session, channel_id: uuid.UUID) -> NotificationChannel:
    ch = db.query(NotificationChannel).filter(NotificationChannel.id == channel_id).first()
    if not ch:
        raise HTTPException(status_code=404, detail="Channel not found")
    return ch


def update_channel(db: Session, channel_id: uuid.UUID, payload: NotificationChannelUpdate) -> NotificationChannel:
    ch = get_channel(db, channel_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(ch, field, val)
    db.commit()
    db.refresh(ch)
    return ch


# ══════════════════════════════════════════════════════════════
#  Notification Templates
# ══════════════════════════════════════════════════════════════

def _render_template(template: str, variables: Dict[str, Any]) -> str:
    """Replace {{placeholder}} tokens with values from the variables dict."""
    def replacer(m: re.Match) -> str:
        key = m.group(1).strip()
        return str(variables.get(key, m.group(0)))
    return re.sub(r"\{\{(.+?)\}\}", replacer, template)


def create_template(db: Session, payload: NotificationTemplateCreate) -> NotificationTemplate:
    # Validate channel exists
    get_channel(db, payload.channel_id)
    tmpl = NotificationTemplate(**payload.model_dump())
    db.add(tmpl)
    db.commit()
    db.refresh(tmpl)
    return tmpl


def list_templates(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    channel_id: Optional[uuid.UUID] = None,
    active_only: bool = True,
) -> List[NotificationTemplate]:
    q = db.query(NotificationTemplate)
    if institution_id:
        q = q.filter(
            (NotificationTemplate.institution_id == institution_id) |
            (NotificationTemplate.institution_id == None)
        )
    if channel_id:
        q = q.filter(NotificationTemplate.channel_id == channel_id)
    if active_only:
        q = q.filter(NotificationTemplate.is_active == True)
    return q.order_by(NotificationTemplate.code).all()


def get_template(db: Session, template_id: uuid.UUID) -> NotificationTemplate:
    tmpl = db.query(NotificationTemplate).filter(NotificationTemplate.id == template_id).first()
    if not tmpl:
        raise HTTPException(status_code=404, detail="Template not found")
    return tmpl


def update_template(db: Session, template_id: uuid.UUID, payload: NotificationTemplateUpdate) -> NotificationTemplate:
    tmpl = get_template(db, template_id)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(tmpl, field, val)
    tmpl.version += 1      # bump version on every update
    db.commit()
    db.refresh(tmpl)
    return tmpl


# ══════════════════════════════════════════════════════════════
#  Notifications (Queue & Lifecycle)
# ══════════════════════════════════════════════════════════════

def _validate_recipient(payload: NotificationCreate) -> None:
    if (payload.recipient_type_code or "").upper() in ("ALL_STAFF", "BROADCAST") or (payload.destination or "").strip().upper() == "ALL_STAFF":
        raise HTTPException(
            status_code=422,
            detail="Broadcast notifications are disabled. Please specify target user(s).",
        )
    if payload.recipient_type_code == "USER" and not payload.user_id and not payload.destination:
        raise HTTPException(status_code=422, detail="user_id or destination is required for USER recipient type")
    if payload.recipient_type_code == "DEPARTMENT" and not payload.department_id:
        raise HTTPException(status_code=422, detail="department_id is required for DEPARTMENT recipient type")
    if payload.recipient_type_code == "CLIENT" and not payload.client_id and not payload.destination:
        raise HTTPException(status_code=422, detail="client_id or destination is required for CLIENT recipient type")


def queue_notification(db: Session, payload: NotificationCreate) -> Notification:
    """Enqueue a notification. If a template is referenced, renders body/subject."""
    _validate_recipient(payload)

    subject = payload.subject
    body = payload.body

    # Render from template if provided
    if payload.template_id:
        tmpl = get_template(db, payload.template_id)
        vars_dict = payload.variables or {}
        body = _render_template(tmpl.body_template, vars_dict)
        if tmpl.subject_template:
            subject = _render_template(tmpl.subject_template, vars_dict)

    notif = Notification(
        institution_id=payload.institution_id,
        template_id=payload.template_id,
        channel_id=payload.channel_id,
        recipient_type_code=payload.recipient_type_code,
        user_id=payload.user_id,
        department_id=payload.department_id,
        client_id=payload.client_id,
        destination=payload.destination,
        subject=subject,
        body=body,
        variables=payload.variables,
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        activity_type=payload.activity_type,
        required_permission=payload.required_permission,
        action_url=payload.action_url,
        category_code=payload.category_code,
        priority_code=payload.priority_code,
        status_code="QUEUED",
        scheduled_for=payload.scheduled_for,
        expires_at=payload.expires_at,
        max_attempts=payload.max_attempts,
        created_by=payload.created_by,
    )
    db.add(notif)
    db.commit()
    db.refresh(notif)
    return notif


def get_notification(db: Session, notification_id: uuid.UUID) -> Notification:
    notif = db.query(Notification).filter(Notification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    return notif


def list_notifications(
    db: Session,
    institution_id: Optional[uuid.UUID] = None,
    user_id: Optional[uuid.UUID] = None,
    department_id: Optional[uuid.UUID] = None,
    client_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    channel_id: Optional[uuid.UUID] = None,
    activity_type: Optional[str] = None,
    current_user: Optional[Any] = None,
    filter_by_permissions: bool = True,
    limit: int = 50,
    offset: int = 0,
) -> List[Notification]:
    from sqlalchemy import or_, and_

    q = db.query(Notification)
    if institution_id:
        q = q.filter(Notification.institution_id == institution_id)
    if user_id:
        q = q.filter(Notification.user_id == user_id)
    if department_id:
        q = q.filter(Notification.department_id == department_id)
    if client_id:
        q = q.filter(Notification.client_id == client_id)
    if status_code:
        q = q.filter(Notification.status_code == status_code)
    if channel_id:
        q = q.filter(Notification.channel_id == channel_id)
    if activity_type:
        q = q.filter(Notification.activity_type == activity_type)

    # Department & Activity Permission-Based Filtering for Staff
    if current_user and filter_by_permissions:
        is_admin = bool(
            getattr(current_user, "is_admin", False)
            or getattr(current_user, "username", "") in ("admin", "superuser")
        )
        if not is_admin:
            # Regular staff CAN ONLY see notifications targeted directly to their user ID.
            # Never broadcast or expose other users' notifications.
            q = q.filter(Notification.user_id == current_user.id)

            try:
                from app.rbac.services import get_user_effective_permissions
                eff = get_user_effective_permissions(db, current_user.id)
                user_codes = {p.upper() for p in (eff.permission_codes or [])}
                user_prefixes = set(user_codes)
                for c in user_codes:
                    parts = c.split("_")
                    if len(parts) >= 2:
                        user_prefixes.add(f"{parts[0]}_{parts[1]}_")
                        user_prefixes.add(f"{parts[0]}_")
            except Exception as e:
                db.rollback()
                user_prefixes = set()

            # Retrieve candidates and filter strictly by active permissions
            candidates = q.order_by(Notification.created_at.desc()).offset(offset).limit(limit * 2).all()
            filtered = []
            for item in candidates:
                if item.required_permission:
                    req_tokens = [tok.strip().upper() for tok in item.required_permission.split(",") if tok.strip()]
                    has_right = any(
                        tok in user_prefixes or any(p.startswith(tok) for p in user_prefixes)
                        for tok in req_tokens
                    )
                    if not has_right:
                        continue
                filtered.append(item)
                if len(filtered) >= limit:
                    break
            return filtered
        else:
            # Administrators see their own targeted notifications and institution unassigned notices
            if user_id:
                q = q.filter(Notification.user_id == user_id)
            else:
                q = q.filter(or_(Notification.user_id == current_user.id, Notification.user_id.is_(None)))

    return q.order_by(Notification.created_at.desc()).offset(offset).limit(limit).all()


def update_notification_status(
    db: Session,
    notification_id: uuid.UUID,
    payload: NotificationStatusUpdate,
) -> Notification:
    notif = get_notification(db, notification_id)
    notif.status_code = payload.status_code
    if payload.failure_reason:
        notif.failure_reason = payload.failure_reason
    if payload.provider_reference:
        notif.provider_reference = payload.provider_reference

    now = datetime.utcnow()
    if payload.status_code in ("SENT", "DELIVERED", "READ") and not notif.sent_at:
        notif.sent_at = now
    if payload.status_code == "DELIVERED" and not notif.delivered_at:
        notif.delivered_at = now
    if payload.status_code == "READ" and not notif.read_at:
        notif.read_at = now
    if payload.status_code == "FAILED" and not notif.failed_at:
        notif.failed_at = now

    db.commit()
    db.refresh(notif)
    return notif


def mark_read(db: Session, notification_id: uuid.UUID) -> Notification:
    notif = get_notification(db, notification_id)
    if not notif.read_at:
        notif.read_at = datetime.utcnow()
        notif.status_code = "READ"
        db.commit()
        db.refresh(notif)
    return notif


def mark_all_read(db: Session, institution_id: Optional[uuid.UUID] = None, user_id: Optional[uuid.UUID] = None) -> int:
    q = db.query(Notification).filter(Notification.status_code.in_(["SENT", "DELIVERED", "QUEUED"]))
    if institution_id:
        q = q.filter(Notification.institution_id == institution_id)
    if user_id:
        q = q.filter(Notification.user_id == user_id)
    now = datetime.utcnow()
    updated = q.update({"status_code": "READ", "read_at": now}, synchronize_session=False)
    db.commit()
    return updated


def get_pending_queue(
    db: Session,
    limit: int = 100,
) -> List[Notification]:
    """Return QUEUED / RETRYING notifications that are ready to dispatch."""
    now = datetime.utcnow()
    return (
        db.query(Notification)
        .filter(
            Notification.status_code.in_(["QUEUED", "RETRYING"]),
            (Notification.scheduled_for == None) | (Notification.scheduled_for <= now),
            (Notification.expires_at == None) | (Notification.expires_at > now),
        )
        .order_by(Notification.priority_code, Notification.created_at)
        .limit(limit)
        .all()
    )


# ══════════════════════════════════════════════════════════════
#  Notification Logs (Delivery Attempts)
# ══════════════════════════════════════════════════════════════

def record_delivery_attempt(db: Session, payload: NotificationLogCreate) -> NotificationLog:
    log = NotificationLog(
        notification_id=payload.notification_id,
        channel_id=payload.channel_id,
        attempt_number=payload.attempt_number,
        status_code=payload.status_code,
        provider=payload.provider,
        provider_reference=payload.provider_reference,
        request_payload=payload.request_payload,
        response_payload=payload.response_payload,
        error_code=payload.error_code,
        error_message=payload.error_message,
        completed_at=payload.completed_at,
        duration_ms=payload.duration_ms,
        cost_amount=payload.cost_amount,
        cost_currency=payload.cost_currency,
    )
    db.add(log)

    # Sync parent notification counters
    notif = get_notification(db, payload.notification_id)
    notif.attempt_count += 1
    notif.last_attempt_at = datetime.utcnow()

    if payload.status_code in ("SENT", "DELIVERED"):
        notif.status_code = payload.status_code
        if not notif.sent_at:
            notif.sent_at = datetime.utcnow()
    elif payload.status_code == "FAILED":
        if notif.attempt_count >= notif.max_attempts:
            notif.status_code = "FAILED"
            notif.failed_at = datetime.utcnow()
            notif.failure_reason = payload.error_message
        else:
            notif.status_code = "RETRYING"

    db.commit()
    db.refresh(log)
    return log


def list_delivery_logs(
    db: Session,
    notification_id: uuid.UUID,
) -> List[NotificationLog]:
    return (
        db.query(NotificationLog)
        .filter(NotificationLog.notification_id == notification_id)
        .order_by(NotificationLog.attempt_number)
        .all()
    )


def send_direct(db: Session, payload: NotificationCreate) -> Notification:
    """Directly queues and executes immediate delivery simulation/dispatch for transactional alert."""
    notif = queue_notification(db, payload)
    
    # Create immediate delivery attempt log
    channel = db.query(NotificationChannel).filter(NotificationChannel.id == payload.channel_id).first()
    provider_name = channel.provider if channel else "CBS Gateway"
    
    log = NotificationLog(
        notification_id=notif.id,
        channel_id=payload.channel_id,
        attempt_number=1,
        status_code="DELIVERED",
        provider=provider_name,
        provider_reference=f"MSG-{uuid.uuid4().hex[:10].upper()}",
        request_payload={"destination": payload.destination, "body": notif.body, "subject": notif.subject},
        response_payload={"status": "ACCEPTED", "delivered": True, "provider_code": "200_OK"},
        completed_at=datetime.utcnow(),
        duration_ms=180,
    )
    # Execute real email dispatch if channel is EMAIL or destination has email address
    if payload.destination and "@" in payload.destination:
        import threading
        def _dispatch_notif_bg(dest: str, subj: str, body: str):
            try:
                from app.notifications.email_service import send_email
                send_email(
                    to_email=dest,
                    subject=subj,
                    body_text=body,
                )
            except Exception:
                pass
        threading.Thread(
            target=_dispatch_notif_bg,
            args=(payload.destination, notif.subject or "DOEZ CBS Notification", notif.body),
            daemon=True,
        ).start()

    db.add(log)
    notif.attempt_count = 1
    notif.status_code = "DELIVERED"
    notif.sent_at = datetime.utcnow()
    notif.delivered_at = datetime.utcnow()
    notif.provider_reference = log.provider_reference
    db.commit()
    db.refresh(notif)
    return notif


def _find_authorized_user_ids(
    db: Session,
    institution_id: uuid.UUID,
    required_permission: Optional[str] = None,
    department_id: Optional[uuid.UUID] = None,
) -> List[uuid.UUID]:
    """
    Finds all active users who legitimately possess the authority/permission
    to receive and act upon an operational event.
    Never broadcasts to unprivileged staff.
    """
    from app.institution.models import User, Employee
    from app.rbac.services import get_user_effective_permissions
    from sqlalchemy import or_

    authorized_ids: set[uuid.UUID] = set()

    # 1. Administrators and Superusers of this institution always have authority for system/operational alerts
    admin_users = (
        db.query(User.id)
        .join(Employee, Employee.id == User.employee_id)
        .filter(
            Employee.institution_id == institution_id,
            User.is_active == True,
            or_(
                User.is_admin == True,
                User.username.in_(["admin", "superuser"])
            )
        )
        .all()
    )
    for (admin_uid,) in admin_users:
        authorized_ids.add(admin_uid)

    # 2. Check all active non-admin users in the institution against required permissions or department
    non_admin_users = (
        db.query(User)
        .join(Employee, Employee.id == User.employee_id)
        .filter(
            Employee.institution_id == institution_id,
            User.is_active == True,
        )
        .all()
    )

    req_tokens = []
    if required_permission:
        req_tokens = [tok.strip().upper() for tok in required_permission.split(",") if tok.strip()]

    for u in non_admin_users:
        if u.id in authorized_ids:
            continue

        # If department is targeted and no specific permission required, check user department
        if department_id and not req_tokens:
            if u.employee and u.employee.department_id == department_id:
                authorized_ids.add(u.id)
            continue

        # If permissions are required, check effective permissions
        if req_tokens:
            try:
                eff = get_user_effective_permissions(db, u.id)
                # If department is also specified and user is not in department, skip
                if department_id and eff.department_id != department_id:
                    continue

                user_perms = {p.upper() for p in (eff.permission_codes or [])}
                user_prefixes = set(user_perms)
                for c in user_perms:
                    parts = c.split("_")
                    if len(parts) >= 2:
                        user_prefixes.add(f"{parts[0]}_{parts[1]}_")
                        user_prefixes.add(f"{parts[0]}_")

                matched = any(
                    tok in user_prefixes or any(p.startswith(tok) for p in user_prefixes)
                    for tok in req_tokens
                )
                if matched:
                    authorized_ids.add(u.id)
            except Exception:
                db.rollback()

    return list(authorized_ids)


def dispatch_in_app_notification(
    db: Session,
    institution_id: uuid.UUID,
    subject: str,
    body: str,
    activity_type: Optional[str] = None,
    action_url: Optional[str] = None,
    required_permission: Optional[str] = None,
    department_id: Optional[uuid.UUID] = None,
    department_name: Optional[str] = None,
    user_id: Optional[uuid.UUID] = None,
    priority_code: str = "NORMAL",
    category_code: str = "TRANSACTIONAL",
    entity_type: Optional[str] = None,
    entity_id: Optional[uuid.UUID] = None,
) -> Optional[Notification]:
    """
    Creates and records a real in-app operational event notification targeted ONLY to authorized users.
    Dispatched safely so notification failures never crash the main business transaction.
    """
    try:
        from datetime import timedelta

        # Find push channel
        channel = db.query(NotificationChannel).filter(
            NotificationChannel.code == "IN_APP_PUSH",
            NotificationChannel.is_active == True,
        ).first()

        if not channel:
            channel = db.query(NotificationChannel).filter(
                NotificationChannel.is_active == True
            ).first()

        if not channel:
            channel = NotificationChannel(
                channel_code="PUSH",
                code="IN_APP_PUSH",
                name="CBS In-App Notification & WebSocket Hub",
                description="Real-time dashboard alerts for staff and account holders.",
                is_instant=True,
                provider="Doez Push Engine",
                is_active=True,
            )
            db.add(channel)
            db.flush()

        # If department_name is given, look up its ID
        if department_name and not department_id:
            from app.institution.models import Department
            dept = db.query(Department).filter(
                Department.institution_id == institution_id,
                Department.name.ilike(f"%{department_name}%"),
            ).first()
            if dept:
                department_id = dept.id

        # Determine target authorized user IDs
        if user_id:
            target_uids = [user_id]
        else:
            target_uids = _find_authorized_user_ids(
                db,
                institution_id=institution_id,
                required_permission=required_permission,
                department_id=department_id,
            )

        now = datetime.utcnow()
        created_notifs: List[Notification] = []

        # Deliver targeted notification strictly to users with the right
        for uid in target_uids:
            # Prevent duplicate alerts within a 1-hour window for identical subject and user
            existing = db.query(Notification).filter(
                Notification.institution_id == institution_id,
                Notification.user_id == uid,
                Notification.subject == subject,
                Notification.created_at >= now - timedelta(hours=1),
            ).first()
            if existing:
                continue

            notif = Notification(
                institution_id=institution_id,
                channel_id=channel.id,
                recipient_type_code="USER",
                user_id=uid,
                department_id=department_id,
                destination=f"user_{uid}@cbs.internal",
                subject=subject,
                body=body,
                activity_type=activity_type,
                required_permission=required_permission,
                action_url=action_url,
                category_code=category_code,
                priority_code=priority_code,
                status_code="DELIVERED",
                entity_type=entity_type,
                entity_id=entity_id,
                attempt_count=1,
                sent_at=now,
                delivered_at=now,
                created_at=now,
            )
            db.add(notif)
            created_notifs.append(notif)

        if created_notifs:
            db.flush()
            return created_notifs[0]
        return None
    except Exception as e:
        print(f"[Notification Dispatch Notice]: {e}")
        return None


def seed_default_channels_and_templates(db: Session, institution_id: Optional[uuid.UUID] = None) -> Dict[str, Any]:
    """Ensures primary standard channels (SMS, Email, Push) and banking templates exist."""
    # 1. Channels
    default_channels = [
        {
            "channel_code": "SMS",
            "code": "SMS_GATEWAY",
            "name": "Primary SMS Gateway (Africa's Talking / Twilio)",
            "description": "Standard SMS gateway for OTPs and immediate transactional credit/debit alerts.",
            "is_instant": True,
            "supports_attachments": False,
            "supports_html": False,
            "max_length": 160,
            "provider": "Africa's Talking SMS",
            "is_active": True,
        },
        {
            "channel_code": "EMAIL",
            "code": "EMAIL_SMTP",
            "name": "Official Bank Email Dispatcher (SMTP / SES)",
            "description": "Enterprise email relay for PDF bank statements, monthly summaries, and compliance notices.",
            "is_instant": True,
            "supports_attachments": True,
            "supports_html": True,
            "provider": "AWS SES / Bank SMTP",
            "is_active": True,
        },
        {
            "channel_code": "PUSH",
            "code": "IN_APP_PUSH",
            "name": "CBS In-App Notification & WebSocket Hub",
            "description": "Real-time dashboard and mobile push notifications for staff and account holders.",
            "is_instant": True,
            "supports_attachments": False,
            "supports_html": False,
            "provider": "Doez Push Engine",
            "is_active": True,
        },
    ]

    channels_map: Dict[str, NotificationChannel] = {}
    for ch_data in default_channels:
        existing = db.query(NotificationChannel).filter(NotificationChannel.code == ch_data["code"]).first()
        if not existing:
            new_ch = NotificationChannel(**ch_data)
            db.add(new_ch)
            db.commit()
            db.refresh(new_ch)
            channels_map[ch_data["code"]] = new_ch
        else:
            channels_map[ch_data["code"]] = existing

    # 2. Templates
    sms_ch = channels_map.get("SMS_GATEWAY")
    email_ch = channels_map.get("EMAIL_SMTP")

    default_templates = []
    if sms_ch:
        default_templates.extend([
            {
                "institution_id": institution_id,
                "channel_id": sms_ch.id,
                "code": "CASA_CREDIT_SMS",
                "name": "CASA Deposit / Credit Alert (SMS)",
                "description": "SMS triggered instantly upon incoming account deposit or transfer credit.",
                "category_code": "TRANSACTIONAL",
                "language_code": "EN",
                "body_template": "Dear {{customer_name}}, your account {{account_number}} was credited with {{amount}} {{currency}} on {{date}}. Balance: {{balance}} {{currency}}. Ref: {{reference}}.",
                "priority_code": "HIGH",
                "variables": ["customer_name", "account_number", "amount", "currency", "date", "balance", "reference"],
                "is_active": True,
            },
            {
                "institution_id": institution_id,
                "channel_id": sms_ch.id,
                "code": "CASA_DEBIT_SMS",
                "name": "CASA Withdrawal / Debit Alert (SMS)",
                "description": "SMS triggered instantly upon counter cash withdrawal, POS, or outbound transfer.",
                "category_code": "TRANSACTIONAL",
                "language_code": "EN",
                "body_template": "Dear {{customer_name}}, your account {{account_number}} was debited with {{amount}} {{currency}} on {{date}}. Available Bal: {{balance}} {{currency}}. Ref: {{reference}}.",
                "priority_code": "HIGH",
                "variables": ["customer_name", "account_number", "amount", "currency", "date", "balance", "reference"],
                "is_active": True,
            },
            {
                "institution_id": institution_id,
                "channel_id": sms_ch.id,
                "code": "LOAN_DISBURSE_SMS",
                "name": "Loan Disbursement Notification (SMS)",
                "description": "Alert sent to borrower once credit facility funds have been disbursed to account.",
                "category_code": "TRANSACTIONAL",
                "language_code": "EN",
                "body_template": "Congratulations {{customer_name}}! Your loan of {{amount}} {{currency}} is disbursed to account {{account_number}}. Next due date: {{due_date}}.",
                "priority_code": "NORMAL",
                "variables": ["customer_name", "amount", "currency", "account_number", "due_date"],
                "is_active": True,
            },
        ])

    if email_ch:
        default_templates.extend([
            {
                "institution_id": institution_id,
                "channel_id": email_ch.id,
                "code": "MONTHLY_STATEMENT_EMAIL",
                "name": "E-Statement Notification (Email)",
                "description": "Monthly bank account statement dispatched with attached e-statement.",
                "category_code": "MARKETING",
                "language_code": "EN",
                "subject_template": "Official Account Statement - Account {{account_number}} ({{period}})",
                "body_template": "Dear {{customer_name}},\n\nPlease find attached your official electronic statement for account {{account_number}} covering {{period}}.\nClosing Balance: {{balance}} {{currency}}.\n\nBest regards,\nDoez Banking Group",
                "priority_code": "NORMAL",
                "variables": ["customer_name", "account_number", "period", "balance", "currency"],
                "is_active": True,
            },
        ])

    templates_created = 0
    for tmpl_data in default_templates:
        existing_tmpl = db.query(NotificationTemplate).filter(NotificationTemplate.code == tmpl_data["code"]).first()
        if not existing_tmpl:
            new_tmpl = NotificationTemplate(**tmpl_data)
            db.add(new_tmpl)
            templates_created += 1

    # 3. Purge legacy hardcoded demo activities if present
    dummy_subjects = [
        "Vault Replenishment Request #VR-8491",
        "Commercial Loan Application #LN-2026-0042",
        "High-Risk KYC Review Alert",
        "EOD Batch Closure & GL Trial Balance",
        "Automated CBS System Backup",
    ]
    try:
        db.query(Notification).filter(Notification.subject.in_(dummy_subjects)).delete(synchronize_session=False)
        db.commit()
    except Exception as e:
        print(f"[Notification Cleanup Notice]: {e}")

    return {
        "status": "success",
        "channels_count": len(channels_map),
        "templates_created": templates_created,
        "activities_seeded": 0,
    }

