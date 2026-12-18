import os
import smtplib
import socket
import ssl
import logging
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional
from datetime import datetime

logger = logging.getLogger("momo_email")

SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", 465))
SMTP_EMAIL = os.getenv("SMTP_EMAIL", "doezsolution@gmail.com").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "ehnm jumt kqwc okyd").replace(" ", "").strip()
SMTP_USE_SSL = os.getenv("SMTP_USE_SSL", "true").lower() in ("true", "1", "yes")
SMTP_FROM_NAME = os.getenv("SMTP_FROM_NAME", "DOEZ CBS Mobile Security")


def send_email(
    to_email: str,
    subject: str,
    body_text: str,
    body_html: Optional[str] = None,
) -> bool:
    """Dispatches email via configured Gmail SMTP SSL/TLS."""
    if not to_email or "@" not in to_email:
        logger.warning(f"[EMAIL] Invalid destination email: '{to_email}'")
        return False

    if not SMTP_EMAIL or not SMTP_PASSWORD:
        logger.warning("[EMAIL] Missing SMTP credentials. Email dispatch skipped.")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = Header(subject, "utf-8")
    msg["From"] = f"{SMTP_FROM_NAME} <{SMTP_EMAIL}>"
    msg["To"] = to_email

    msg.attach(MIMEText(body_text, "plain", "utf-8"))
    if body_html:
        msg.attach(MIMEText(body_html, "html", "utf-8"))

    try:
        context = ssl.create_default_context()
        if SMTP_USE_SSL or SMTP_PORT == 465:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, context=context, timeout=8) as server:
                server.login(SMTP_EMAIL, SMTP_PASSWORD)
                server.sendmail(SMTP_EMAIL, [to_email], msg.as_string())
        else:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=8) as server:
                server.ehlo()
                server.starttls(context=context)
                server.ehlo()
                server.login(SMTP_EMAIL, SMTP_PASSWORD)
                server.sendmail(SMTP_EMAIL, [to_email], msg.as_string())

        logger.info(f"[EMAIL] Successfully sent OTP email to {to_email}")
        return True
    except Exception as e:
        logger.error(f"[EMAIL] Failed to send email to {to_email}: {e}")
        return False


