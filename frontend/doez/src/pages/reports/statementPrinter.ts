import type { ReportDataResponse } from "../../api/reports";
import type { AccountingEquationSummary, TrialBalanceEquality } from "./types";

interface PrintStatementOptions {
    reportData: ReportDataResponse;
    processedRows: Array<Record<string, any>>;
    orientation: "portrait" | "landscape";
    accountingEquation?: AccountingEquationSummary;
    trialBalanceEquality?: TrialBalanceEquality;
    user?: {
        institution_name?: string;
        institution_code?: string;
        institution_logo?: string;
        department_name?: string;
        employee_name?: string;
        username?: string;
    } | null;
    activeParameters?: Record<string, any>;
}

export function printBankingStatement(options: PrintStatementOptions): void {
    const {
        reportData,
        processedRows,
        orientation,
        accountingEquation,
        trialBalanceEquality,
        user,
        activeParameters = {},
    } = options;

    const win = window.open("", "_blank");
    if (!win) {
        window.print();
        return;
    }

    const instName = user?.institution_name || "DOEZ CORE BANKING SYSTEM";
    const instLogo = user?.institution_logo || "";
    const instCode = user?.institution_code ? `INSTITUTION CODE: ${user.institution_code} · ` : "";
    const deptName = user?.department_name ? `${user.department_name} · ` : "";
    const repName = reportData.report_name || "Official Core Banking Statement";
    const repCode = reportData.report_code || "REPORT";
    const tableFontSize = orientation === "landscape" ? "8pt" : "8.5pt";
    const tablePadding = orientation === "landscape" ? "3.5px 5px" : "4.5px 6px";
    const cols = reportData.columns;

    const paramPills = Object.entries(activeParameters)
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `<span class="param-badge"><strong>${k.replace(/_/g, " ")}:</strong> ${String(v)}</span>`)
        .join("");

    const kpiCardsHtml = (reportData.summary_kpis || [])
        .map(
            (kpi) => `
            <div class="kpi-card">
                <div class="kpi-lbl">${kpi.label || ""}</div>
                <div class="kpi-val">${kpi.formatted || (typeof kpi.value === "number" ? kpi.value.toLocaleString() : String(kpi.value ?? "—"))}</div>
            </div>
        `
        )
        .join("");

    const theadHtml = `
        <thead>
            <tr>
                ${cols.map((c) => `<th class="text-${c.align || "left"}">${c.label || c.key}</th>`).join("")}
            </tr>
        </thead>
    `;

    const isBalanceSheet = accountingEquation?.isBalanceSheet;
    let tbodyRowsHtml = "";

    if (isBalanceSheet) {
        const assetAccounts = processedRows.filter(
            (r) => (r.category || r.type || "").toUpperCase() === "ASSET" || String(r.account_code || "").startsWith("1")
        );
        const liabAccounts = processedRows.filter(
            (r) => (r.category || r.type || "").toUpperCase() === "LIABILITY" || String(r.account_code || "").startsWith("2")
        );
        const equityAccounts = processedRows.filter(
            (r) => (r.category || r.type || "").toUpperCase() === "EQUITY" || String(r.account_code || "").startsWith("3")
        );

        const renderSection = (title: string, accounts: typeof processedRows, total: number) => {
            let sectionHtml = `
                <tr class="is-section-header">
                    <td colspan="${cols.length}" style="padding: 6px 10px; font-weight: 800; background: #f1f5f9; border-top: 1.5px solid #334155; border-bottom: 1.5px solid #334155;">
                        <div style="display:flex; justify-content:space-between;">
                            <span>${title.toUpperCase()}</span>
                            <span>TOTAL: ${total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                    </td>
                </tr>
            `;
            accounts.forEach((r, idx) => {
                const isStriped = idx % 2 === 1;
                sectionHtml += `
                    <tr style="${isStriped ? "background:#fafbfc;" : ""}">
                        ${cols
                            .map((col) => {
                                const val = r[col.key];
                                const isNum = col.type === "currency" || col.type === "number" || typeof val === "number";
                                const align = col.align || (isNum ? "right" : "left");
                                const displayVal =
                                    val === null || val === undefined || val === ""
                                        ? "—"
                                        : typeof val === "number"
                                        ? val.toLocaleString(undefined, { minimumFractionDigits: col.type === "currency" ? 2 : 0, maximumFractionDigits: 2 })
                                        : String(val);
                                return `<td class="text-${align}">${displayVal}</td>`;
                            })
                            .join("")}
                    </tr>
                `;
            });
            return sectionHtml;
        };

        tbodyRowsHtml += renderSection("1. Assets", assetAccounts, accountingEquation.totalAssets);
        tbodyRowsHtml += renderSection("2. Liabilities", liabAccounts, accountingEquation.totalLiabilities);
        tbodyRowsHtml += renderSection("3. Shareholder Equity & Reserves", equityAccounts, accountingEquation.totalEquity);
    } else {
        processedRows.forEach((row, idx) => {
            const isSubtotal = row.is_subtotal || row.is_total || row.account_code === "TOTAL" || String(row.account_name || "").toUpperCase().includes("TOTAL");
            const isSection = row.is_section || row.is_header;
            const isStriped = !isSubtotal && !isSection && idx % 2 === 1;

            let rowStyle = isStriped ? "background:#fafbfc;" : "";
            if (isSubtotal) {
                rowStyle = "background:#f8fafc; font-weight:800; border-top:1.5px solid #0f172a; border-bottom:2px solid #0f172a;";
            }

            tbodyRowsHtml += `
                <tr style="${rowStyle}">
                    ${cols
                        .map((col) => {
                            const val = row[col.key];
                            const isNum = col.type === "currency" || col.type === "number" || typeof val === "number";
                            const align = col.align || (isNum ? "right" : "left");
                            const displayVal =
                                val === null || val === undefined || val === ""
                                    ? "—"
                                    : typeof val === "number"
                                    ? val.toLocaleString(undefined, { minimumFractionDigits: col.type === "currency" ? 2 : 0, maximumFractionDigits: 2 })
                                    : String(val);
                            return `<td class="text-${align}">${displayVal}</td>`;
                        })
                        .join("")}
                </tr>
            `;
        });
    }

    const htmlContent = `
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <title>${repName} - ${instName}</title>
            <style>
                @page {
                    size: A4 ${orientation};
                    margin: 12mm 10mm 15mm 10mm;
                    @bottom-right { content: "Page " counter(page) " of " counter(pages); }
                }
                * { box-sizing: border-box; margin: 0; padding: 0; }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                    color: #0f172a;
                    background: #ffffff;
                    padding: 8px 12px;
                    line-height: 1.35;
                    font-size: 9pt;
                    -webkit-print-color-adjust: exact;
                    print-color-adjust: exact;
                }
                .header-wrapper {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    border-bottom: 2.5px solid #0f172a;
                    padding-bottom: 12px;
                    margin-bottom: 14px;
                }
                .brand-title {
                    font-size: 14pt;
                    font-weight: 800;
                    letter-spacing: -0.02em;
                    color: #0f172a;
                    text-transform: uppercase;
                }
                .report-title {
                    font-size: 12pt;
                    font-weight: 700;
                    color: #2563eb;
                    margin-top: 2px;
                }
                .meta-table {
                    text-align: right;
                    font-size: 8pt;
                    color: #475569;
                    line-height: 1.4;
                }
                .kpi-container {
                    display: flex;
                    gap: 10px;
                    margin-bottom: 14px;
                    flex-wrap: wrap;
                }
                .kpi-card {
                    flex: 1 1 120px;
                    background: #f8fafc;
                    border: 1px solid #cbd5e1;
                    border-radius: 4px;
                    padding: 6px 8px;
                }
                .kpi-lbl {
                    font-size: 7.5pt;
                    text-transform: uppercase;
                    color: #64748b;
                    font-weight: 600;
                }
                .kpi-val {
                    font-size: 10pt;
                    font-weight: 800;
                    color: #0f172a;
                    font-variant-numeric: tabular-nums;
                }
                .data-table {
                    width: 100%;
                    border-collapse: collapse;
                    font-size: ${tableFontSize};
                }
                .data-table th {
                    background: #0f172a;
                    color: #ffffff;
                    font-weight: 700;
                    text-transform: uppercase;
                    padding: ${tablePadding};
                    font-size: 7.5pt;
                    letter-spacing: 0.03em;
                }
                .data-table td {
                    padding: ${tablePadding};
                    border-bottom: 1px solid #e2e8f0;
                    font-variant-numeric: tabular-nums;
                }
                .text-left { text-align: left; }
                .text-right { text-align: right; }
                .text-center { text-align: center; }
                .param-badge {
                    display: inline-block;
                    background: #f1f5f9;
                    border: 1px solid #cbd5e1;
                    padding: 2px 6px;
                    border-radius: 3px;
                    font-size: 7.5pt;
                    margin-right: 4px;
                    margin-bottom: 4px;
                }
                .signature-section {
                    margin-top: 36px;
                    display: flex;
                    justify-content: space-between;
                    page-break-inside: avoid;
                    padding-top: 16px;
                    border-top: 1px dashed #cbd5e1;
                }
                .sig-box {
                    width: 28%;
                    text-align: center;
                    font-size: 8pt;
                    color: #475569;
                }
                .sig-line {
                    border-bottom: 1px solid #0f172a;
                    margin-bottom: 6px;
                    height: 34px;
                }
                .print-actions-toolbar {
                    position: fixed;
                    top: 16px;
                    right: 16px;
                    display: flex;
                    gap: 8px;
                    background: #0f172a;
                    padding: 8px 12px;
                    border-radius: 8px;
                    box-shadow: 0 4px 16px rgba(0,0,0,0.3);
                    z-index: 9999;
                }
                .print-actions-toolbar button {
                    background: #2563eb;
                    color: #ffffff;
                    border: none;
                    padding: 6px 12px;
                    border-radius: 4px;
                    font-weight: 600;
                    cursor: pointer;
                    font-size: 12px;
                }
                @media print {
                    .print-actions-toolbar { display: none !important; }
                }
            </style>
        </head>
        <body>
            <div class="print-actions-toolbar">
                <button onclick="window.print()">🖨️ Print / Save as PDF</button>
                <button style="background:#475569;" onclick="window.close()">✕ Close</button>
            </div>

            <div class="header-wrapper">
                <div style="display:flex; align-items:center; gap:16px;">
                    ${instLogo ? `<img src="${instLogo}" alt="${instName}" style="max-height:56px; max-width:160px; object-fit:contain; background:transparent;" />` : ""}
                    <div>
                        <div class="brand-title">${instName}</div>
                        <div class="report-title">${repName}</div>
                        <div style="font-size:8pt; color:#64748b; margin-top:3px;">
                            ${instCode}${deptName}REPORT CODE: ${repCode}
                        </div>
                    </div>
                </div>
                <div class="meta-table">
                    <div><strong>Date Generated:</strong> ${new Date().toLocaleString()}</div>
                    <div><strong>Generated By:</strong> ${user?.employee_name || user?.username || "Authorized Staff"}</div>
                    <div><strong>Total Records:</strong> ${processedRows.length}</div>
                </div>
            </div>

            ${paramPills ? `<div style="margin-bottom:12px;">${paramPills}</div>` : ""}

            ${kpiCardsHtml ? `<div class="kpi-container">${kpiCardsHtml}</div>` : ""}

            <table class="data-table">
                ${theadHtml}
                <tbody>
                    ${tbodyRowsHtml}
                </tbody>
            </table>

            <div class="signature-section">
                <div class="sig-box">
                    <div class="sig-line"></div>
                    <div><strong>Prepared By</strong></div>
                    <div style="font-size:7pt;">${user?.employee_name || user?.username || "Officer"}</div>
                </div>
                <div class="sig-box">
                    <div class="sig-line"></div>
                    <div><strong>Verified & Reconciled By</strong></div>
                    <div style="font-size:7pt;">Internal Audit & Compliance</div>
                </div>
                <div class="sig-box">
                    <div class="sig-line"></div>
                    <div><strong>Authorizing Executive</strong></div>
                    <div style="font-size:7pt;">Branch Manager / CFO</div>
                </div>
            </div>

            <script>
                window.addEventListener("load", () => {
                    setTimeout(() => {
                        window.print();
                    }, 400);
                });
            </script>
        </body>
        </html>
    `;

    win.document.open();
    win.document.write(htmlContent);
    win.document.close();
}

