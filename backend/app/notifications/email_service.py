"""
SMTP Email Dispatch Service for DOEZ Core Banking System
Supports: Gmail SMTP with SSL (Port 465) and STARTTLS (Port 587)
Handles OTP passcode delivery and security alerts.
"""
from __future__ import annotations

import logging
import smtplib
import socket
import ssl
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional
from datetime import datetime

from app.config.config import settings

logger = logging.getLogger("cbs.email_service")


def send_email(
    to_email: str,
    subject: str,
    body_text: str,
    body_html: Optional[str] = None,
) -> bool:
    """
    Sends an email using configured SMTP settings.
    Automatically handles app passwords (stripping spaces) and SSL/TLS negotiation.
    """
    host = (settings.SMTP_HOST or "smtp.gmail.com").strip()
    port = int(settings.SMTP_PORT or 465)
    sender_email = (settings.SMTP_EMAIL or "").strip()
    # Google app passwords can contain whitespace e.g. "ehnm jumt kqwc okyd"
    password = (settings.SMTP_PASSWORD or "").replace(" ", "").strip()
    from_name = settings.SMTP_FROM_NAME or "DOEZ CBS Security"
    use_ssl = bool(settings.SMTP_USE_SSL or port == 465)

    if not sender_email or not password:
        logger.warning("[SMTP] Missing SMTP credentials (SMTP_EMAIL or SMTP_PASSWORD). Email dispatch skipped.")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = Header(subject, "utf-8")
    msg["From"] = f"{from_name} <{sender_email}>"
    msg["To"] = to_email

    # Plain text version
    msg.attach(MIMEText(body_text, "plain", "utf-8"))

    # HTML version (if provided)
    if body_html:
        msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        context = ssl.create_default_context()
        if use_ssl:
            # Port 465: Direct SSL
            with smtplib.SMTP_SSL(host, port, context=context, timeout=6) as server:
                server.login(sender_email, password)
                server.sendmail(sender_email, [to_email], msg.as_string())
        else:
            # Port 587: STARTTLS
            with smtplib.SMTP(host, port, timeout=6) as server:
                server.ehlo()
                server.starttls(context=context)
                server.ehlo()
                server.login(sender_email, password)
                server.sendmail(sender_email, [to_email], msg.as_string())

        logger.info(f"[SMTP] Successfully dispatched email to {to_email} (Subject: {subject})")
        return True

    except socket.gaierror as exc:
        logger.warning(
            f"[SMTP] DNS lookup failed for host '{host}' ([Errno 11001] getaddrinfo failed). "
            f"Unable to reach email server for {to_email}. Ensure internet/DNS is connected, "
            "or use the OTP printed to the backend terminal console."
        )
        return False
    except (socket.timeout, TimeoutError) as exc:
        logger.warning(
            f"[SMTP] Connection timed out connecting to {host}:{port} for {to_email}. "
            "Check internet connection or firewall rules."
        )
        return False
    except Exception as exc:
        logger.error(f"[SMTP] Failed to send email to {to_email}: {exc}", exc_info=True)
        return False