def send_client_otp_email(
    to_email: str,
    client_name: str,
    otp_code: str,
    purpose: str = "Mobile App Login",
) -> bool:
    """Sends a branded OTP verification email to the client."""
    subject = f"[{otp_code}] DOEZ Mobile Banking — Security Verification Code"
    
    plain_text = f"""DOEZ MOBILE BANKING — SECURITY VERIFICATION
--------------------------------------------------
Hello {client_name},

Your One-Time Passcode (OTP) for {purpose} is:

    {otp_code}

This code is valid for 5 minutes. Never share this code with anyone.
DOEZ Banking personnel will never ask for your verification code.

If you did not request this code, contact your CBS branch administrator immediately.

DOEZ Core Banking System
"""

    html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>DOEZ Mobile Banking OTP</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0f19; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #e2e8f0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #0b0f19; padding: 32px 16px;">
        <tr>
            <td align="center">
                <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 500px; background-color: #111827; border: 1px solid #1f2937; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                    <tr>
                        <td style="padding: 24px; background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); border-bottom: 1px solid #3730a3;">
                            <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">DOEZ MOBILE BANKING</h1>
                            <p style="margin: 4px 0 0; font-size: 11px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">Client Security Verification</p>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 28px 24px;">
                            <p style="margin: 0 0 12px; font-size: 14px; color: #94a3b8;">Dear <strong style="color: #ffffff;">{client_name}</strong>,</p>
                            <p style="margin: 0 0 20px; font-size: 13px; color: #94a3b8; line-height: 1.5;">
                                A login attempt was initiated on your DOEZ Mobile Banking app. Please use the One-Time Passcode (OTP) below to authenticate your session:
                            </p>
                            <div style="background-color: #030712; border: 1px solid #1e293b; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 24px;">
                                <div style="font-family: monospace; font-size: 32px; font-weight: 800; color: #fbbf24; letter-spacing: 8px;">
                                    {otp_code}
                                </div>
                                <p style="margin: 8px 0 0; font-size: 11px; color: #64748b;">Valid for 5 minutes • Single-use passcode</p>
                            </div>
                            <div style="background-color: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 8px; padding: 12px; font-size: 11px; color: #fca5a5; line-height: 1.4;">
                                <strong>⚠️ Security Notice:</strong> Never share this code with anyone. DOEZ staff will never call or message asking for your OTP code.
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding: 16px 24px; background-color: #0f172a; border-top: 1px solid #1e293b; text-align: center; font-size: 11px; color: #64748b;">
                            DOEZ Core Banking System • Mobile Security Gateway
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
"""
    return send_email(to_email, subject, plain_text, html_content)


def send_transaction_notice_email(
    to_email: str,
    client_name: str,
    alert_type: str,
    amount: any,
    currency: str = "RWF",
    account_number: str = "",
    available_balance: Optional[any] = None,
    reference: str = "",
    description: str = "",
    channel: str = "DOEZ Mobile Banking",
    transaction_time: Optional[datetime] = None,
) -> bool:
    """
    Sends an instant transaction notice (Credit or Debit Alert) to client email.
    """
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
    formatted_date = tx_time.strftime("%d %b %Y, %H:%M:%S UTC")

    # Masked account for email privacy (e.g. 0010012026000100 -> 0010•••••0100)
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
- Description: {description or 'Financial Transaction'}
- Reference: {reference or 'N/A'}
- Channel: {channel}
- Date & Time: {formatted_date}{balance_text}

SECURITY ADVISORY:
If you did not authorize this transaction, please immediately freeze your mobile access or contact DOEZ Banking customer support.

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
                                        <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">DOEZ BANKING</h1>
                                        <p style="margin: 4px 0 0; font-size: 11px; color: #a5b4fc; text-transform: uppercase; letter-spacing: 1px;">Transaction Alert Notice</p>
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
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Description / Memo</td>
                                    <td align="right" style="padding: 10px 0; color: #ffffff; font-size: 13px; font-weight: 600; border-bottom: 1px solid #1e293b;">{description or 'Banking Operation'}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Transaction Reference</td>
                                    <td align="right" style="padding: 10px 0; color: #94a3b8; font-size: 12px; font-family: monospace; border-bottom: 1px solid #1e293b;">{reference or 'N/A'}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 10px 0; color: #94a3b8; font-size: 13px; border-bottom: 1px solid #1e293b;">Channel / Gateway</td>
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
                                <strong>⚠️ Security Reminder:</strong> If you did not initiate or authorize this transaction, please immediately freeze your card/mobile access or notify DOEZ fraud prevention.
                            </div>
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="padding: 16px 24px; background-color: #0f172a; border-top: 1px solid #1e293b; text-align: center; font-size: 11px; color: #64748b;">
                            DOEZ Core Banking System • Automated Financial Notification System
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
"""
    return send_email(to_email, subject, plain_text, html_content)


def dispatch_transaction_notice_async(
    to_email: str,
    client_name: str,
    alert_type: str,
    amount: any,
    currency: str = "RWF",
    account_number: str = "",
    available_balance: Optional[any] = None,
    reference: str = "",
    description: str = "",
    channel: str = "DOEZ Mobile Banking",
    transaction_time: Optional[datetime] = None,
):
    """Fires email transaction notice non-blockingly in background thread."""
    if not to_email or "@" not in to_email:
        return
    import threading
    t = threading.Thread(
        target=send_transaction_notice_email,
        kwargs={
            "to_email": to_email,
            "client_name": client_name,
            "alert_type": alert_type,
            "amount": amount,
            "currency": currency,
            "account_number": account_number,
            "available_balance": available_balance,
            "reference": reference,
            "description": description,
            "channel": channel,
            "transaction_time": transaction_time or datetime.utcnow(),
        },
        daemon=True,
    )
    t.start()


