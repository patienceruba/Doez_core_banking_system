"""
Mobile App Monitoring Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from decimal import Decimal
from typing import List, Optional, Dict
from pydantic import BaseModel


class MobileChannelConfigUpdate(BaseModel):
    maintenance_mode: Optional[bool] = None
    maintenance_message: Optional[str] = None
    android_latest_version: Optional[str] = None
    android_min_version: Optional[str] = None
    ios_latest_version: Optional[str] = None
    ios_min_version: Optional[str] = None
    force_update_enabled: Optional[bool] = None
    max_pin_attempts: Optional[int] = None
    session_timeout_minutes: Optional[int] = None
    block_rooted_devices: Optional[bool] = None
    require_biometric_above_limit: Optional[bool] = None
    daily_transfer_limit: Optional[Decimal] = None
    per_transaction_limit: Optional[Decimal] = None
    biometric_threshold_amount: Optional[Decimal] = None
    currency_code: Optional[str] = None
    enable_p2p_transfers: Optional[bool] = None
    enable_momo_wallet: Optional[bool] = None
    enable_qr_payments: Optional[bool] = None
    enable_mobile_loans: Optional[bool] = None
    enable_bill_payments: Optional[bool] = None
    enable_biometric_login: Optional[bool] = None


class MobileChannelConfigOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    maintenance_mode: bool
    maintenance_message: Optional[str] = None
    android_latest_version: str
    android_min_version: str
    ios_latest_version: str
    ios_min_version: str
    force_update_enabled: bool
    max_pin_attempts: int
    session_timeout_minutes: int
    block_rooted_devices: bool
    require_biometric_above_limit: bool
    daily_transfer_limit: float
    per_transaction_limit: float
    biometric_threshold_amount: float
    currency_code: str
    enable_p2p_transfers: bool
    enable_momo_wallet: bool
    enable_qr_payments: bool
    enable_mobile_loans: bool
    enable_bill_payments: bool
    enable_biometric_login: bool
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class MobileDeviceCreate(BaseModel):
    institution_id: uuid.UUID
    client_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    client_number: Optional[str] = None
    phone_number: Optional[str] = None
    device_name: str
    device_model: str
    os_platform: str = "ANDROID"
    os_version: str = "14.0"
    app_version: str = "3.4.2"
    biometric_enabled: bool = True
    is_trusted: bool = True
    network_carrier: Optional[str] = "MTN Rwanda"
    last_location: Optional[str] = "Kigali, Rwanda"


class MobileDeviceActionPayload(BaseModel):
    action: str  # TERMINATE_SESSION | LOCK | UNLOCK | SUSPEND | RESET_PIN | TRUST | UNTRUST
    reason: Optional[str] = None


class MobileDeviceOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    client_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    client_number: Optional[str] = None
    phone_number: Optional[str] = None
    device_fingerprint: str
    device_name: str
    device_model: str
    os_platform: str
    os_version: str
    app_version: str
    biometric_enabled: bool
    is_trusted: bool
    is_rooted_or_jailbroken: bool
    failed_pin_attempts: int
    session_active: bool
    status_code: str
    last_ip: Optional[str] = None
    last_location: Optional[str] = None
    network_carrier: Optional[str] = None
    last_active_at: Optional[datetime] = None
    registered_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class MobileActivityLogCreate(BaseModel):
    institution_id: uuid.UUID
    device_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    activity_type: str = "P2P_TRANSFER"
    endpoint: str = "/api/mobile/v1/transfers/p2p"
    http_method: str = "POST"
    http_status: int = 200
    latency_ms: int = 92
    amount: Optional[float] = None
    fee_amount: Optional[float] = 0
    currency_code: str = "RWF"
    direction: str = "DEBIT"
    beneficiary_name: Optional[str] = None
    beneficiary_account: Optional[str] = None
    narration: Optional[str] = None
    status_code: str = "COMPLETED"
    ip_address: Optional[str] = "197.243.24.18"
    geo_location: Optional[str] = "Kigali, Rwanda"
    risk_score: int = 12
    error_message: Optional[str] = None


class MobileTransactionStatusUpdate(BaseModel):
    status_code: str  # COMPLETED | PENDING | PROCESSING | FAILED | REVERSED
    notes: Optional[str] = None


class MobileActivityLogOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    device_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    account_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    account_number: Optional[str] = None
    device_model: Optional[str] = None
    os_platform: Optional[str] = None
    app_version: Optional[str] = None
    activity_type: str
    endpoint: str
    http_method: str
    http_status: int
    latency_ms: int
    amount: Optional[float] = None
    fee_amount: Optional[float] = 0
    currency_code: Optional[str] = None
    direction: Optional[str] = "DEBIT"
    beneficiary_name: Optional[str] = None
    beneficiary_account: Optional[str] = None
    narration: Optional[str] = None
    status_code: str
    reference_number: Optional[str] = None
    ip_address: Optional[str] = None
    geo_location: Optional[str] = None
    risk_score: int
    error_message: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class MobileSecurityAlertResolve(BaseModel):
    status_code: str = "RESOLVED"  # RESOLVED | INVESTIGATING | DEVICE_BLOCKED
    resolution_notes: Optional[str] = None
    block_device: bool = False


class MobileSecurityAlertOut(BaseModel):
    id: uuid.UUID
    institution_id: uuid.UUID
    device_id: Optional[uuid.UUID] = None
    client_id: Optional[uuid.UUID] = None
    client_name: Optional[str] = None
    device_model: Optional[str] = None
    alert_type: str
    severity: str
    title: str
    description: str
    ip_address: Optional[str] = None
    geo_location: Optional[str] = None
    status_code: str
    resolved_by: Optional[uuid.UUID] = None
    resolved_at: Optional[datetime] = None
    resolution_notes: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class EndpointMetric(BaseModel):
    endpoint: str
    service_name: str
    requests_count: int
    avg_latency_ms: int
    success_rate: float
    status: str  # HEALTHY | DEGRADED | DOWN


class MobileMonitoringOverviewOut(BaseModel):
    total_registered_devices: int
    active_sessions_count: int
    locked_or_suspended_devices: int
    rooted_flagged_devices: int
    android_count: int
    ios_count: int
    harmony_count: int
    total_mobile_transactions: int
    successful_transactions: int
    pending_transactions: int
    failed_transactions: int
    reversed_transactions: int
    total_transaction_volume: float
    pending_transaction_volume: float
    failed_transaction_volume: float
    avg_api_latency_ms: int
    api_success_rate: float
    open_security_alerts: int
    critical_security_alerts: int
    up_to_date_version_pct: float
    endpoint_metrics: List[EndpointMetric]
    activity_breakdown: Dict[str, int]
    status_breakdown: Dict[str, int]
    recent_transactions: List[MobileActivityLogOut]
    config: MobileChannelConfigOut