def send_otp_email(
    to_email: str,
    username: str,
    otp_code: str,
    purpose: str = "LOGIN",
) -> bool:
    """
    Formats and dispatches a branded OTP verification email for staff login/operations.
    """
    subject = f"[{otp_code}] DOEZ CBS - Your One-Time Passcode for {purpose.title()}"
    
    # Formatted code with spacing for readability
    display_code = f"{otp_code[:3]} {otp_code[3:]}" if len(otp_code) == 6 else otp_code

    plain_text = f"""
DOEZ CORE BANKING SYSTEM — SECURITY PASSCODE
--------------------------------------------------
Hello {username},

Your One-Time Passcode (OTP) for {purpose.upper()} is:

    {otp_code}

This passcode is valid for 5 minutes.

SECURITY ADVISORY:
- Do not disclose this code to anyone.
- DOEZ Banking personnel will never ask for your verification code.
- If you did not request this code, contact your CBS System Administrator immediately.

DOEZ Core Banking System Engine
"""

    html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>DOEZ CBS Security Verification</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0f19; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #e2e8f0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0b0f19; padding: 32px 16px;">
        <tr>
            <td align="center">
                <table width="100%" max-width="520" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #111827; border: 1px solid #1f2937; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);">
                    <!-- Header -->
                    <tr>
                        <td style="padding: 24px 28px; background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-bottom: 1px solid #3730a3;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                                <tr>
                                    <td>
                                        <h1 style="margin: 0; font-size: 18px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">
                                            DOEZ CBS
                                        </h1>
                                        <p style="margin: 4px 0 0; font-size: 11px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">
                                            High Assurance Security Gateway
                                        </p>
                                    </td>
                                    <td align="right">
                                        <span style="display: inline-block; padding: 4px 10px; background-color: rgba(99, 102, 241, 0.2); border: 1px solid rgba(129, 140, 248, 0.3); border-radius: 9999px; font-size: 10px; font-weight: 700; color: #c7d2fe; text-transform: uppercase;">
                                            Live Verification
                                        </span>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Body Content -->
                    <tr>
                        <td style="padding: 32px 28px;">
                            <p style="margin: 0 0 12px; font-size: 14px; color: #94a3b8;">
                                Hello <strong style="color: #f8fafc;">{username}</strong>,
                            </p>
                            <p style="margin: 0 0 24px; font-size: 13px; color: #cbd5e1; line-height: 1.6;">
                                A request was made to authenticate your session on the Core Banking System Terminal for <strong>{purpose.upper()}</strong>. Use the authorization passcode below:
                            </p>

                            <!-- Passcode Box -->
                            <div style="background-color: #030712; border: 1px solid #374151; border-radius: 12px; padding: 24px 16px; text-align: center; margin: 0 0 24px;">
                                <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 2px; color: #818cf8; font-weight: 700; margin-bottom: 8px;">
                                    One-Time Passcode (OTP)
                                </div>
                                <div style="font-family: 'SF Mono', Monaco, Consolas, monospace; font-size: 36px; font-weight: 800; letter-spacing: 10px; color: #ffffff; text-shadow: 0 0 20px rgba(99, 102, 241, 0.5);">
                                    {otp_code}
                                </div>
                                <div style="font-size: 11px; color: #64748b; margin-top: 10px;">
                                    ⏱ Valid for <strong>5 minutes</strong>
                                </div>
                            </div>

                            <!-- Security Checklist -->
                            <div style="background-color: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 10px; padding: 14px 16px; margin: 0 0 20px;">
                                <table cellpadding="0" cellspacing="0">
                                    <tr>
                                        <td valign="top" style="padding-right: 10px; font-size: 14px;">⚠️</td>
                                        <td style="font-size: 11px; color: #fca5a5; line-height: 1.5;">
                                            <strong>Security Warning:</strong> Never share this code with anyone. DOEZ staff or administrators will never ask for your verification code.
                                        </td>
                                    </tr>
                                </table>
                            </div>

                            <p style="margin: 0; font-size: 11px; color: #64748b; line-height: 1.5;">
                                If you did not initiate this authentication request, please report it immediately to your Internal Audit & InfoSec team.
                            </p>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="padding: 16px 28px; background-color: #0b0f19; border-top: 1px solid #1f2937; text-align: center;">
                            <p style="margin: 0; font-size: 10px; color: #475569;">
                                DOEZ Core Banking System Engine · Automated Security Notification
                            </p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
