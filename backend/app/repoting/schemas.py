"""
Reporting Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, ConfigDict


# ─────────────────────────── Report Definitions ─────────────────────────

class ReportDefinitionCreate(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    code: str = Field(..., max_length=50)
    name: str = Field(..., max_length=200)
    description: Optional[str] = None
    category_code: str
    default_format_code: str = "PDF"
    source_type: str = Field("SQL", pattern="^(SQL|STORED_PROC|EXTERNAL_API)$")
    source_reference: Optional[str] = None
    required_permission: Optional[str] = None
    is_public: bool = False
    is_active: bool = True
    created_by: Optional[uuid.UUID] = None

class ReportDefinitionUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    default_format_code: Optional[str] = None
    source_reference: Optional[str] = None
    required_permission: Optional[str] = None
    is_public: Optional[bool] = None
    is_active: Optional[bool] = None

class ReportDefinitionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: Optional[uuid.UUID]
    code: str
    name: str
    description: Optional[str]
    category_code: str
    default_format_code: str
    source_type: str
    required_permission: Optional[str]
    is_public: bool
    is_active: bool
    version: int
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Report Parameters ──────────────────────────

class ReportParameterCreate(BaseModel):
    report_definition_id: uuid.UUID
    name: str = Field(..., max_length=100)
    label: str = Field(..., max_length=200)
    description: Optional[str] = None
    parameter_type_code: str
    position: int = Field(1, gt=0)
    is_required: bool = True
    default_value: Optional[str] = None
    validation_regex: Optional[str] = None
    min_value: Optional[Decimal] = None
    max_value: Optional[Decimal] = None
    lookup_domain: Optional[str] = None
    options: Optional[List[Dict[str, Any]]] = None

class ReportParameterOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    report_definition_id: uuid.UUID
    name: str
    label: str
    description: Optional[str]
    parameter_type_code: str
    position: int
    is_required: bool
    default_value: Optional[str]
    validation_regex: Optional[str]
    min_value: Optional[Decimal]
    max_value: Optional[Decimal]
    lookup_domain: Optional[str]
    options: Optional[List[Dict[str, Any]]]


# ─────────────────────────── Report Schedules ───────────────────────────

class ReportScheduleCreate(BaseModel):
    institution_id: uuid.UUID
    report_definition_id: uuid.UUID
    name: str = Field(..., max_length=150)
    description: Optional[str] = None
    cron_expression: str = Field(..., max_length=100)
    timezone: str = Field("UTC", max_length=50)
    frequency_code: str = "DAILY"
    parameter_values: Optional[Dict[str, Any]] = None
    format_code: str = "PDF"
    recipients: List[Dict[str, str]] = Field(
        default_factory=list,
        description='[{"type": "EMAIL", "value": "ops@bank.rw"}]',
    )
    delivery_channel_code: str = "EMAIL"
    created_by: Optional[uuid.UUID] = None

class ReportScheduleUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    cron_expression: Optional[str] = None
    timezone: Optional[str] = None
    parameter_values: Optional[Dict[str, Any]] = None
    format_code: Optional[str] = None
    recipients: Optional[List[Dict[str, str]]] = None
    delivery_channel_code: Optional[str] = None
    status_code: Optional[str] = None
    next_run_at: Optional[datetime] = None

class ReportScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: uuid.UUID
    report_definition_id: uuid.UUID
    name: str
    description: Optional[str]
    cron_expression: str
    timezone: str
    frequency_code: str
    parameter_values: Optional[Dict[str, Any]]
    format_code: str
    recipients: Optional[List[Dict[str, str]]]
    delivery_channel_code: str
    status_code: str
    last_run_at: Optional[datetime]
    next_run_at: Optional[datetime]
    created_at: Optional[datetime]
    updated_at: Optional[datetime]


# ─────────────────────────── Report Logs ────────────────────────────────

class ReportRunRequest(BaseModel):
    """Payload to manually trigger a report run."""
    institution_id: uuid.UUID
    report_definition_id: uuid.UUID
    format_code: str = "PDF"
    parameter_values: Optional[Dict[str, Any]] = None
    triggered_by: Optional[uuid.UUID] = None
    report_schedule_id: Optional[uuid.UUID] = None

class ReportLogFinishRequest(BaseModel):
    """Callback payload from the report engine once generation completes."""
    status_code: str = Field(..., pattern="^(SUCCESS|FAILED|CANCELLED)$")
    output_path: Optional[str] = None
    output_size_bytes: Optional[int] = Field(None, ge=0)
    row_count: Optional[int] = Field(None, ge=0)
    error_message: Optional[str] = None
    completed_at: Optional[datetime] = None

class ReportLogDeliveryUpdate(BaseModel):
    delivered_at: datetime
    delivery_status: str
    delivery_notes: Optional[str] = None

class ReportLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    institution_id: Optional[uuid.UUID] = None
    institution_name: Optional[str] = None
    report_definition_id: Optional[uuid.UUID] = None
    report_name: Optional[str] = None
    report_code: Optional[str] = None
    category_code: Optional[str] = None
    report_schedule_id: Optional[uuid.UUID] = None
    triggered_by: Optional[uuid.UUID] = None
    triggered_by_username: Optional[str] = None
    triggered_at: datetime
    parameter_values: Optional[Dict[str, Any]] = None
    format_code: str = "SYS"
    status_code: str = "SUCCESS"
    output_path: Optional[str] = None
    output_size_bytes: Optional[int] = None
    row_count: Optional[int] = None
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    duration_ms: Optional[int] = None
    error_message: Optional[str] = None
    delivered_at: Optional[datetime] = None
    delivery_status: Optional[str] = None
    delivery_notes: Optional[str] = None
    created_at: Optional[datetime] = None


# ─────────────────────────── Report Execution & Analytics ───────────────

class ColumnMeta(BaseModel):
    key: str
    label: str
    type: str = "text"
    align: str = "left"

class KPIItem(BaseModel):
    label: str
    value: Any
    formatted: str
    type: str = "text"
    color: Optional[str] = None

class ChartDataset(BaseModel):
    label: str
    data: List[float]
    backgroundColor: Optional[Any] = None
    borderColor: Optional[Any] = None

class ChartData(BaseModel):
    type: str = "bar"
    labels: List[str]
    datasets: List[ChartDataset]

class ReportExecuteRequest(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    parameters: Optional[Dict[str, Any]] = None
    format: str = "JSON"
    limit: int = 500

class ReportDataResponse(BaseModel):
    report_code: str
    report_name: str
    category_code: str
    description: Optional[str] = None
    generated_at: datetime
    parameters_used: Dict[str, Any] = {}
    columns: List[ColumnMeta]
    rows: List[Dict[str, Any]]
    total_rows: int
    summary_kpis: List[KPIItem] = []
    chart_data: Optional[ChartData] = None
    execution_duration_ms: int = 0
