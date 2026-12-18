"""
Dashboard Module — Pydantic Schemas
"""
from __future__ import annotations
import uuid
from typing import List, Optional, Any, Dict
from pydantic import BaseModel, ConfigDict


class StatCard(BaseModel):
    label: str
    value: str
    raw_value: float
    delta: str
    delta_type: str  # "up" | "down" | "good" | "bad"
    note: Optional[str] = None
    sparkline: List[int] = []


class ChartTrendPoint(BaseModel):
    label: str
    credit: float
    debit: float


class ChartTrendData(BaseModel):
    period: str
    labels: List[str]
    credits: List[float]
    debits: List[float]
    total_volume: float
    total_volume_formatted: str
    peak_formatted: str
    svg_current_path: str
    svg_prev_path: str
    svg_area_path: str
    peak_cx: float = 482
    peak_cy: float = 46


class LoanProductBreakdown(BaseModel):
    name: str
    amount: float
    amount_formatted: str
    count: int
    percentage: float
    color: str
    dash_array: str
    dash_offset: str


class LoanPortfolioSummary(BaseModel):
    total_portfolio: float
    total_portfolio_formatted: str
    currency_code: str
    products: List[LoanProductBreakdown]


class RecentTransactionItem(BaseModel):
    ref: str
    name: str
    initials: str
    type: str
    amount: str
    inOut: str  # "in" | "out"
    channel: str
    status: str
    tagClass: str  # "tag--ok" | "tag--pend" | "tag--flag"
    category: str  # "all" | "pending" | "flagged"
    posted_at: Optional[str] = None


class PendingApprovalItem(BaseModel):
    id: str
    title: str
    subtitle: str
    amount: str
    priority: str  # "High" | "Medium" | "Low"
    route: str


class RiskAlertItem(BaseModel):
    title: str
    subtitle: str
    severity: str  # "High" | "Med" | "Low"
    severity_class: str  # "bad" | "warn"
    route: str


class BranchCashPosition(BaseModel):
    branch_name: str
    vault_name: str
    balance: float
    balance_formatted: str
    percentage: int
    color_gradient: str


class DashboardOverviewResponse(BaseModel):
    institution_id: Optional[uuid.UUID] = None
    institution_name: str
    currency_code: str
    greeting: str
    user_display_name: str
    branch_name: str
    business_date: Optional[str] = None
    is_eod_overdue: bool = False
    eod_label: str = "EOD Normal"
    
    # KPI Stats
    stats: Dict[str, StatCard]
    
    # Volume Trends Chart
    trend_chart: ChartTrendData
    
    # Loan Portfolio Donut
    loan_portfolio: LoanPortfolioSummary
    
    # Live Transactions Feed
    recent_transactions: List[RecentTransactionItem]
    total_transactions_count: int
    
    # Action Lists
    pending_approvals: List[PendingApprovalItem]
    total_pending_count: int
    
    risk_alerts: List[RiskAlertItem]
    total_alerts_count: int
    
    # Liquidity by Branch
    branch_positions: List[BranchCashPosition]
    
    timestamp: str

    model_config = ConfigDict(from_attributes=True)