"""

    return send_email(
        to_email=to_email,
        subject=subject,
        body_text=plain_text,
        body_html=html_content,
    )


def send_transaction_alert_email(
    to_email: str,
    client_name: str,
    alert_type: str,
    amount: any,
    currency: str = "RWF",
    account_number: str = "",
    available_balance: Optional[any] = None,
    reference: str = "",
    narrative: str = "",
    channel: str = "DOEZ Core Banking",
    transaction_time: Optional[any] = None,
) -> bool:
    """
    Sends an instant transaction notice (Credit or Debit Alert) to client email.
    """
    from datetime import datetime
    is_credit = "CREDIT" in alert_type.upper() or "DEPOSIT" in alert_type.upper()
    badge_label = "CREDIT ALERT" if is_credit else "DEBIT ALERT"
    badge_color = "#10b981" if is_credit else "#ef4444"
    badge_bg = "rgba(16, 185, 129, 0.15)" if is_credit else "rgba(239, 68, 68, 0.15)"
    badge_border = "rgba(16, 185, 129, 0.3)" if is_credit else "rgba(239, 68, 68, 0.3)"
    sign_prefix = "+" if is_credit else "-"

    try:
        amt_num = float(amount)
        formatted_amount = f"{amt_num:,.2f}" if (amt_num % 1 != 0) else f"{amt_num:,.0f}"
    except Exception:
        formatted_amount = str(amount)

    balance_row_html = ""
    balance_text = ""
    if available_balance is not None:
        try:
            bal_num = float(available_balance)
            fmt_bal = f"{bal_num:,.2f} {currency}" if (bal_num % 1 != 0) else f"{bal_num:,.0f} {currency}"
            balance_text = f"\nAvailable Balance: {fmt_bal}"
            balance_row_html = f"""
            <tr>
                <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Available Balance</td>
                <td align="right" style="padding: 10px 0; color: #38bdf8; font-size: 13px; font-weight: 700; border-bottom: 1px solid #1e293b;">{fmt_bal}</td>
            </tr>
            """
        except Exception:
            pass

    tx_time = transaction_time or datetime.utcnow()
    if hasattr(tx_time, "strftime"):
        formatted_date = tx_time.strftime("%d %b %Y, %H:%M:%S UTC")
    else:
        formatted_date = str(tx_time)

    acc_clean = str(account_number or "").strip()
    if len(acc_clean) >= 8:
        masked_account = f"{acc_clean[:4]}••••{acc_clean[-4:]}"
    else:
        masked_account = acc_clean or "CBS Account"

    subject = f"[{badge_label}] {sign_prefix}{formatted_amount} {currency} on Acc {masked_account}"

    plain_text = f"""DOEZ BANKING TRANSACTION ALERT — {badge_label}
--------------------------------------------------
Dear {client_name},

A {badge_label.lower()} transaction has occurred on your account.

Transaction Details:
- Account Number: {masked_account}
- Amount: {sign_prefix}{formatted_amount} {currency}
- Description: {narrative or 'Financial Transaction'}
- Reference: {reference or 'N/A'}
- Channel: {channel}
- Date & Time: {formatted_date}{balance_text}

SECURITY ADVISORY:
If you did not authorize this transaction, please immediately contact DOEZ Banking customer care or visit your branch.

