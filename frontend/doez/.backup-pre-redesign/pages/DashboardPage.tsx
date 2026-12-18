import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { DashboardAPI, type RecentTransactionItem } from "../api/dashboard";
import { eodApi } from "../api/eod";

export const DashboardPage: React.FC = () => {
    const { user } = useAuth();
    const { employeeName, canAccessRoute, getDefaultRoute } = usePermissions();
    const navigate = useNavigate();

    // Chart period filter: 12M | 6M | 30D
    const [chartPeriod, setChartPeriod] = useState<"12M" | "6M" | "30D">("12M");

    // Transactions table filter: all | pending | flagged
    const [txnFilter, setTxnFilter] = useState<"all" | "pending" | "flagged">("all");

    // Fetch Real-time Dashboard Overview
    const {
        data: dashboard,
        isLoading,
        isFetching,
        refetch,
    } = useQuery({
        queryKey: ["dashboard-overview", user?.institution_id, chartPeriod],
        queryFn: () =>
            DashboardAPI.getOverview({
                institution_id: user?.institution_id,
                period: chartPeriod,
            }),
        refetchInterval: 8000, // Live real-time polling every 8s
        staleTime: 4000,
    });

    // Fetch EOD status
    const { data: businessDate } = useQuery({
        queryKey: ["eod-business-date-global", user?.institution_id],
        queryFn: () => (user?.institution_id ? eodApi.getBusinessDate(user.institution_id) : Promise.resolve(null)),
        enabled: !!user?.institution_id,
        staleTime: 15000,
    });

    // Greeting
    const greeting = useMemo(() => {
        if (dashboard?.greeting) return dashboard.greeting;
        const hour = new Date().getHours();
        if (hour < 12) return "Good morning";
        if (hour < 17) return "Good afternoon";
        return "Good evening";
    }, [dashboard?.greeting]);

    const displayName = dashboard?.user_display_name || employeeName || user?.username || "Operator";

    // Date & time display
    const dateStr = useMemo(() => {
        const d = new Date();
        const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const dayName = days[d.getDay()];
        const day = d.getDate();
        const monthName = months[d.getMonth()];
        const year = d.getFullYear();
        const hours = String(d.getHours()).padStart(2, "0");
        const minutes = String(d.getMinutes()).padStart(2, "0");
        return `${dayName}, ${day} ${monthName} ${year} · ${hours}:${minutes}`;
    }, []);

    // Filter transactions
    const transactions: RecentTransactionItem[] = useMemo(() => {
        return dashboard?.recent_transactions || [];
    }, [dashboard?.recent_transactions]);

    const filteredTransactions = useMemo(() => {
        if (txnFilter === "all") return transactions;
        if (txnFilter === "pending") return transactions.filter((t) => t.category === "pending");
        if (txnFilter === "flagged") return transactions.filter((t) => t.category === "flagged");
        return transactions;
    }, [transactions, txnFilter]);

    const stats = dashboard?.stats;
    const trend = dashboard?.trend_chart;
    const portfolio = dashboard?.loan_portfolio;
    const pendingList = dashboard?.pending_approvals || [];
    const alertsList = dashboard?.risk_alerts || [];
    const branchPositions = dashboard?.branch_positions || [];

    return (
        <section className="content">
            {/* ============ PAGE HEAD ============ */}
            <div className="page-head">
                <div>
                    <div className="flex items-center gap-3">
                        <h2>{greeting}, {displayName}</h2>
                        {/* Live Sync Badge */}
                        <div
                            onClick={() => refetch()}
                            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-400 font-mono cursor-pointer hover:bg-emerald-500/20 transition select-none"
                            title="Click to force sync live metrics"
                        >
                            <span className={`w-2 h-2 rounded-full bg-emerald-400 ${isFetching ? "animate-spin" : "animate-pulse"}`} />
                            <span className="font-semibold tracking-wider uppercase text-[10px]">
                                {isFetching ? "Syncing..." : "Live Feed"}
                            </span>
                        </div>
                    </div>
                    <p>
                        <span>{dashboard?.branch_name || user?.branch_name || "Head Office · Main Branch"}</span>
                        <i className="sep"></i>
                        <span>{dateStr}</span>
                        <i className="sep"></i>
                        <span
                            style={{
                                color: businessDate?.is_eod_overdue ? "#ff7089" : "#00c48c",
                                fontWeight: 600,
                            }}
                        >
                            {businessDate?.is_eod_overdue
                                ? `EOD Overdue (${businessDate.overdue_days}d behind)`
                                : `Business Date ${dashboard?.business_date || businessDate?.current_date || "Active"}`}
                        </span>
                    </p>
                </div>
                <div className="page-head__actions">
                    <button
                        className="btn btn--ghost"
                        onClick={() => {
                            if (canAccessRoute("/reports")) navigate("/reports");
                            else window.print();
                        }}
                    >
                        <svg viewBox="0 0 24 24"><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M4 21h16" /></svg>
                        Export
                    </button>
                    <button
                        className="btn btn--primary"
                        onClick={() => {
                            if (canAccessRoute("/teller")) navigate("/teller");
                            else if (canAccessRoute("/payments")) navigate("/payments");
                            else navigate(getDefaultRoute());
                        }}
                    >
                        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                        New Transaction
                    </button>
                </div>
            </div>

            {/* ============ KPI CARDS ============ */}
            <div className="stats">
                {/* Total Deposits */}
                <div className="stat" onClick={() => canAccessRoute("/accounts") && navigate("/accounts")} style={{ cursor: "pointer" }}>
                    <div className="stat__top">
                        <span className="stat__label">Total Deposits</span>
                        <span className="stat__ico">
                            <svg viewBox="0 0 24 24"><path d="M3 21h18M4 10h16M12 3 3 10h18z" /><path d="M7 10v8M12 10v8M17 10v8" /></svg>
                        </span>
                    </div>
                    <div className="stat__value">
                        {stats?.deposits.value || "—"}
                    </div>
                    <div className="stat__foot">
                        <span className={`delta ${stats?.deposits.delta_type || "up"}`}>
                            <svg viewBox="0 0 24 24"><path d="m5 15 7-7 7 7" /></svg>
                            {stats?.deposits.delta || "+0.0%"}
                        </span>
                        <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
                            <polyline
                                points="0,24 14,20 28,22 42,14 56,17 70,10 84,12 100,4"
                                fill="none"
                                stroke="#00c48c"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </div>
                </div>

                {/* Loans Outstanding */}
                <div className="stat" onClick={() => canAccessRoute("/loans") && navigate("/loans")} style={{ cursor: "pointer" }}>
                    <div className="stat__top">
                        <span className="stat__label">Loans Outstanding</span>
                        <span className="stat__ico">
                            <svg viewBox="0 0 24 24"><path d="M12 2v20" /><path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                        </span>
                    </div>
                    <div className="stat__value">
                        {stats?.loans.value || "—"}
                    </div>
                    <div className="stat__foot">
                        <span className={`delta ${stats?.loans.delta_type || "up"}`}>
                            <svg viewBox="0 0 24 24"><path d="m5 15 7-7 7 7" /></svg>
                            {stats?.loans.delta || "+0.0%"}
                        </span>
                        <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
                            <polyline
                                points="0,22 14,23 28,18 42,20 56,13 70,15 84,8 100,7"
                                fill="none"
                                stroke="#00c48c"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </div>
                </div>

                {/* Active Accounts */}
                <div className="stat" onClick={() => canAccessRoute("/accounts") && navigate("/accounts")} style={{ cursor: "pointer" }}>
                    <div className="stat__top">
                        <span className="stat__label">Active Accounts</span>
                        <span className="stat__ico">
                            <svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 11a3 3 0 1 0 0-6" /></svg>
                        </span>
                    </div>
                    <div className="stat__value">
                        {stats?.accounts.value || "—"}
                    </div>
                    <div className="stat__foot">
                        <span className={`delta ${stats?.accounts.delta_type || "up"}`}>
                            <svg viewBox="0 0 24 24"><path d="m5 15 7-7 7 7" /></svg>
                            {stats?.accounts.delta || "+0.0%"}
                        </span>
                        <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none">
                            <polyline
                                points="0,20 14,18 28,19 42,15 56,16 70,12 84,13 100,9"
                                fill="none"
                                stroke="#00c48c"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    </div>
                </div>

                {/* NPL Ratio */}
                <div className="stat" onClick={() => canAccessRoute("/provisioning") && navigate("/provisioning")} style={{ cursor: "pointer" }}>
                    <div className="stat__top">
                        <span className="stat__label">NPL Ratio</span>
                        <span className="stat__ico" style={{ background: "rgba(0,196,140,.13)", borderColor: "rgba(0,196,140,.22)" }}>
                            <svg viewBox="0 0 24 24" style={{ stroke: "#3ddba6" }}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>
                        </span>
                    </div>
                    <div className="stat__value">
                        {stats?.npl.value || "0.0%"}
                    </div>
                    <div className="stat__foot">
                        <span className={`delta ${stats?.npl.delta_type || "good"}`}>
                            <svg viewBox="0 0 24 24"><path d="m19 9-7 7-7-7" /></svg>
                            {stats?.npl.delta || "0.0%"}
                        </span>
                        <span className="stat__note">
                            {stats?.npl.note || "Target < 3.0%"}
                        </span>
                    </div>
                </div>
            </div>

            {/* ============ CHARTS ROW ============ */}
            <div className="grid grid--2-1">
                {/* Area chart */}
                <div className="panel">
                    <div className="panel__head">
                        <div>
                            <h3 className="panel__title">Transaction Volume</h3>
                            <p className="panel__sub">Live debits & credits distribution</p>
                        </div>
                        <div className="seg">
                            <button className={chartPeriod === "12M" ? "on" : ""} onClick={() => setChartPeriod("12M")}>12M</button>
                            <button className={chartPeriod === "6M" ? "on" : ""} onClick={() => setChartPeriod("6M")}>6M</button>
                            <button className={chartPeriod === "30D" ? "on" : ""} onClick={() => setChartPeriod("30D")}>30D</button>
                        </div>
                    </div>

                    <div className="panel__body">
                        <div className="legend-inline" style={{ marginBottom: "14px" }}>
                            <span><i style={{ background: "#2f6bff" }}></i>Current period</span>
                            <span><i style={{ background: "#4a5a7d" }}></i>Previous period</span>
                            <span style={{ marginLeft: "auto", color: "#7aa4ff", fontWeight: 700 }}>
                                Total {trend?.total_volume_formatted || "0 RWF"}
                            </span>
                        </div>

                        <div className="chart-wrap" style={{ position: "relative" }}>
                            <svg viewBox="0 0 600 240" preserveAspectRatio="none" style={{ height: "250px" }}>
                                <defs>
                                    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#2f6bff" stopOpacity=".38" />
                                        <stop offset="100%" stopColor="#2f6bff" stopOpacity="0" />
                                    </linearGradient>
                                    <linearGradient id="lineGrad" x1="0" y1="0" x2="1" y2="0">
                                        <stop offset="0%" stopColor="#4d88ff" />
                                        <stop offset="100%" stopColor="#8fb3ff" />
                                    </linearGradient>
                                </defs>

                                {/* Grid lines */}
                                <g stroke="rgba(255,255,255,.06)" strokeDasharray="3 5">
                                    <line x1="40" y1="40" x2="580" y2="40" />
                                    <line x1="40" y1="80" x2="580" y2="80" />
                                    <line x1="40" y1="120" x2="580" y2="120" />
                                    <line x1="40" y1="160" x2="580" y2="160" />
                                    <line x1="40" y1="190" x2="580" y2="190" strokeDasharray="0" />
                                </g>

                                {/* Dynamic Area fill */}
                                {trend?.svg_area_path && (
                                    <path fill="url(#areaGrad)" d={trend.svg_area_path} />
                                )}

                                {/* Previous period line */}
                                {trend?.svg_prev_path && (
                                    <path
                                        fill="none"
                                        stroke="#4a5a7d"
                                        strokeWidth="2"
                                        strokeDasharray="6 6"
                                        strokeLinecap="round"
                                        d={trend.svg_prev_path}
                                    />
                                )}

                                {/* Current period line */}
                                {trend?.svg_current_path && (
                                    <path
                                        fill="none"
                                        stroke="url(#lineGrad)"
                                        strokeWidth="3"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d={trend.svg_current_path}
                                    />
                                )}

                                {/* Peak marker */}
                                {trend?.peak_cx !== undefined && (
                                    <>
                                        <circle cx={trend.peak_cx} cy={trend.peak_cy || 46} r="9" fill="#2f6bff" opacity=".2" />
                                        <circle cx={trend.peak_cx} cy={trend.peak_cy || 46} r="5" fill="#0e1523" stroke="#7aa4ff" strokeWidth="2.5" />
                                    </>
                                )}

                                {/* Dynamic x-labels */}
                                <g fill="#5b6a86" fontSize="10.5" fontWeight="600" textAnchor="middle" fontFamily="Inter,sans-serif">
                                    {(trend?.labels || ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]).map((label, idx, arr) => {
                                        const x = 40 + (idx / Math.max(arr.length - 1, 1)) * 540;
                                        return <text key={label + idx} x={x} y="218">{label}</text>;
                                    })}
                                </g>
                            </svg>

                            {trend?.peak_formatted && (
                                <div
                                    className="tooltip-pt"
                                    style={{
                                        left: `${Math.min(92, Math.max(8, ((trend.peak_cx || 482) / 600) * 100))}%`,
                                        top: "19%",
                                    }}
                                >
                                    Peak: {trend.peak_formatted}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Donut chart */}
                <div className="panel">
                    <div className="panel__head">
                        <div>
                            <h3 className="panel__title">Loan Portfolio</h3>
                            <p className="panel__sub">Live breakdown by product</p>
                        </div>
                    </div>
                    <div className="panel__body">
                        <div className="donut-wrap">
                            <div className="donut">
                                <svg viewBox="0 0 180 180">
                                    <circle cx="90" cy="90" r="62" fill="none" stroke="rgba(255,255,255,.05)" strokeWidth="22" />
                                    <g transform="rotate(-90 90 90)" fill="none" strokeWidth="22" strokeLinecap="butt">
                                        {(portfolio?.products || []).map((p) => (
                                            <circle
                                                key={p.name}
                                                cx="90"
                                                cy="90"
                                                r="62"
                                                stroke={p.color}
                                                strokeDasharray={p.dash_array}
                                                strokeDashoffset={p.dash_offset}
                                            />
                                        ))}
                                    </g>
                                </svg>
                                <div className="donut__center">
                                    <strong style={{ fontSize: "14px", lineHeight: "1.2" }}>
                                        {portfolio?.total_portfolio_formatted || "0 RWF"}
                                    </strong>
                                    <span>Portfolio</span>
                                </div>
                            </div>

                            <div className="legend">
                                {(portfolio?.products || []).map((p) => (
                                    <div key={p.name} className="legend__row">
                                        <i style={{ background: p.color }}></i>
                                        <span>{p.name}</span>
                                        <b>{p.percentage}%</b>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ============ TABLE + SIDE PANELS ============ */}
            <div className="grid grid--2-1">
                {/* Transactions table */}
                <div className="panel">
                    <div className="panel__head">
                        <div>
                            <h3 className="panel__title">Recent Transactions</h3>
                            <p className="panel__sub">Live operational feed · auto-synced</p>
                        </div>
                        <div className="seg">
                            <button className={txnFilter === "all" ? "on" : ""} onClick={() => setTxnFilter("all")}>All</button>
                            <button className={txnFilter === "pending" ? "on" : ""} onClick={() => setTxnFilter("pending")}>Pending</button>
                            <button className={txnFilter === "flagged" ? "on" : ""} onClick={() => setTxnFilter("flagged")}>Flagged</button>
                        </div>
                    </div>

                    <div className="table-scroll">
                        <table>
                            <thead>
                                <tr>
                                    <th>Reference</th>
                                    <th>Customer / Party</th>
                                    <th>Type</th>
                                    <th style={{ textAlign: "right" }}>Amount</th>
                                    <th>Channel</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredTransactions.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} style={{ textAlign: "center", padding: "32px", color: "var(--muted)" }}>
                                            No transactions match the selected filter.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredTransactions.map((tx) => (
                                        <tr key={tx.ref}>
                                            <td className="ref">{tx.ref}</td>
                                            <td>
                                                <div className="cust">
                                                    <i>{tx.initials}</i>
                                                    <b>{tx.name}</b>
                                                </div>
                                            </td>
                                            <td>{tx.type}</td>
                                            <td className={`amt ${tx.inOut}`} style={{ textAlign: "right" }}>{tx.amount}</td>
                                            <td>
                                                <span className="ch"><i></i>{tx.channel}</span>
                                            </td>
                                            <td>
                                                <span className={`tag ${tx.tagClass}`}>{tx.status}</span>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    <div className="panel__foot">
                        <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                            Showing {filteredTransactions.length} of {dashboard?.total_transactions_count || filteredTransactions.length} transactions
                        </span>
                        <a
                            href="#/teller"
                            className="link"
                            onClick={(e) => {
                                e.preventDefault();
                                if (canAccessRoute("/teller")) navigate("/teller");
                                else if (canAccessRoute("/payments")) navigate("/payments");
                            }}
                        >
                            View all
                            <svg viewBox="0 0 24 24"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                        </a>
                    </div>
                </div>

                {/* Right column: Pending Approvals & Risk Alerts */}
                <div style={{ display: "flex", flexDirection: "column", gap: "16px", minWidth: 0 }}>
                    {/* Pending approvals */}
                    <div className="panel">
                        <div className="panel__head">
                            <div>
                                <h3 className="panel__title">Pending Approvals</h3>
                                <p className="panel__sub">Requires supervisor authorization</p>
                            </div>
                            <span className="count-chip">
                                {dashboard?.total_pending_count ?? pendingList.length}
                            </span>
                        </div>

                        <div className="list">
                            {pendingList.length === 0 ? (
                                <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--muted)", fontSize: "12px" }}>
                                    ✓ All credit applications and vault transfers are authorized.
                                </div>
                            ) : (
                                pendingList.map((item) => (
                                    <div
                                        key={item.id}
                                        className="list__item"
                                        onClick={() => canAccessRoute(item.route) && navigate(item.route)}
                                        style={{ cursor: "pointer" }}
                                    >
                                        <div className="list__ico">
                                            <svg viewBox="0 0 24 24"><path d="M12 2v20" /><path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                                        </div>
                                        <div className="list__main">
                                            <strong>{item.title}</strong>
                                            <span>{item.subtitle}</span>
                                        </div>
                                        <div className="list__amt">
                                            {item.amount}
                                            <small>{item.priority}</small>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="panel__foot">
                            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                                {pendingList.length} items shown
                            </span>
                            <a
                                href="#/loans"
                                className="link"
                                onClick={(e) => {
                                    e.preventDefault();
                                    if (canAccessRoute("/loans")) navigate("/loans");
                                }}
                            >
                                Review all
                                <svg viewBox="0 0 24 24"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                            </a>
                        </div>
                    </div>

                    {/* Risk & AML alerts */}
                    <div className="panel">
                        <div className="panel__head">
                            <div>
                                <h3 className="panel__title">Risk &amp; AML Alerts</h3>
                                <p className="panel__sub">Monitoring engine &amp; EOD safeguards</p>
                            </div>
                            <span className={`count-chip ${alertsList.some(a => a.severity === "High") ? "red" : ""}`}>
                                {dashboard?.total_alerts_count ?? alertsList.length}
                            </span>
                        </div>

                        <div className="list">
                            {alertsList.length === 0 ? (
                                <div style={{ padding: "24px 16px", textAlign: "center", color: "#3ddba6", fontSize: "12px" }}>
                                    ✓ All liquidity ratios and compliance parameters normal.
                                </div>
                            ) : (
                                alertsList.map((alert, idx) => (
                                    <div
                                        key={idx}
                                        className="list__item"
                                        onClick={() => canAccessRoute(alert.route) && navigate(alert.route)}
                                        style={{ cursor: "pointer" }}
                                    >
                                        <div className={`list__ico ${alert.severity_class}`}>
                                            <svg viewBox="0 0 24 24">
                                                <path d="M12 9v4" />
                                                <path d="M12 17h.01" />
                                                <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                                            </svg>
                                        </div>
                                        <div className="list__main">
                                            <strong>{alert.title}</strong>
                                            <span>{alert.subtitle}</span>
                                        </div>
                                        <div className="list__amt" style={{ color: alert.severity === "High" ? "#ff7089" : "#ffc264" }}>
                                            {alert.severity}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="panel__foot">
                            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                                Live surveillance active
                            </span>
                            <a
                                href="#/provisioning"
                                className="link"
                                onClick={(e) => {
                                    e.preventDefault();
                                    if (canAccessRoute("/provisioning")) navigate("/provisioning");
                                }}
                            >
                                Open console
                                <svg viewBox="0 0 24 24"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                            </a>
                        </div>
                    </div>
                </div>
            </div>

            {/* ============ BRANCH LIQUIDITY ============ */}
            <div className="panel">
                <div className="panel__head">
                    <div>
                        <h3 className="panel__title">Cash Position by Branch</h3>
                        <p className="panel__sub">Live vault balance vs. prescribed cash limits</p>
                    </div>
                    <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Verified as of {dateStr.split("·")[1] || "Live"}
                    </span>
                </div>
                <div className="panel__body">
                    <div className="grid grid--1-1" style={{ gap: "28px" }}>
                        <div>
                            {branchPositions.slice(0, Math.ceil(branchPositions.length / 2)).map((bp, idx) => (
                                <div key={idx} className="bar-row">
                                    <div className="bar-top">
                                        <span>{bp.branch_name} <small style={{ color: "var(--muted)" }}>({bp.vault_name})</small></span>
                                        <b>{bp.balance_formatted}</b>
                                    </div>
                                    <div className="bar">
                                        <i style={{ width: `${bp.percentage}%`, background: bp.color_gradient }}></i>
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div>
                            {branchPositions.slice(Math.ceil(branchPositions.length / 2)).map((bp, idx) => (
                                <div key={idx} className="bar-row">
                                    <div className="bar-top">
                                        <span>{bp.branch_name} <small style={{ color: "var(--muted)" }}>({bp.vault_name})</small></span>
                                        <b>{bp.balance_formatted}</b>
                                    </div>
                                    <div className="bar">
                                        <i style={{ width: `${bp.percentage}%`, background: bp.color_gradient }}></i>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};

export default DashboardPage;
