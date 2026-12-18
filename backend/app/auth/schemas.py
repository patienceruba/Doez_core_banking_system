from datetime import datetime
from typing import Optional
from uuid import UUID
from pydantic import BaseModel, EmailStr, Field


# ── Login ──────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=50)
    password: str = Field(..., min_length=1)
    institution_id: Optional[UUID] = Field(
        None, description="Required for multi-tenant login"
    )


class TokenResponse(BaseModel):
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_at: Optional[datetime] = None
    user_id: UUID
    username: str
    institution_id: Optional[UUID] = None
    requires_otp: bool = False
    password_expired: bool = False
    password_expiry_days_remaining: Optional[int] = None
    destination_masked: Optional[str] = None
    message: Optional[str] = None
    debug_otp_code: Optional[str] = None


# ── One-Time Password (OTP) Auth ──────────────────────────────────────────────

class OTPRequestPayload(BaseModel):
    username_or_email: str = Field(..., min_length=2, description="Staff username or registered email")
    purpose: str = Field("LOGIN", description="Purpose of OTP: LOGIN, 2FA, VERIFY")
    password: Optional[str] = Field(None, description="Password required when requesting LOGIN/2FA OTP")
    institution_id: Optional[UUID] = Field(None, description="Optional institution scope")


class OTPRequestResponse(BaseModel):
    success: bool = True
    message: str
    destination_masked: str
    expires_in_seconds: int = 300
    resend_cooldown_seconds: int = 60
    debug_otp_code: Optional[str] = None


class OTPLoginPayload(BaseModel):
    username_or_email: str = Field(..., min_length=2, description="Staff username or registered email")
    otp_code: str = Field(..., min_length=4, max_length=10, description="6-digit One-Time Passcode")
    institution_id: Optional[UUID] = Field(None, description="Optional institution scope")


# ── Refresh ───────────────────────────────────────────────────────────────────

class RefreshRequest(BaseModel):
    refresh_token: str


# ── Logout ────────────────────────────────────────────────────────────────────

class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = None


# ── Password change ───────────────────────────────────────────────────────────

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8)
    confirm_password: str

    def validate_match(self) -> None:
        if self.new_password != self.confirm_password:
            from fastapi import HTTPException, status
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="New password and confirmation do not match",
            )


# ── Password reset (admin / forgot) ──────────────────────────────────────────

class ResetPasswordRequest(BaseModel):
    user_id: UUID
    new_password: str = Field(..., min_length=8)


# ── Logged-in user info ───────────────────────────────────────────────────────

class UserInfoOut(BaseModel):
    id: UUID
    username: str
    email: Optional[str] = None
    profile_image: Optional[str] = None
    physical_address: Optional[str] = None
    is_active: bool
    is_admin: bool = False
    last_login_at: Optional[datetime] = None
    roles: list[str] = []
    institution_id: Optional[UUID] = None
    institution_name: Optional[str] = None
    institution_logo: Optional[str] = None
    institution_code: Optional[str] = None
    subscribed_modules: list[str] = []
    department_id: Optional[UUID] = None
    department_name: Optional[str] = None
    employee_name: Optional[str] = None
    permissions: list[str] = []
    gl_account_id: Optional[UUID] = None
    gl_account_code: Optional[str] = None
    gl_account_name: Optional[str] = None
    is_financial_operator: bool = False
    token_expiry_minutes: Optional[int] = 60
    password_expired: bool = False
    password_expiry_days_remaining: Optional[int] = None
    password_last_changed_at: Optional[datetime] = None
    preferred_language: str = "en"

    class Config:
        from_attributes = True


class PreferredLanguageUpdate(BaseModel):
    preferred_language: str = Field(..., pattern="^(en|fr)$")