DOEZ Core Banking System
"""

    html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>{badge_label}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0f19; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #e2e8f0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0b0f19; padding: 32px 16px;">
        <tr>
            <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 520px; background-color: #111827; border: 1px solid #1f2937; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                    <!-- Header -->
                    <tr>
                        <td style="padding: 24px; background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-bottom: 1px solid #3730a3;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                                <tr>
                                    <td>
                                        <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">DOEZ CBS</h1>
                                        <p style="margin: 4px 0 0; font-size: 11px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">Transaction Notice</p>
                                    </td>
                                    <td align="right">
                                        <span style="display: inline-block; padding: 5px 12px; background-color: {badge_bg}; border: 1px solid {badge_border}; border-radius: 9999px; font-size: 11px; font-weight: 800; color: {badge_color}; letter-spacing: 0.5px;">
                                            {badge_label}
                                        </span>
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                        <td style="padding: 28px 24px;">
                            <p style="margin: 0 0 16px; font-size: 14px; color: #94a3b8;">Dear <strong style="color: #ffffff;">{client_name}</strong>,</p>

                            <!-- Big Amount Highlight Card -->
                            <div style="background-color: #030712; border: 1px solid #1e293b; border-radius: 12px; padding: 22px; text-align: center; margin-bottom: 24px;">
                                <p style="margin: 0 0 6px; font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">Transaction Amount</p>
                                <div style="font-size: 32px; font-weight: 800; color: {badge_color}; letter-spacing: -0.5px;">
                                    {sign_prefix}{formatted_amount} <span style="font-size: 18px; color: #94a3b8; font-weight: 600;">{currency}</span>
                                </div>
                            </div>

                            <!-- Details Table -->
                            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Account Number</td>
                                    <td align="right" style="padding: 10px 0; color: #ffffff; font-size: 13px; font-weight: 600; font-family: monospace; border-bottom: 1px solid #1e293b;">{masked_account}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Description / Narrative</td>
                                    <td align="right" style="padding: 10px 0; color: #ffffff; font-size: 13px; font-weight: 600; border-bottom: 1px solid #1e293b;">{narrative or 'Core Banking Operation'}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Transaction Reference</td>
                                    <td align="right" style="padding: 10px 0; color: #94a3b8; font-size: 12px; font-family: monospace; border-bottom: 1px solid #1e293b;">{reference or 'N/A'}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Channel / Source</td>
                                    <td align="right" style="padding: 10px 0; color: #e2e8f0; font-size: 13px; border-bottom: 1px solid #1e293b;">{channel}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Date &amp; Time</td>
                                    <td align="right" style="padding: 10px 0; color: #94a3b8; font-size: 12px; border-bottom: 1px solid #1e293b;">{formatted_date}</td>
                                </tr>
                                {balance_row_html}
                            </table>

                            <!-- Security Alert Footer -->
                            <div style="background-color: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.2); border-radius: 8px; padding: 12px 14px; font-size: 11px; color: #fde68a; line-height: 1.4;">
                                <strong>⚠️ Security Reminder:</strong> If you did not recognize or authorize this transaction, please immediately report it to your branch or contact support.
                            </div>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="padding: 16px 24px; background-color: #0b0f19; border-top: 1px solid #1e293b; text-align: center; font-size: 11px; color: #64748b;">
                            DOEZ Core Banking System · Automated Transaction Alert Engine
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
"""
    return send_email(
        to_email=to_email,
        subject=subject,
        body_text=plain_text,
        body_html=html_content,
    )


def dispatch_transaction_email_notice_async(
    to_email: str,
    client_name: str,
    alert_type: str,
    amount: any,
    currency: str = "RWF",
    account_number: str = "",
    available_balance: Optional[any] = None,
    reference: str = "",
    narrative: str = "",
    channel: str = "DOEZ Core Banking",
    transaction_time: Optional[any] = None,
):
    """
    Fires transaction email notice asynchronously in a background thread.
    """
    if not to_email or "@" not in to_email:
        return
    import threading
    t = threading.Thread(
        target=send_transaction_alert_email,
        kwargs={
            "to_email": to_email,
            "client_name": client_name,
            "alert_type": alert_type,
            "amount": amount,
            "currency": currency,
            "account_number": account_number,
            "available_balance": available_balance,
            "reference": reference,
            "narrative": narrative,
            "channel": channel,
            "transaction_time": transaction_time,
        },
        daemon=True,
    )
    t.start()


def send_welcome_credentials_email(
    to_email: str,
    full_name: str,
    username: str,
    password: str,
    institution_name: str = "DOEZ Core Banking System",
) -> bool:
    """
    Sends auto-generated staff login credentials (username & temporary password)
    to the newly created user's email address.
    """
    subject = f"{institution_name} - Your New Staff Account Credentials"
    plain_text = (
        f"{institution_name.upper()} - STAFF ACCOUNT CREDENTIALS\n"
        f"--------------------------------------------------\n"
        f"Hello {full_name},\n\n"
        f"Your staff operator account has been created.\n\n"
        f"  Username:           {username}\n"
        f"  Temporary Password: {password}\n\n"
        f"SECURITY NOTICE:\n"
        f"- Please sign in and change your password immediately after your first login.\n"
        f"- Do not share your credentials with anyone.\n"
    )

    body_html = f"""
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #222c54; color: #ffffff; padding: 20px 24px;">
        <div style="font-size: 11px; letter-spacing: 1px; text-transform: uppercase; opacity: 0.8;">{institution_name}</div>
        <h2 style="margin: 6px 0 0; font-size: 18px;">Your Staff Account Is Ready</h2>
      </div>
      <div style="padding: 24px; background: #ffffff; color: #0f172a; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>{full_name}</strong>,</p>
        <p>An administrator has created your staff account. Use the credentials below to sign in:</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 18px 0;">
          <div style="margin-bottom: 10px;">
            <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700;">Username</span><br/>
            <code style="font-size: 16px; font-weight: 700; color: #1d4ed8;">{username}</code>
          </div>
          <div>
            <span style="font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700;">Temporary Password</span><br/>
            <code style="font-size: 16px; font-weight: 700; color: #0f172a;">{password}</code>
          </div>
        </div>
        <p style="font-size: 12px; color: #475569; margin-bottom: 0;">
          <strong>Security Notice:</strong> Please change your password after your first login and never disclose it to anyone.
        </p>
      </div>
    </div>
    """

    try:
        print(f"[DOEZ CBS USER ONBOARD] Credentials generated for '{username}' -> emailing {to_email}", flush=True)
    except Exception:
        pass

    return send_email(
        to_email=to_email,
        subject=subject,
        body_text=plain_text,
        body_html=body_html,
    )


def dispatch_welcome_credentials_email_async(
    to_email: str,
    full_name: str,
    username: str,
    password: str,
    institution_name: str = "DOEZ Core Banking System",
) -> None:
    """Dispatches welcome credentials email in a non-blocking daemon thread."""
    if not to_email or "@" not in to_email:
        return
    import threading
    t = threading.Thread(
        target=send_welcome_credentials_email,
        kwargs={
            "to_email": to_email,
            "full_name": full_name,
            "username": username,
            "password": password,
            "institution_name": institution_name,
        },
        daemon=True,
        name=f"cbs-welcome-email-{username}",
    )
    t.start()


def send_password_reset_link_email(
    to_email: str,
    full_name: str,
    username: str,
    reset_link: str,
    expires_in_minutes: int = 30,
    institution_name: str = "DOEZ Core Banking System",
) -> bool:
    """
    Sends a time-limited, single-use password reset link to the staff member's email.
    """
    subject = f"{institution_name} - Password Reset Request"
    plain_text = (
        f"{institution_name.upper()} - PASSWORD RESET REQUEST\n"
        f"--------------------------------------------------\n"
        f"Hello {full_name} (@{username}),\n\n"
        f"A password reset was requested for your staff account.\n"
        f"Open the link below to set a new password (valid for {expires_in_minutes} minutes):\n\n"
        f"  {reset_link}\n\n"
        f"If you did not request this reset, you can safely ignore this email.\n"
    )

    body_html = f"""
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #222c54; color: #ffffff; padding: 20px 24px;">
        <div style="font-size: 11px; letter-spacing: 1px; text-transform: uppercase; opacity: 0.8;">{institution_name}</div>
        <h2 style="margin: 6px 0 0; font-size: 18px;">Password Reset Request</h2>
      </div>
      <div style="padding: 24px; background: #ffffff; color: #0f172a; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>{full_name}</strong> (<code>@{username}</code>),</p>
        <p>Click the button below to choose a new password for your account. This secure link expires in <strong>{expires_in_minutes} minutes</strong> and can only be used once.</p>
        <div style="text-align: center; margin: 24px 0;">
          <a href="{reset_link}" style="display: inline-block; background: #1d4ed8; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 28px; border-radius: 8px; font-size: 14px;">
            Reset My Password
          </a>
        </div>
        <p style="font-size: 12px; color: #64748b; word-break: break-all;">
          Or copy and paste this URL into your browser:<br/>
          <a href="{reset_link}" style="color: #1d4ed8;">{reset_link}</a>
        </p>
        <p style="font-size: 12px; color: #475569; margin-bottom: 0;">
          If you did not request a password reset, please ignore this email or contact your system administrator.
        </p>
      </div>
    </div>
    """

    try:
        print(f"[DOEZ CBS PASSWORD RESET] Sending reset link for '{username}' -> {to_email}", flush=True)
    except Exception:
        pass

    return send_email(
        to_email=to_email,
        subject=subject,
        body_text=plain_text,
        body_html=body_html,
    )



