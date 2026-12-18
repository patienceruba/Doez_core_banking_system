import React, { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../api/loans";
import type {
    Loan,
    LoanProduct,
    LoanApplication,
    LoanPaymentSchedule,
    LoanProductCreatePayload,
    LoanApplicationCreatePayload,
    LoanCreatePayload,
} from "../api/loans";
import { InstitutionAPI } from "../api/institution";
import { ClientAPI } from "../api/clients";
import { AccountAPI } from "../api/accounts";
import { CurrencyAPI } from "../api/currencies";
import { GLAPI } from "../api/gl";
import { formatErrorMessage } from "../api/client";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { downloadBrandedCSV } from "../utils/csvExport";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    REPAYMENT_FREQUENCY_OPTIONS,
    getRepaymentFrequencyLabel,
    COLLATERAL_TYPE_OPTIONS,
    getCollateralTypeLabel,
    LOAN_INTEREST_METHOD_OPTIONS,
    getInterestMethodLabel,
    LOAN_PAYMENT_FLOW_OPTIONS,
    getPaymentFlowLabel,
    RELATIONSHIP_OPTIONS,
    getRelationshipLabel,
} from "../constants/cbsLookups";
import { CollateralRegistryTab } from "./loans/CollateralRegistryTab";
import { CollateralSettingsTab } from "./loans/CollateralSettingsTab";
import { IFRS9ImpairmentTab } from "./loans/IFRS9ImpairmentTab";

export const LoansPage: React.FC = () => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const { hasPermission, hasAnyPermission, isAdmin } = usePermissions();

    const canViewLoans = isAdmin || hasAnyPermission(["LOAN_LOAN_VIEW", "LOAN_LOANDISBURSEMENT_VIEW", "LOAN_DISBURSEMENT_VIEW", "LOAN_LOANREPAYMENT_VIEW", "LOAN_LOANSCHEDULE_VIEW"]);
    const canViewApps = isAdmin || hasAnyPermission(["LOAN_LOANAPPLICATION_VIEW", "LOAN_APPLICATION_VIEW", "LOAN_LOANAPPROVAL_VIEW", "LOAN_LOAN_VIEW"]);
    const canViewProducts = isAdmin || hasAnyPermission(["LOAN_LOANPRODUCT_VIEW", "PRODUCT_LOANPRODUCT_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW"]);
    const canViewCollateral = isAdmin || hasAnyPermission(["LOAN_COLLATERAL_VIEW", "LOAN_LOAN_VIEW", "LOAN_LOANAPPLICATION_VIEW"]);
    const canViewIFRS9 = isAdmin || hasAnyPermission(["LOAN_PROVISIONING_VIEW", "PROVISIONING_CLASSIFICATION_VIEW", "PROVISIONING_RUN_VIEW", "LOAN_LOAN_VIEW"]);

    const canCreateProduct = isAdmin || hasAnyPermission(["LOAN_LOANPRODUCT_CREATE", "PRODUCT_LOANPRODUCT_CREATE"]);
    const canCreateApp = isAdmin || hasAnyPermission(["LOAN_LOANAPPLICATION_CREATE", "LOAN_APPLICATION_CREATE"]);
    const canApproveApp = isAdmin || hasAnyPermission(["LOAN_LOANAPPROVAL_APPROVE", "LOAN_LOAN_APPROVE"]);
    const canBookLoan = isAdmin || hasPermission("LOAN_LOAN_CREATE");
    const canDisburseLoan = isAdmin || hasAnyPermission(["LOAN_LOANDISBURSEMENT_CREATE", "LOAN_LOANDISBURSEMENT_APPROVE", "LOAN_LOAN_DISBURSE"]);
    const canRepayLoan = isAdmin || hasAnyPermission(["LOAN_LOANREPAYMENT_CREATE", "LOAN_LOANREPAYMENT_APPROVE"]);
    const canManageLoanFee = isAdmin || hasAnyPermission(["LOAN_LOAN_UPDATE", "LOAN_LOANAPPLICATION_UPDATE", "TRANSACTION_FEE_CREATE", "TRANSACTION_FEE_UPDATE", "TRANSACTION_FEE_WAIVE"]);

    const [activeTab, setActiveTab] = useState<"loans" | "applications" | "products" | "collateral" | "collateral-settings" | "ifrs9">("loans");

    useEffect(() => {
        const tabAllowedMap: Record<typeof activeTab, boolean> = {
            loans: canViewLoans,
            applications: canViewApps,
            products: canViewProducts,
            collateral: canViewCollateral,
            "collateral-settings": canViewCollateral,
            ifrs9: canViewIFRS9,
        };
        if (!tabAllowedMap[activeTab]) {
            const firstAllowed = (Object.keys(tabAllowedMap) as Array<typeof activeTab>).find((k) => tabAllowedMap[k]);
            if (firstAllowed) {
                setActiveTab(firstAllowed);
            }
        }
    }, [activeTab, canViewLoans, canViewApps, canViewProducts, canViewCollateral, canViewIFRS9]);
    const [searchTerm, setSearchTerm] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    useEffect(() => {
        if (!selectedInstId) {
            if (user?.institution_id) {
                setSelectedInstId(user.institution_id);
            } else if (institutions.length > 0 && institutions[0]?.id) {
                setSelectedInstId(institutions[0].id);
            }
        }
    }, [institutions, selectedInstId, user?.institution_id]);

    // Fetch Currencies
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: CurrencyAPI.list,
    });

    // Fetch Clients for dropdowns
    const { data: clients = [] } = useQuery({
        queryKey: ["clients-all", selectedInstId],
        queryFn: () => ClientAPI.list({ institution_id: selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined, limit: 200 }),
    });

    // Fetch Accounts for disbursement linking
    const { data: accountsList = [] } = useQuery({
        queryKey: ["accounts-for-loans", selectedInstId],
        queryFn: () => AccountAPI.list({ institution_id: selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined, limit: 500 }),
    });

    // Fetch GL Accounts for product mapping
    const { data: glAccounts = [], isLoading: glLoading } = useQuery({
        queryKey: ["gl-accounts", selectedInstId],
        queryFn: () => GLAPI.listAccounts(selectedInstId && selectedInstId !== "ALL" ? { institution_id: selectedInstId } : {}),
    });

    const seedCoaMutation = useMutation({
        mutationFn: () => GLAPI.seedStandardCOA(selectedInstId, "RWF"),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["gl-accounts", selectedInstId] });
            alert("Standard Chart of Accounts seeded successfully!");
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    // Fetch Loans
    const { data: loans = [], isLoading: loansLoading, error: loansError, refetch: refetchLoans } = useQuery({
        queryKey: ["loans-list", selectedInstId],
        queryFn: () => LoanAPI.listLoans(selectedInstId && selectedInstId !== "ALL" ? { institution_id: selectedInstId } : undefined),
        enabled: canViewLoans,
    });

    // Fetch Applications
    const { data: applications = [], isLoading: appsLoading, error: appsError } = useQuery({
        queryKey: ["loan-applications-list", selectedInstId],
        queryFn: () => LoanAPI.listApplications(selectedInstId && selectedInstId !== "ALL" ? { institution_id: selectedInstId } : undefined),
        enabled: canViewApps,
    });

    // Fetch Loan Products
    const { data: products = [], isLoading: productsLoading, error: productsError } = useQuery({
        queryKey: ["loan-products-list", selectedInstId],
        queryFn: () => LoanAPI.listProducts(selectedInstId && selectedInstId !== "ALL" ? { institution_id: selectedInstId } : undefined),
        enabled: canViewProducts,
    });

    // Active Selection & Modal states
    const [showCreateProductModal, setShowCreateProductModal] = useState(false);
    const [showEditProductModal, setShowEditProductModal] = useState(false);
    const [showCreateAppModal, setShowCreateAppModal] = useState(false);
    const [showBookLoanModal, setShowBookLoanModal] = useState(false);
    const [showDisburseModal, setShowDisburseModal] = useState(false);
    const [showChargeFeeModal, setShowChargeFeeModal] = useState(false);
    const [showRepayModal, setShowRepayModal] = useState(false);
    const [showScheduleModal, setShowScheduleModal] = useState(false);
    const [showApproveModal, setShowApproveModal] = useState(false);

    const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);
    const [selectedApp, setSelectedApp] = useState<LoanApplication | null>(null);
    const [editingProduct, setEditingProduct] = useState<LoanProduct | null>(null);
    const [editProductForm, setEditProductForm] = useState<Partial<LoanProductCreatePayload>>({});
    const [recalcMethod, setRecalcMethod] = useState<string>("");

    // Repayment schedule query
    const { data: scheduleData, isLoading: scheduleLoading } = useQuery({
        queryKey: ["loan-schedule", selectedLoan?.id],
        queryFn: () => LoanAPI.getSchedule(selectedLoan!.id),
        enabled: !!selectedLoan && (showScheduleModal || showRepayModal || showChargeFeeModal),
    });

    // Auto-sync repayment amount with exact pending installment total when schedule loads
    useEffect(() => {
        if (showRepayModal && scheduleData?.lines && scheduleData.lines.length > 0) {
            const nextPending = scheduleData.lines.find((l) => l.status_code !== "PAID") || scheduleData.lines[0];
            if (nextPending) {
                const pDue = Math.max(0, Number(nextPending.principal_due) - Number(nextPending.principal_paid));
                const iDue = Math.max(0, Number(nextPending.interest_due) - Number(nextPending.interest_paid));
                const feesDue = Math.max(0, Number(nextPending.fees_due || 0) - Number(nextPending.fees_paid || 0));
                const fullDue = Math.round((pDue + iDue + feesDue) * 100) / 100;
                if (fullDue > 0) {
                    setRepayForm((prev) => ({
                        ...prev,
                        amount: fullDue,
                    }));
                }
            }
        }
    }, [scheduleData, showRepayModal]);

    // Form States
    const [productForm, setProductForm] = useState<Partial<LoanProductCreatePayload>>({
        code: "",
        name: "",
        description: "",
        currency_code: "RWF",
        interest_method_code: "DECLINING_BALANCE",
        interest_rate: 18,
        penalty_rate: 5,
        min_amount: 100000,
        max_amount: 50000000,
        min_term_months: 6,
        max_term_months: 60,
        grace_period_months: 0,
        repayment_frequency_code: "MTH",
        payment_flow: "PENALTIES_INTEREST_PRINCIPAL",
        requires_collateral: false,
        requires_guarantor: false,
        is_active: true,
    });

    const getClientDisplayName = (c: any): string => {
        if (!c) return "Client";
        const fullName = [c.f_name || c.first_name, c.middle_name, c.l_name || c.last_name].filter(Boolean).join(" ");
        if (fullName.trim()) return `${fullName.trim()} (${c.client_number || c.id?.slice(0, 8)})`;
        if (c.company_name) return `${c.company_name} (${c.client_number || c.id?.slice(0, 8)})`;
        if (c.name) return `${c.name} (${c.client_number || c.id?.slice(0, 8)})`;
        return c.client_number || "Client";
    };

    // Client and Product lookup maps
    const clientMap = useMemo(() => {
        const m = new Map<string, string>();
        clients.forEach((c) => {
            m.set(c.id, getClientDisplayName(c));
        });
        return m;
    }, [clients]);

    const productMap = useMemo(() => {
        const m = new Map<string, LoanProduct>();
        products.forEach((p) => m.set(p.id, p));
        return m;
    }, [products]);

    const [appSectionTab, setAppSectionTab] = useState<"terms" | "collateral" | "guarantors" | "docs">("terms");
    const [collateralsList, setCollateralsList] = useState<
        Array<{ type: string; description: string; value: number; valuationDate: string }>
    >([]);
    const [guarantorsList, setGuarantorsList] = useState<
        Array<{ clientId: string; amount: number; relationship: string; notes: string }>
    >([]);
    const [uploadedFiles, setUploadedFiles] = useState<
        Array<{ name: string; type: string; size: string; uploadedAt: string }>
    >([]);

    const [appForm, setAppForm] = useState<Partial<LoanApplicationCreatePayload>>({
        client_id: "",
        loan_product_id: "",
        requested_amount: 1000000,
        requested_term_months: 12,
        requested_rate: 18,
        purpose: "Business Expansion & Working Capital",
    });

    const [loanForm, setLoanForm] = useState<Partial<LoanCreatePayload>>({
        client_id: "",
        loan_product_id: "",
        loan_application_id: null,
        disbursement_account_id: null,
        principal_amount: 1000000,
        interest_rate: 18,
        interest_method_code: "DECLINING_BALANCE",
        term_months: 12,
        repayment_frequency_code: "MTH",
    });

    const [disburseForm, setDisburseForm] = useState({
        amount: 0,
        fee_amount: 0,
        fee_name: "Loan Processing & Origination Fee",
        deduct_fee_from_disbursement: true,
        disbursement_account_id: "",
        source_gl_account_id: "",
        notes: "Loan disbursed directly into client CASA account",
    });

    const [chargeFeeForm, setChargeFeeForm] = useState({
        amount: 5000,
        fee_name: "Loan Administration Fee",
        fee_code: "LOAN_FEE",
        account_id: "",
        notes: "Administrative fee assessed on active loan",
    });
    const [chargeFeeTab, setChargeFeeTab] = useState<"CORRECT" | "COLLECT">("CORRECT");
    const [feeCorrectionReason, setFeeCorrectionReason] = useState<string>("MANAGEMENT_APPROVAL");
    const [feeCorrectionAmount, setFeeCorrectionAmount] = useState<number>(0);

    const [repayForm, setRepayForm] = useState({
        amount: 0,
        repayment_account_id: "",
        currency_code: "RWF",
        channel_code: "TRANSFER",
        notes: "Regular scheduled monthly repayment",
        waive_interest: false,
    });

    const [appStatusFilter, setAppStatusFilter] = useState<string>("ACTIVE_PENDING");
    const [appSearchTerm, setAppSearchTerm] = useState<string>("");

    const [approvalDecision, setApprovalDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
    const [approvalComments, setApprovalComments] = useState("Credit risk verified and debt-service coverage ratio is adequate.");

    // Mutations
    const createProductMutation = useMutation({
        mutationFn: (payload: LoanProductCreatePayload) => LoanAPI.createProduct(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-products-list", selectedInstId] });
            setShowCreateProductModal(false);
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    const updateProductMutation = useMutation({
        mutationFn: (payload: { id: string; data: Partial<LoanProductCreatePayload> }) =>
            LoanAPI.updateProduct(payload.id, payload.data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-products-list", selectedInstId] });
            setShowEditProductModal(false);
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    const createAppMutation = useMutation({
        mutationFn: (payload: LoanApplicationCreatePayload) => LoanAPI.createApplication(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-applications-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["collaterals", selectedInstId] });
            setShowCreateAppModal(false);
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    const [actionBanner, setActionBanner] = useState<{ type: "success" | "error" | "warning"; message: string } | null>(null);

    const decideAppMutation = useMutation({
        mutationFn: (payload: { appId: string; decision: "APPROVED" | "REJECTED"; comments: string }) =>
            LoanAPI.decideApplication(payload.appId, {
                decision_code: payload.decision,
                approver_id: user?.id || "00000000-0000-0000-0000-000000000000",
                comments: payload.comments,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-applications-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["collaterals", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["ifrs9-report", selectedInstId] });
            setShowApproveModal(false);
            setActionBanner({
                type: "success",
                message: "Loan application approved! Loan has been automatically booked to the Portfolio in PENDING status and is ready for Disbursement.",
            });
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    const createLoanMutation = useMutation({
        mutationFn: (payload: LoanCreatePayload) => LoanAPI.createLoan(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            setShowBookLoanModal(false);
            setActionBanner({
                type: "success",
                message: "Loan booked successfully in PENDING status. Amortization schedule created. No loan account created yet until drawdown disbursement is funded.",
            });
        },
        onError: (err) => alert(formatErrorMessage(err)),
    });

    const disburseMutation = useMutation({
        mutationFn: (payload: {
            loanId: string;
            amount: number;
            fee_amount?: number;
            fee_name?: string;
            deduct_fee_from_disbursement?: boolean;
            disbursement_account_id?: string;
            source_gl_account_id?: string;
            notes?: string;
        }) =>
            LoanAPI.disburseLoan(payload.loanId, {
                amount: payload.amount,
                fee_amount: payload.fee_amount,
                fee_name: payload.fee_name,
                deduct_fee_from_disbursement: payload.deduct_fee_from_disbursement,
                disbursement_account_id: payload.disbursement_account_id || null,
                source_gl_account_id: payload.source_gl_account_id || null,
                notes: payload.notes,
            }),
        onSuccess: (data) => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["accounts-all", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-accounts", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            setShowDisburseModal(false);
            const feeTxt = Number(data?.fee_amount || 0) > 0 ? ` with ${formatMoney(data.fee_amount)} processing fee recorded in Journal Entries` : "";
            setActionBanner({
                type: "success",
                message: `Disbursement Successful: Loan funds recorded on client account${feeTxt}, and double-entry General Ledger journal entries posted.`,
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({
                type: "error",
                message: msg,
            });
            alert(msg);
        },
    });

    const chargeFeeMutation = useMutation({
        mutationFn: (payload: { loanId: string; amount: number; fee_name: string; fee_code?: string; account_id?: string; notes?: string }) =>
            LoanAPI.chargeFee(payload.loanId, {
                amount: payload.amount,
                fee_name: payload.fee_name,
                fee_code: payload.fee_code,
                account_id: payload.account_id || null,
                notes: payload.notes,
            }),
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loan-schedule", selectedLoan?.id] });
            qc.invalidateQueries({ queryKey: ["accounts-all", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-accounts", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            setShowChargeFeeModal(false);
            setActionBanner({
                type: "success",
                message: `Fee Charged: ${formatMoney(res.amount)} deducted from client CASA account and posted to Journal Entry ${res.journal_entry_number}.`,
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({ type: "error", message: msg });
            alert(msg);
        },
    });

    const correctFeeMutation = useMutation({
        mutationFn: (payload: {
            loanId: string;
            amount: number;
            correction_type?: "WAIVER" | "CHARGE" | string;
            fee_name?: string;
            reason_code?: string;
            reason_narrative?: string;
            account_id?: string | null;
        }) => LoanAPI.correctLoanFee(payload.loanId, payload),
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loan-schedule", selectedLoan?.id] });
            qc.invalidateQueries({ queryKey: ["accounts-all", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-accounts", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            setShowChargeFeeModal(false);
            setActionBanner({
                type: "success",
                message: res.correction_type === "WAIVER"
                    ? `Fee Concession Granted: ${formatMoney(res.amount)} waived on loan ${selectedLoan?.loan_number}. Remaining fee: ${formatMoney(res.remaining_fees_after)}.`
                    : `Fee Payment Charged: ${formatMoney(res.amount)} collected on loan ${selectedLoan?.loan_number}. Remaining fee: ${formatMoney(res.remaining_fees_after)}.`,
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({ type: "error", message: msg });
            alert(msg);
        },
    });

    const repayMutation = useMutation({
        mutationFn: (payload: { loanId: string; amount: number; repayment_account_id?: string; currency_code: string; channel_code?: string; notes?: string; waive_interest?: boolean }) =>
            LoanAPI.repayLoan(payload.loanId, {
                amount: payload.amount,
                repayment_account_id: payload.repayment_account_id || null,
                currency_code: payload.currency_code,
                channel_code: payload.channel_code,
                notes: payload.notes,
                waive_interest: payload.waive_interest,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["accounts-for-loans", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["accounts-all", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-accounts", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-summary", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            qc.invalidateQueries({ queryKey: ["gl-ledger"] });
            qc.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            qc.invalidateQueries({ queryKey: ["loan-schedule", selectedLoan?.id] });
            setShowRepayModal(false);
            setActionBanner({
                type: "success",
                message: "Loan Reimbursement Successful: Amount deducted from client's main deposit account and credited to loan account.",
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({
                type: "error",
                message: msg,
            });
            alert(msg);
        },
    });

    const regenerateScheduleMutation = useMutation({
        mutationFn: (payload: { loanId: string; rate?: number; method?: string }) =>
            LoanAPI.regenerateSchedule(payload.loanId, payload.rate, payload.method),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loan-schedule", selectedLoan?.id] });
            setActionBanner({
                type: "success",
                message: "Amortization schedule recalculated and updated successfully!",
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({
                type: "error",
                message: msg,
            });
            alert(msg);
        },
    });

    const seedLoansMutation = useMutation({
        mutationFn: () => LoanAPI.seedLoans(),
        onSuccess: (data) => {
            qc.invalidateQueries({ queryKey: ["loan-products-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loans-list", selectedInstId] });
            qc.invalidateQueries({ queryKey: ["loan-applications-list", selectedInstId] });
            setActionBanner({
                type: "success",
                message: `Successfully provisioned ${data.products_created} standard loan products and ${data.loans_created} active demo loans! Total active portfolio: ${data.total_active_loans} loans.`,
            });
        },
        onError: (err) => {
            alert(formatErrorMessage(err));
        },
    });

    // Formatting & Helpers
    const formatMoney = (val?: number | string | null) => {
        const num = Number(val || 0);
        return new Intl.NumberFormat("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(num);
    };

    const formatRate = (val?: number | string | null) => {
        const num = Number(val || 0);
        return `${parseFloat(num.toFixed(4))}%`;
    };

    const getStatusColor = (st: string) => {
        switch (st?.toUpperCase()) {
            case "ACTIVE":
            case "APPROVED":
            case "PAID":
                return "green";
            case "PENDING":
            case "PENDING_APPROVAL":
            case "DRAFT":
            case "SUBMITTED":
                return "blue";
            case "DELINQUENT":
            case "OVERDUE":
            case "REJECTED":
            case "DEFAULT":
                return "red";
            case "CLOSED":
            case "PARTIALLY_PAID":
                return "gray";
            default:
                return "gray";
        }
    };


    // KPI Metrics
    const totalPrincipal = loans.reduce((acc, l) => acc + Number(l.principal_amount || 0), 0);
    const totalOutstanding = loans.reduce((acc, l) => acc + Number(l.outstanding_principal || 0), 0);
    const totalRepaidPrincipal = loans.reduce((acc, l) => acc + Number(l.total_principal_paid || 0), 0);
    const totalInterestEarned = loans.reduce((acc, l) => acc + Number(l.total_interest_paid || 0), 0);
    const totalAccruedInterestToday = loans.reduce(
        (acc, l) => acc + Number(l.accrual_summary?.accrued_interest_payable_today ?? l.outstanding_interest ?? 0),
        0
    );
    const delinquentLoans = loans.filter((l) => Number(l.days_past_due || 0) > 0 || l.status_code === "DELINQUENT");

    // Filtered Loans
    const filteredLoans = loans.filter((l) => {
        const clientName = clientMap.get(l.client_id) || "";
        const s = searchTerm.trim().toLowerCase();
        const matchesSearch =
            !s ||
            (l.loan_number || "").toLowerCase().includes(s) ||
            clientName.toLowerCase().includes(s);
        const matchesStatus =
            statusFilter === "ALL" ||
            (l.status_code || "").toUpperCase() === statusFilter.toUpperCase();
        return matchesSearch && matchesStatus;
    });

    // Filtered Applications (includes PENDING_APPROVAL, DRAFT, SUBMITTED, PENDING by default)
    const isPendingStatus = (st: string) => ["DRAFT", "SUBMITTED", "PENDING", "PENDING_APPROVAL"].includes(st?.toUpperCase());
    const activeApplications = applications.filter((a: LoanApplication) => isPendingStatus(a.status_code));
    const filteredApplications = applications.filter((app: LoanApplication) => {
        const clientName = clientMap.get(app.client_id) || "";
        const matchesSearch =
            app.application_number.toLowerCase().includes(appSearchTerm.toLowerCase()) ||
            clientName.toLowerCase().includes(appSearchTerm.toLowerCase()) ||
            (app.purpose || "").toLowerCase().includes(appSearchTerm.toLowerCase());

        if (!matchesSearch) return false;

        if (appStatusFilter === "ACTIVE_PENDING") {
            return isPendingStatus(app.status_code);
        }
        if (appStatusFilter === "ALL") {
            return true;
        }
        return app.status_code === appStatusFilter;
    });

    return (
        <div className="p-4 sm:p-6 w-full max-w-[1600px] mx-auto space-y-6">
            {/* Top Bar Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl shadow-sm border border-slate-200/80">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white text-2xl shadow-md shadow-emerald-500/20">
                        💸
                    </div>
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Loans & Credit Management</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                Portfolio & Amortization
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Manage credit products, loan origination, multi-tier approvals, disbursements, and waterfall repayments.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-64">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="bg-slate-50 font-medium text-xs py-1.5"
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name} ({i.code})
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    {canCreateProduct && (
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setProductForm({
                                    institution_id: selectedInstId,
                                    code: "",
                                    name: "",
                                    currency_code: "RWF",
                                    interest_method_code: "DECLINING_BALANCE",
                                    interest_rate: 18,
                                    penalty_rate: 5,
                                    min_amount: 100000,
                                    max_amount: 50000000,
                                    min_term_months: 6,
                                    max_term_months: 60,
                                    grace_period_months: 0,
                                    repayment_frequency_code: "MTH",
                                    requires_collateral: false,
                                    requires_guarantor: false,
                                    is_active: true,
                                });
                                setShowCreateProductModal(true);
                            }}
                            className="text-xs py-2 px-3.5 border-slate-200 text-slate-700 hover:bg-slate-100 flex items-center gap-1.5 font-medium"
                        >
                            <span>⚙️</span>
                            <span>New Product</span>
                        </Button>
                    )}

                    {canCreateApp && (
                        <Button
                            variant="ghost"
                            disabled={products.length === 0}
                            title={products.length === 0 ? "Cannot apply for loan: No loan products exist. Please create a loan product first." : ""}
                            onClick={() => {
                                if (products.length === 0) {
                                    alert("Cannot apply for loan: No loan products exist. Please create a loan product first.");
                                    return;
                                }
                                setAppForm({
                                    institution_id: selectedInstId,
                                    client_id: clients[0]?.id || "",
                                    loan_product_id: products[0]?.id || "",
                                    requested_amount: 1000000,
                                    requested_term_months: 12,
                                    requested_rate: 18,
                                    purpose: "Business Capital",
                                });
                                setShowCreateAppModal(true);
                            }}
                            className={`text-xs py-2 px-3.5 border-slate-200 flex items-center gap-1.5 font-medium ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-slate-50 text-slate-400" : "text-slate-700 hover:bg-slate-100"}`}
                        >
                            <span>📄</span>
                            <span>New Application</span>
                        </Button>
                    )}

                    {canBookLoan && (
                        <Button
                            disabled={products.length === 0}
                            title={products.length === 0 ? "Cannot book loan: No loan products exist. Please create a loan product first." : ""}
                            onClick={() => {
                                if (products.length === 0) {
                                    alert("Cannot book loan: No loan products exist. Please create a loan product first.");
                                    return;
                                }
                                setLoanForm({
                                    institution_id: selectedInstId,
                                    client_id: clients[0]?.id || "",
                                    loan_product_id: products[0]?.id || "",
                                    principal_amount: 1000000,
                                    interest_rate: 18,
                                    term_months: 12,
                                    repayment_frequency_code: "MTH",
                                });
                                setShowBookLoanModal(true);
                            }}
                            className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-slate-300 text-slate-500 shadow-none" : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25"}`}
                        >
                            <span>➕</span>
                            <span>Book New Loan</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* No Products Available Warning Banner */}
            {canViewProducts && products.length === 0 && !productsLoading && !productsError && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2.5">
                        <span className="text-xl">⚠️</span>
                        <div>
                            <p className="font-bold text-sm text-amber-950">No Loan Products Configured</p>
                            <p className="text-amber-800 mt-0.5">
                                You cannot submit loan applications or book loans because no loan products are configured for this institution.
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {(canCreateProduct || canBookLoan) && (
                            <Button
                                onClick={() => seedLoansMutation.mutate()}
                                disabled={seedLoansMutation.isPending}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-1.5 px-3 font-semibold whitespace-nowrap shadow-sm flex items-center gap-1.5"
                            >
                                <span>✨</span>
                                <span>{seedLoansMutation.isPending ? "Provisioning..." : "Auto-Seed Standard Portfolio"}</span>
                            </Button>
                        )}
                        {canCreateProduct && (
                            <Button
                                onClick={() => {
                                    setProductForm({
                                        code: "",
                                        name: "",
                                        description: "",
                                        currency_code: "RWF",
                                        interest_method_code: "DECLINING_BALANCE",
                                        interest_rate: 18,
                                        penalty_rate: 5,
                                        min_amount: 100000,
                                        max_amount: 50000000,
                                        min_term_months: 6,
                                        max_term_months: 60,
                                        grace_period_months: 0,
                                        repayment_frequency_code: "MTH",
                                        requires_collateral: false,
                                        requires_guarantor: false,
                                        is_active: true,
                                    });
                                    setShowCreateProductModal(true);
                                }}
                                className="bg-amber-600 hover:bg-amber-700 text-white text-xs py-1.5 px-3 font-semibold whitespace-nowrap shadow-sm"
                            >
                                + Create Custom Product
                            </Button>
                        )}
                    </div>
                </div>
            )}

            {/* Action Notification Banner */}
            {actionBanner && (
                <div
                    className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-medium transition-all ${actionBanner.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : actionBanner.type === "error"
                            ? "bg-rose-50 border-rose-200 text-rose-900"
                            : "bg-amber-50 border-amber-200 text-amber-900"
                        }`}
                >
                    <div className="flex items-center gap-2">
                        <span>{actionBanner.type === "success" ? "✅" : actionBanner.type === "error" ? "❌" : "⚠️"}</span>
                        <span>{actionBanner.message}</span>
                    </div>
                    <button
                        onClick={() => setActionBanner(null)}
                        className="text-slate-400 hover:text-slate-700 font-bold ml-3 text-sm"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* KPI Financial Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {/* Total Portfolio Disbursed */}
                <Card className="p-4 bg-gradient-to-br from-emerald-50/90 via-white to-emerald-50/40 border-emerald-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-emerald-800 font-bold uppercase tracking-wider mb-1">
                        <span>Total Portfolio Disbursed</span>
                        <span className="text-base">💼</span>
                    </div>
                    <div className="text-2xl font-black text-emerald-950 mt-1">
                        {loansLoading ? "..." : formatMoney(totalPrincipal)}
                    </div>
                    <div className="text-[11px] text-emerald-700 font-medium mt-1.5 flex items-center gap-1.5">
                        <span>{loans.length} Total Loans</span>
                    </div>
                </Card>

                {/* Outstanding Principal */}
                <Card className="p-4 bg-gradient-to-br from-blue-50/80 via-white to-blue-50/30 border-blue-200/70 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-blue-800 font-bold uppercase tracking-wider mb-1">
                        <span>Active Outstanding</span>
                        <span className="text-base">📊</span>
                    </div>
                    <div className="text-2xl font-black text-blue-950 mt-1">
                        {loansLoading ? "..." : formatMoney(totalOutstanding)}
                    </div>
                    <div className="text-[11px] text-blue-600 font-medium mt-1.5">
                        <span>Recoverable Asset</span>
                    </div>
                </Card>

                {/* Principal Recovered */}
                <Card className="p-4 bg-gradient-to-br from-teal-50/80 via-white to-teal-50/30 border-teal-200/70 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-teal-800 font-bold uppercase tracking-wider mb-1">
                        <span>Principal Repaid</span>
                        <span className="text-base">✅</span>
                    </div>
                    <div className="text-2xl font-black text-teal-950 mt-1">
                        {loansLoading ? "..." : formatMoney(totalRepaidPrincipal)}
                    </div>
                    <div className="text-[11px] text-teal-700 font-medium mt-1.5 flex items-center justify-between">
                        <span>Principal Recovered</span>
                        <span className="text-[10px] bg-teal-100/80 text-teal-900 px-1.5 py-0.5 rounded font-bold">
                            Total Cash: {formatMoney(totalRepaidPrincipal + totalInterestEarned)}
                        </span>
                    </div>
                </Card>

                {/* Interest Income Collected */}
                <Card className="p-4 bg-gradient-to-br from-indigo-50/80 via-white to-indigo-50/30 border-indigo-200/70 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-indigo-800 font-bold uppercase tracking-wider mb-1">
                        <span>Interest Income</span>
                        <span className="text-base">📈</span>
                    </div>
                    <div className="text-2xl font-black text-indigo-950 mt-1">
                        {loansLoading ? "..." : formatMoney(totalInterestEarned)}
                    </div>
                    <div className="text-[11px] text-indigo-700 font-medium mt-1.5 flex items-center justify-between">
                        <span>Earned Profit Revenue</span>
                        {totalAccruedInterestToday > 0 && (
                            <span
                                className="text-[10px] bg-indigo-100 text-indigo-900 px-1.5 py-0.5 rounded font-bold cursor-help"
                                title="Unbilled linear interest accrued across the active loan portfolio up to today"
                            >
                                +{formatMoney(totalAccruedInterestToday)} unbilled
                            </span>
                        )}
                    </div>
                </Card>

                {/* Delinquency / DPD Alert */}
                <Card className="p-4 bg-gradient-to-br from-rose-50/80 via-white to-rose-50/30 border-rose-200/70 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-rose-800 font-bold uppercase tracking-wider mb-1">
                        <span>At-Risk Delinquency</span>
                        <span className="text-base">⚠️</span>
                    </div>
                    <div className="text-xl font-extrabold text-rose-950 mt-1">
                        {loansLoading ? "..." : delinquentLoans.length}
                    </div>
                    <div className="text-[11px] text-rose-700 font-medium mt-1.5">
                        <span>Loans with DPD &gt; 0</span>
                    </div>
                </Card>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center justify-between border-b border-slate-200">
                <div className="flex gap-2 text-xs font-bold">
                    {canViewLoans && (
                        <button
                            onClick={() => setActiveTab("loans")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "loans"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>💼</span>
                            <span>Loan Portfolio ({loans.length})</span>
                        </button>
                    )}

                    {canViewApps && (
                        <button
                            onClick={() => setActiveTab("applications")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "applications"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>📑</span>
                            <span>Applications & Approvals ({activeApplications.length})</span>
                        </button>
                    )}

                    {canViewProducts && (
                        <button
                            onClick={() => setActiveTab("products")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "products"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>⚙️</span>
                            <span>Credit Products Catalog ({products.length})</span>
                        </button>
                    )}

                    {canViewCollateral && (
                        <button
                            onClick={() => setActiveTab("collateral")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "collateral"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>🛡️</span>
                            <span>Collateral Registry</span>
                        </button>
                    )}

                    {canViewCollateral && (
                        <button
                            onClick={() => setActiveTab("collateral-settings")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "collateral-settings"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>⚖️</span>
                            <span>Collateral Settings & Preferences</span>
                        </button>
                    )}

                    {canViewIFRS9 && (
                        <button
                            onClick={() => setActiveTab("ifrs9")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "ifrs9"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                                }`}
                        >
                            <span>📊</span>
                            <span>IFRS 9 ECL & Impairment</span>
                        </button>
                    )}
                </div>

                {activeTab === "loans" && (
                    <div className="flex items-center gap-3 pb-2">
                        <Input
                            placeholder="Search by loan # or client name..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-64 text-xs py-1.5"
                        />
                        <Select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="text-xs py-1.5"
                        >
                            <option value="ALL">All Statuses</option>
                            <option value="ACTIVE">ACTIVE</option>
                            <option value="PENDING">PENDING</option>
                            <option value="DELINQUENT">DELINQUENT</option>
                            <option value="CLOSED">CLOSED</option>
                        </Select>
                    </div>
                )}

                {activeTab === "applications" && (
                    <div className="flex items-center gap-3 pb-2">
                        <Input
                            placeholder="Search applications or purpose..."
                            value={appSearchTerm}
                            onChange={(e) => setAppSearchTerm(e.target.value)}
                            className="w-64 text-xs py-1.5"
                        />
                        <Select
                            value={appStatusFilter}
                            onChange={(e) => setAppStatusFilter(e.target.value)}
                            className="text-xs py-1.5 font-medium"
                        >
                            <option value="ACTIVE_PENDING">Pending Review ({activeApplications.length})</option>
                            <option value="APPROVED">Approved & Booked</option>
                            <option value="REJECTED">Rejected</option>
                            <option value="DISBURSED">Disbursed</option>
                            <option value="ALL">All Applications ({applications.length})</option>
                        </Select>
                    </div>
                )}
            </div>

            {/* TAB 1: LOANS PORTFOLIO TABLE */}
            {activeTab === "loans" && (
                <Card className="overflow-hidden border-slate-200">
                    {loansLoading ? (
                        <Spinner label="Loading loan portfolio..." />
                    ) : loansError ? (
                        <div className="p-12 text-center space-y-4">
                            <div className="text-4xl text-rose-500">⚠️</div>
                            <div>
                                <p className="text-sm font-semibold text-rose-700">Failed to load loan portfolio</p>
                                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                                    {formatErrorMessage(loansError)}
                                </p>
                            </div>
                            <div className="flex items-center justify-center gap-3">
                                <Button
                                    onClick={() => refetchLoans()}
                                    className="bg-slate-800 hover:bg-slate-900 text-white text-xs py-1.5 px-4 font-semibold rounded-lg shadow-sm"
                                >
                                    🔄 Retry Loading
                                </Button>
                            </div>
                        </div>
                    ) : filteredLoans.length === 0 ? (
                        <div className="p-12 text-center space-y-4">
                            <div className="text-4xl">💸</div>
                            <div>
                                <p className="text-sm font-semibold text-slate-700">No active loans found matching criteria.</p>
                                {canBookLoan && (
                                    <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                                        Click <strong>"Book New Loan"</strong> to issue a loan or auto-seed standard loan products and active demo loans.
                                    </p>
                                )}
                            </div>
                            {(canCreateProduct || canBookLoan) && (
                                <div className="flex items-center justify-center gap-3">
                                    <Button
                                        onClick={() => seedLoansMutation.mutate()}
                                        disabled={seedLoansMutation.isPending}
                                        className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs py-2 px-4 font-semibold shadow-md shadow-emerald-500/20 flex items-center gap-2"
                                    >
                                        <span>✨</span>
                                        <span>{seedLoansMutation.isPending ? "Provisioning..." : "Auto-Seed Standard Loan Portfolio"}</span>
                                    </Button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs text-slate-600">
                                <thead className="bg-slate-100 text-slate-700 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-200">
                                    <tr>
                                        <th className="p-3">Loan Number</th>
                                        <th className="p-3">Borrower / Client</th>
                                        <th className="p-3">Product</th>
                                        <th className="p-3 text-right">Principal</th>
                                        <th className="p-3 text-right">Rate / Term</th>
                                        <th className="p-3 text-right">Outstanding</th>
                                        <th className="p-3 text-right">Paid to Date</th>
                                        <th className="p-3 text-center">DPD</th>
                                        <th className="p-3">Status</th>
                                        <th className="p-3 text-center">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredLoans.map((loan) => {
                                        const clientName = clientMap.get(loan.client_id) || "Client";
                                        const prod = productMap.get(loan.loan_product_id);
                                        return (
                                            <tr key={loan.id} className="hover:bg-slate-50/80 transition">
                                                <td className="p-3 font-bold text-slate-900 font-mono">
                                                    {loan.loan_number}
                                                </td>
                                                <td className="p-3 font-semibold text-slate-800">
                                                    {clientName}
                                                </td>
                                                <td className="p-3 text-slate-600">
                                                    {prod?.name || "Loan Product"}
                                                </td>
                                                <td className="p-3 text-right font-bold text-slate-900">
                                                    {formatMoney(loan.principal_amount)} {loan.currency_code}
                                                </td>
                                                <td className="p-3 text-right text-slate-600">
                                                    <span className="font-semibold text-emerald-700">{formatRate(loan.interest_rate)}</span> / {loan.term_months}m
                                                </td>
                                                <td className="p-3 text-right">
                                                    <span className="font-extrabold text-blue-700 block">{formatMoney(loan.outstanding_principal)}</span>
                                                    {loan.disbursement_date && (loan.status_code === "ACTIVE" || loan.status_code === "DELINQUENT") && loan.accrual_summary && Number(loan.accrual_summary.accrued_interest_payable_today || 0) > 0 ? (
                                                        <span
                                                            className="text-[10px] text-indigo-700 font-semibold bg-indigo-50 hover:bg-indigo-100 px-1.5 py-0.5 rounded border border-indigo-200/80 cursor-help inline-flex items-center gap-1 mt-0.5"
                                                            title={`Active Cycle #${loan.accrual_summary.current_cycle_installment} (${loan.accrual_summary.cycle_start_date} → ${loan.accrual_summary.cycle_due_date}): ${loan.accrual_summary.days_elapsed}/${loan.accrual_summary.days_in_cycle} days elapsed. Accrued interest today: ${formatMoney(loan.accrual_summary.accrued_interest_payable_today)} (${formatMoney(loan.accrual_summary.daily_accrual_rate)}/day). Total payable today: ${formatMoney(loan.accrual_summary.total_payable_today)}.`}
                                                        >
                                                            <span>📈</span>
                                                            <span>+{formatMoney(loan.accrual_summary.accrued_interest_payable_today)} ({loan.accrual_summary.days_elapsed}d)</span>
                                                        </span>
                                                    ) : Number(loan.outstanding_interest || 0) > 0 ? (
                                                        <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/80 block mt-0.5">
                                                            +{formatMoney(loan.outstanding_interest)} int
                                                        </span>
                                                    ) : null}
                                                    {Number(loan.outstanding_fees || 0) > 0 ? (
                                                        <span className="text-[10px] text-amber-900 bg-amber-100/90 border border-amber-300 px-1.5 py-0.5 rounded font-bold block mt-0.5 shadow-xs" title="Remaining loan fee to be collected or corrected">
                                                            ⚡ Fee Due: {formatMoney(loan.outstanding_fees)}
                                                        </span>
                                                    ) : (Number(loan.total_fees_paid || 0) > 0 || Number(loan.total_fees_due || 0) > 0) ? (
                                                        <span className="text-[9px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded font-medium block mt-0.5">
                                                            ✓ Fee Cleared
                                                        </span>
                                                    ) : null}
                                                </td>
                                                <td className="p-3 text-right text-slate-700">
                                                    <span className="font-bold text-slate-900 block">{formatMoney(loan.total_principal_paid)}</span>
                                                    {Number(loan.total_interest_paid || 0) > 0 && (
                                                        <span className="text-[10px] text-teal-700 font-medium block">
                                                            Total: {formatMoney(Number(loan.total_principal_paid || 0) + Number(loan.total_interest_paid || 0))}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="p-3 text-center">
                                                    {!loan.disbursement_date || ["PENDING", "APPROVED", "DRAFT", "SUBMITTED"].includes(loan.status_code) ? (
                                                        <span className="text-slate-400 text-xs italic" title="Loan not yet disbursed; day counting inactive">-</span>
                                                    ) : loan.days_past_due > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                                            {loan.days_past_due}d
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">0d</span>
                                                    )}
                                                </td>
                                                <td className="p-3">
                                                    <div className="space-y-0.5">
                                                        <Badge color={getStatusColor(loan.status_code)}>
                                                            {loan.status_code}
                                                        </Badge>
                                                        <p className="text-[10px] text-slate-400 font-medium">
                                                            {loan.status_code === "PENDING"
                                                                ? "No Loan Acc Yet"
                                                                : loan.status_code === "ACTIVE"
                                                                    ? "Acc Created"
                                                                    : ""}
                                                        </p>
                                                    </div>
                                                </td>
                                                <td className="p-3">
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        {loan.status_code === "PENDING" && canDisburseLoan && (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    setSelectedLoan(loan);
                                                                    const prod = productMap.get(loan.loan_product_id);
                                                                    const defaultSource = prod?.funding_gl_account_id || glAccounts.find(g => g.account_category_code === "ASSET" && Number(g.balance || 0) >= Number(loan.principal_amount))?.id || glAccounts.find(g => g.account_category_code === "ASSET")?.id || "";
                                                                    const defaultFee = Math.round(Number(loan.principal_amount) * 0.02);
                                                                    setDisburseForm({
                                                                        amount: Number(loan.principal_amount),
                                                                        fee_amount: defaultFee,
                                                                        fee_name: "Loan Processing & Origination Fee",
                                                                        deduct_fee_from_disbursement: true,
                                                                        disbursement_account_id: loan.disbursement_account_id || accountsList.find(a => a.client_id === loan.client_id)?.id || "",
                                                                        source_gl_account_id: defaultSource,
                                                                        notes: "Loan disbursement to borrower account",
                                                                    });
                                                                    setShowDisburseModal(true);
                                                                }}
                                                                className="text-[11px] py-1 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                                            >
                                                                ⚡ Disburse
                                                            </Button>
                                                        )}

                                                        {loan.status_code === "ACTIVE" && canRepayLoan && (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    const borrowerAccounts = accountsList.filter((a) => {
                                                                        const isDisbAcc = loan.disbursement_account_id && a.id === loan.disbursement_account_id;
                                                                        const matchesHolder = a.holders?.some((h: any) => h.client_id === loan.client_id);
                                                                        const matchesProp = (a as any).client_id === loan.client_id || (a as any).primary_client_id === loan.client_id;
                                                                        const isCasa = a.account_type_code !== "LOAN" && (a as any).account_category !== "LOAN";
                                                                        const isActive = a.status_code === "ACTIVE";
                                                                        return (isDisbAcc || matchesHolder || matchesProp) && isCasa && isActive;
                                                                    });
                                                                    if (loan.disbursement_account_id) {
                                                                        const mainDisbAcc = accountsList.find(a => a.id === loan.disbursement_account_id && a.account_type_code !== "LOAN");
                                                                        if (mainDisbAcc && !borrowerAccounts.some(a => a.id === mainDisbAcc.id)) {
                                                                            borrowerAccounts.unshift(mainDisbAcc);
                                                                        }
                                                                    }
                                                                    const defaultAcc = loan.disbursement_account_id || borrowerAccounts[0]?.id || "";
                                                                    const monthlyPrinc = Number(loan.principal_amount) / Math.max(1, Number(loan.term_months));
                                                                    const monthlyInt = (Number(loan.outstanding_principal) * (Number(loan.interest_rate) / 100)) / 12;
                                                                    const fullMonthly = Math.round((monthlyPrinc + monthlyInt) * 100) / 100;
                                                                    const defaultAmount = Math.min(Number(loan.outstanding_principal) + Number(loan.outstanding_interest || monthlyInt), fullMonthly);

                                                                    setSelectedLoan(loan);
                                                                    setRepayForm({
                                                                        amount: defaultAmount,
                                                                        repayment_account_id: defaultAcc,
                                                                        currency_code: loan.currency_code,
                                                                        channel_code: "TRANSFER",
                                                                        notes: `Scheduled loan repayment for ${loan.loan_number}`,
                                                                    });
                                                                    setShowRepayModal(true);
                                                                }}
                                                                className="text-[11px] py-1 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
                                                            >
                                                                💵 Repay
                                                            </Button>
                                                        )}

                                                        {loan.status_code === "ACTIVE" && Number(loan.outstanding_fees || 0) > 0 && canManageLoanFee && (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    setSelectedLoan(loan);
                                                                    const clientCasa = accountsList.find(a => (a.client_id === loan.client_id || (a.holders && a.holders.some((h: any) => h.client_id === loan.client_id))) && a.account_type_code !== "LOAN" && a.status_code === "ACTIVE");
                                                                    const remFee = Number(loan.outstanding_fees || 0);
                                                                    setChargeFeeForm({
                                                                        amount: remFee > 0 ? remFee : 5000,
                                                                        fee_name: "Loan Administration Fee",
                                                                        fee_code: "LOAN_FEE",
                                                                        account_id: loan.disbursement_account_id || clientCasa?.id || "",
                                                                        notes: `Fee correction / concession on loan ${loan.loan_number}`,
                                                                    });
                                                                    setFeeCorrectionAmount(remFee > 0 ? remFee : 5000);
                                                                    setChargeFeeTab("CORRECT");
                                                                    setShowChargeFeeModal(true);
                                                                }}
                                                                className="text-[11px] py-1 px-2.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center gap-1 shadow-xs"
                                                                title={`Remaining fee to be corrected or charged: ${formatMoney(loan.outstanding_fees)}`}
                                                            >
                                                                <span>⚡ Fee</span>
                                                                <span className="bg-amber-800/40 px-1 py-0.2 rounded text-[10px] font-mono">{formatMoney(loan.outstanding_fees)}</span>
                                                            </Button>
                                                        )}
                                                        {loan.status_code === "ACTIVE" && Number(loan.outstanding_fees || 0) <= 0 && (Number(loan.total_fees_paid || 0) > 0 || Number(loan.total_fees_due || 0) > 0) && (
                                                            <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200/80 px-2 py-1 rounded-md inline-flex items-center gap-1" title="Loan fee has been corrected or paid in full">
                                                                <span>✓</span>
                                                                <span>Fee Settled</span>
                                                            </span>
                                                        )}

                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => {
                                                                setSelectedLoan(loan);
                                                                setShowScheduleModal(true);
                                                            }}
                                                            className="text-[11px] py-1 px-2 border-slate-200 hover:bg-slate-100"
                                                            title="View Payment Schedule"
                                                        >
                                                            📅 Schedule
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB 2: LOAN APPLICATIONS TABLE */}
            {activeTab === "applications" && (
                <Card className="overflow-hidden border-slate-200">
                    {appsLoading ? (
                        <Spinner label="Loading loan applications..." />
                    ) : filteredApplications.length === 0 ? (
                        <div className="p-12 text-center space-y-3">
                            <div className="text-4xl">📑</div>
                            <p className="text-sm font-semibold text-slate-700">No loan applications found matching criteria.</p>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto">
                                Disbursed loans are archived from this list. Click <strong>"New Application"</strong> to create a borrower loan request.
                            </p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs text-slate-600">
                                <thead className="bg-slate-100 text-slate-700 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-200">
                                    <tr>
                                        <th className="p-3">Application #</th>
                                        <th className="p-3">Client</th>
                                        <th className="p-3">Product</th>
                                        <th className="p-3 text-right">Requested Amount</th>
                                        <th className="p-3 text-right">Term</th>
                                        <th className="p-3">Purpose</th>
                                        <th className="p-3">Status</th>
                                        <th className="p-3 text-center">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredApplications.map((app: LoanApplication) => {
                                        const clientName = clientMap.get(app.client_id) || "Client";
                                        const prod = productMap.get(app.loan_product_id);
                                        return (
                                            <tr key={app.id} className="hover:bg-slate-50/80 transition">
                                                <td className="p-3 font-bold text-slate-900 font-mono">
                                                    {app.application_number}
                                                </td>
                                                <td className="p-3 font-semibold text-slate-800">{clientName}</td>
                                                <td className="p-3 text-slate-600">{prod?.name || "Product"}</td>
                                                <td className="p-3 text-right font-bold text-slate-900">
                                                    {formatMoney(app.requested_amount)}
                                                </td>
                                                <td className="p-3 text-right font-medium text-slate-700">
                                                    {app.requested_term_months} Months
                                                </td>
                                                <td className="p-3 text-slate-500 truncate max-w-xs">{app.purpose || "N/A"}</td>
                                                <td className="p-3">
                                                    <Badge color={getStatusColor(app.status_code)}>
                                                        {app.status_code}
                                                    </Badge>
                                                </td>
                                                <td className="p-3 text-center">
                                                    {isPendingStatus(app.status_code) ? (
                                                        app.created_by && user?.id && app.created_by === user.id ? (
                                                            <span
                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed inline-flex items-center gap-1"
                                                                title="Dual-Control: You originated this loan application. An independent credit officer or committee must review and decide."
                                                            >
                                                                🔒 Originator cannot approve
                                                            </span>
                                                        ) : canApproveApp ? (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    setSelectedApp(app);
                                                                    setApprovalDecision("APPROVED");
                                                                    setApprovalComments("Credit terms and collateral verified.");
                                                                    setShowApproveModal(true);
                                                                }}
                                                                className="text-xs py-1 px-2.5 bg-indigo-600 text-white font-medium hover:bg-indigo-700"
                                                            >
                                                                ⚖️ Review & Decide
                                                            </Button>
                                                        ) : null
                                                    ) : app.status_code === "APPROVED" && canBookLoan ? (
                                                        <Button
                                                            size="sm"
                                                            onClick={() => {
                                                                setLoanForm({
                                                                    institution_id: selectedInstId,
                                                                    client_id: app.client_id,
                                                                    loan_product_id: app.loan_product_id,
                                                                    loan_application_id: app.id,
                                                                    principal_amount: Number(app.requested_amount),
                                                                    interest_rate: Number(app.requested_rate || prod?.interest_rate || 18),
                                                                    term_months: app.requested_term_months,
                                                                    repayment_frequency_code: prod?.repayment_frequency_code || "MTH",
                                                                });
                                                                setShowBookLoanModal(true);
                                                            }}
                                                            className="text-xs py-1 px-2.5 bg-emerald-600 text-white"
                                                        >
                                                            🚀 Book as Loan
                                                        </Button>
                                                    ) : (
                                                        <span className="text-slate-400 text-xs italic">{app.status_code === "APPROVED" ? "Approved" : "Pending Review"}</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>
            )}

            {/* TAB 3: PRODUCTS CATALOG */}
            {activeTab === "products" && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {productsLoading ? (
                        <div className="col-span-full">
                            <Spinner label="Loading loan products..." />
                        </div>
                    ) : products.length === 0 ? (
                        <div className="col-span-full p-12 text-center bg-white rounded-2xl border border-slate-200">
                            <div className="text-4xl">⚙️</div>
                            <p className="text-sm font-semibold text-slate-700 mt-2">No loan products configured.</p>
                            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                                Click <strong>"New Product"</strong> to set up loan types and interest formulas.
                            </p>
                        </div>
                    ) : (
                        products.map((p) => (
                            <Card key={p.id} className="p-5 border-slate-200/90 shadow-sm space-y-4 relative overflow-hidden">
                                <div className="flex items-start justify-between">
                                    <div>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 uppercase font-mono">
                                            {p.code}
                                        </span>
                                        <h3 className="text-base font-bold text-slate-900 mt-1">{p.name}</h3>
                                        <p className="text-xs text-slate-500 line-clamp-2">{p.description || "General purpose credit facility"}</p>
                                    </div>
                                    <Badge color={p.is_active ? "green" : "gray"}>
                                        {p.is_active ? "ACTIVE" : "INACTIVE"}
                                    </Badge>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100">
                                    <div>
                                        <span className="text-[10px] text-slate-500 block uppercase font-medium">Interest Rate</span>
                                        <span className="font-extrabold text-emerald-700 text-sm">{p.interest_rate}% p.a.</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-slate-500 block uppercase font-medium">Penalty Rate</span>
                                        <span className="font-semibold text-rose-700 text-sm">{p.penalty_rate || 0}%</span>
                                    </div>
                                </div>

                                {/* Calculation Method & Payment Method Badges */}
                                <div className="p-3 bg-gradient-to-r from-indigo-50/70 to-slate-50 rounded-xl border border-indigo-100 space-y-2 text-xs">
                                    <div>
                                        <span className="text-[10px] text-indigo-700 font-bold uppercase tracking-wide flex items-center gap-1">
                                            <span>📐</span> Calculation Method
                                        </span>
                                        <span className="font-bold text-slate-800 text-xs block mt-0.5">
                                            {getInterestMethodLabel(p.interest_method_code)}
                                        </span>
                                    </div>
                                    <div className="pt-1.5 border-t border-indigo-100/80">
                                        <span className="text-[10px] text-indigo-700 font-bold uppercase tracking-wide flex items-center gap-1">
                                            <span>🗓️</span> Payment Method / Frequency
                                        </span>
                                        <span className="font-bold text-slate-800 text-xs block mt-0.5">
                                            {getRepaymentFrequencyLabel(p.repayment_frequency_code)}
                                        </span>
                                    </div>
                                    <div className="pt-1.5 border-t border-indigo-100/80">
                                        <span className="text-[10px] text-amber-700 font-bold uppercase tracking-wide flex items-center gap-1">
                                            <span>🌊</span> Payment Flow (Waterfall)
                                        </span>
                                        <span className="font-bold text-slate-800 text-xs block mt-0.5">
                                            {getPaymentFlowLabel(p.payment_flow)}
                                        </span>
                                    </div>
                                </div>

                                <div className="space-y-1 text-xs text-slate-600">
                                    <div className="flex justify-between">
                                        <span>Principal Range:</span>
                                        <span className="font-bold text-slate-800">
                                            {formatMoney(p.min_amount)} – {formatMoney(p.max_amount)} {p.currency_code}
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span>Term Duration:</span>
                                        <span className="font-bold text-slate-800">
                                            {p.min_term_months} – {p.max_term_months} Months
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-[11px] text-slate-500">
                                        <span>Grace Period:</span>
                                        <span>{p.grace_period_months} Months</span>
                                    </div>
                                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                                        {p.requires_collateral ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                <span>🛡️</span>
                                                <span>Collateral Required (Secured)</span>
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                <span>🔓</span>
                                                <span>No Collateral Required (Unsecured)</span>
                                            </span>
                                        )}
                                        {p.requires_guarantor && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                <span>👥</span>
                                                <span>Guarantor Required</span>
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-slate-100 flex justify-end">
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                            setEditingProduct(p);
                                            setEditProductForm({
                                                name: p.name,
                                                description: p.description || "",
                                                interest_rate: Number(p.interest_rate),
                                                penalty_rate: p.penalty_rate ? Number(p.penalty_rate) : null,
                                                min_amount: Number(p.min_amount),
                                                max_amount: Number(p.max_amount),
                                                min_term_months: Number(p.min_term_months),
                                                max_term_months: Number(p.max_term_months),
                                                grace_period_months: Number(p.grace_period_months || 0),
                                                interest_method_code: p.interest_method_code,
                                                repayment_frequency_code: p.repayment_frequency_code,
                                                payment_flow: p.payment_flow || "PENALTIES_INTEREST_PRINCIPAL",
                                                requires_collateral: Boolean(p.requires_collateral),
                                                requires_guarantor: Boolean(p.requires_guarantor),
                                                portfolio_gl_account_id: p.portfolio_gl_account_id || null,
                                                funding_gl_account_id: p.funding_gl_account_id || null,
                                                interest_income_gl_account_id: p.interest_income_gl_account_id || null,
                                                is_active: p.is_active,
                                            });
                                            setShowEditProductModal(true);
                                        }}
                                        className="text-xs py-1 px-2.5 text-indigo-600 hover:text-indigo-900 hover:bg-indigo-50 border-indigo-200 flex items-center gap-1.5 font-medium"
                                    >
                                        <span>✏️</span>
                                        <span>Edit Product</span>
                                    </Button>
                                </div>
                            </Card>
                        ))
                    )}
                </div>
            )}

            {/* TAB 4: COLLATERAL REGISTRY */}
            {activeTab === "collateral" && (
                <CollateralRegistryTab
                    institutionId={selectedInstId}
                    loans={loans}
                    isAdmin={isAdmin}
                />
            )}

            {/* TAB 5: COLLATERAL SETTINGS & PREFERENCES */}
            {activeTab === "collateral-settings" && (
                <CollateralSettingsTab
                    institutionId={selectedInstId}
                    isAdmin={isAdmin}
                />
            )}

            {/* TAB 6: IFRS 9 ECL & IMPAIRMENT */}
            {activeTab === "ifrs9" && (
                <IFRS9ImpairmentTab
                    institutionId={selectedInstId}
                    isAdmin={isAdmin}
                />
            )}

            {/* ============================================================ */}
            {/* MODAL: EDIT LOAN PRODUCT                                     */}
            {/* ============================================================ */}
            <Modal
                open={showEditProductModal}
                title={`Edit Credit Product — ${editingProduct?.code || ""}`}
                onClose={() => setShowEditProductModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!editingProduct) return;
                        updateProductMutation.mutate({
                            id: editingProduct.id,
                            data: {
                                name: editProductForm.name,
                                description: editProductForm.description,
                                interest_rate: Number(editProductForm.interest_rate),
                                penalty_rate: editProductForm.penalty_rate ? Number(editProductForm.penalty_rate) : null,
                                min_amount: Number(editProductForm.min_amount),
                                max_amount: Number(editProductForm.max_amount),
                                min_term_months: Number(editProductForm.min_term_months),
                                max_term_months: Number(editProductForm.max_term_months),
                                grace_period_months: Number(editProductForm.grace_period_months || 0),
                                interest_method_code: editProductForm.interest_method_code,
                                repayment_frequency_code: editProductForm.repayment_frequency_code,
                                payment_flow: editProductForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL",
                                requires_collateral: Boolean(editProductForm.requires_collateral),
                                requires_guarantor: Boolean(editProductForm.requires_guarantor),
                                portfolio_gl_account_id: editProductForm.portfolio_gl_account_id || null,
                                funding_gl_account_id: editProductForm.funding_gl_account_id || null,
                                interest_income_gl_account_id: editProductForm.interest_income_gl_account_id || null,
                                is_active: editProductForm.is_active,
                            },
                        });
                    }}
                    className="space-y-4 max-h-[80vh] overflow-y-auto pr-1"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Product Code">
                            <Input disabled value={editingProduct?.code || ""} />
                        </Field>
                        <Field label="Product Name">
                            <Input
                                required
                                value={editProductForm.name || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label="Description">
                        <Input
                            value={editProductForm.description || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                        />
                    </Field>

                    {/* Calculation Method, Payment Method & Payment Flow Selection */}
                    <div className="p-3.5 bg-gradient-to-br from-indigo-50/70 via-slate-50 to-amber-50/40 rounded-xl border border-indigo-100 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Calculation Method (Amortization Formula)">
                                <Select
                                    value={editProductForm.interest_method_code || "DECLINING_BALANCE"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, interest_method_code: e.target.value })}
                                >
                                    {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                        <option key={m.code} value={m.code}>{m.label}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="Payment Method (Frequency)">
                                <Select
                                    value={editProductForm.repayment_frequency_code || "MTH"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, repayment_frequency_code: e.target.value })}
                                >
                                    {REPAYMENT_FREQUENCY_OPTIONS.map((r) => (
                                        <option key={r.code} value={r.code}>{r.label}</option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                        <div>
                            <Field label="Payment Flow (Repayment Waterfall Order)">
                                <Select
                                    value={editProductForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, payment_flow: e.target.value })}
                                >
                                    {LOAN_PAYMENT_FLOW_OPTIONS.map((f) => (
                                        <option key={f.code} value={f.code}>{f.label}</option>
                                    ))}
                                </Select>
                            </Field>
                            <span className="text-[11px] text-slate-500 mt-1 block">
                                {LOAN_PAYMENT_FLOW_OPTIONS.find(f => f.code === (editProductForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"))?.description}
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Annual Interest Rate (%)">
                            <Input
                                type="number"
                                step="0.01"
                                required
                                value={editProductForm.interest_rate ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_rate: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Late Penalty Rate (%)">
                            <Input
                                type="number"
                                step="0.01"
                                value={editProductForm.penalty_rate ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, penalty_rate: e.target.value ? Number(e.target.value) : null })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Min Principal Amount">
                            <Input
                                type="number"
                                required
                                value={editProductForm.min_amount ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, min_amount: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Max Principal Amount">
                            <Input
                                type="number"
                                required
                                value={editProductForm.max_amount ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, max_amount: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Min Term (Months)">
                            <Input
                                type="number"
                                required
                                value={editProductForm.min_term_months ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, min_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Max Term (Months)">
                            <Input
                                type="number"
                                required
                                value={editProductForm.max_term_months ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, max_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Grace Period (Months)">
                            <Input
                                type="number"
                                value={editProductForm.grace_period_months ?? 0}
                                onChange={(e) => setEditProductForm({ ...editProductForm, grace_period_months: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3 pt-2">
                        <Field label="Portfolio Asset GL Account">
                            <Select
                                value={editProductForm.portfolio_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, portfolio_gl_account_id: e.target.value || null })}
                            >
                                <option value="">Select Asset GL...</option>
                                {glAccounts
                                    .filter(a => a.account_category_code === "ASSET" || a.usage_type === "LOAN_PRODUCT")
                                    .map(a => (
                                        <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                    ))}
                            </Select>
                        </Field>

                        <Field label="Default Funding Source GL">
                            <Select
                                value={editProductForm.funding_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, funding_gl_account_id: e.target.value || null })}
                            >
                                <option value="">Select Funding GL...</option>
                                {glAccounts
                                    .filter(a => a.account_category_code === "ASSET" || ["VAULT", "CASH", "TELLER", "BANK", "GENERAL"].includes(a.usage_type || ""))
                                    .map(a => (
                                        <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                    ))}
                            </Select>
                        </Field>

                        <Field label="Interest Income GL Account">
                            <Select
                                value={editProductForm.interest_income_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_income_gl_account_id: e.target.value || null })}
                            >
                                <option value="">Select Income GL...</option>
                                {glAccounts
                                    .filter(a => a.account_category_code === "REVENUE" || a.account_category_code === "INCOME" || a.usage_type === "INTEREST_INCOME")
                                    .map(a => (
                                        <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                                    ))}
                            </Select>
                        </Field>
                    </div>

                    {/* Collateral & Security Requirements (Edit Product) */}
                    <div className="p-3.5 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                            <span>🛡️</span>
                            <span>Collateral & Security Requirements</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Field label="Collateral Security Requirement">
                                <Select
                                    value={editProductForm.requires_collateral ? "YES" : "NO"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, requires_collateral: e.target.value === "YES" })}
                                >
                                    <option value="NO">🔓 No Collateral Required (Unsecured Facility)</option>
                                    <option value="YES">🛡️ Requires Collateral Security (Secured Facility)</option>
                                </Select>
                            </Field>
                            <Field label="Guarantor Requirement">
                                <Select
                                    value={editProductForm.requires_guarantor ? "YES" : "NO"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, requires_guarantor: e.target.value === "YES" })}
                                >
                                    <option value="NO">No Guarantor Required (Optional)</option>
                                    <option value="YES">👥 Requires Co-Signer / Guarantor</option>
                                </Select>
                            </Field>
                        </div>
                        <p className="text-[11px] text-amber-800">
                            {editProductForm.requires_collateral
                                ? "Borrowers applying for this product must pledge at least one appraised collateral asset (mitigates LGD under IFRS 9 ECL)."
                                : "This credit product can be originated without mandatory collateral security."}
                        </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={editProductForm.is_active ?? true}
                                onChange={(e) => setEditProductForm({ ...editProductForm, is_active: e.target.checked })}
                                className="rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className="font-semibold text-xs text-slate-700">Active (Available for new loan applications)</span>
                        </label>
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button type="button" variant="ghost" onClick={() => setShowEditProductModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={updateProductMutation.isPending}
                            className="bg-indigo-600 text-white"
                        >
                            {updateProductMutation.isPending ? "Updating..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: CREATE LOAN PRODUCT                                   */}
            {/* ============================================================ */}
            <Modal
                open={showCreateProductModal}
                title="Create New Credit / Loan Product"
                onClose={() => setShowCreateProductModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createProductMutation.mutate({
                            institution_id: selectedInstId,
                            code: productForm.code!,
                            name: productForm.name!,
                            description: productForm.description,
                            currency_code: productForm.currency_code || "RWF",
                            interest_method_code: productForm.interest_method_code || "DECLINING_BALANCE",
                            interest_rate: Number(productForm.interest_rate),
                            penalty_rate: Number(productForm.penalty_rate || 0),
                            min_amount: Number(productForm.min_amount),
                            max_amount: Number(productForm.max_amount),
                            min_term_months: Number(productForm.min_term_months),
                            max_term_months: Number(productForm.max_term_months),
                            grace_period_months: Number(productForm.grace_period_months || 0),
                            repayment_frequency_code: productForm.repayment_frequency_code || "MTH",
                            payment_flow: productForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL",
                            requires_collateral: productForm.requires_collateral || false,
                            requires_guarantor: productForm.requires_guarantor || false,
                            portfolio_gl_account_id: productForm.portfolio_gl_account_id || null,
                            interest_income_gl_account_id: productForm.interest_income_gl_account_id || null,
                            is_active: productForm.is_active ?? true,
                        });
                    }}
                    className="space-y-4 max-h-[80vh] overflow-y-auto pr-1"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Product Code (e.g. MSME-01)">
                            <Input
                                required
                                placeholder="e.g. SME-LOAN"
                                value={productForm.code}
                                onChange={(e) => setProductForm({ ...productForm, code: e.target.value })}
                            />
                        </Field>
                        <Field label="Product Name">
                            <Input
                                required
                                placeholder="e.g. Small Business Growth Loan"
                                value={productForm.name}
                                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Currency">
                            <Select
                                value={productForm.currency_code}
                                onChange={(e) => setProductForm({ ...productForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>
                        <Field label="Annual Interest Rate (%)">
                            <Input
                                type="number"
                                step="0.01"
                                required
                                value={productForm.interest_rate}
                                onChange={(e) => setProductForm({ ...productForm, interest_rate: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Late Penalty Rate (%)">
                            <Input
                                type="number"
                                step="0.01"
                                value={productForm.penalty_rate || ""}
                                onChange={(e) => setProductForm({ ...productForm, penalty_rate: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Min Principal Amount">
                            <Input
                                type="number"
                                required
                                value={productForm.min_amount}
                                onChange={(e) => setProductForm({ ...productForm, min_amount: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Max Principal Amount">
                            <Input
                                type="number"
                                required
                                value={productForm.max_amount}
                                onChange={(e) => setProductForm({ ...productForm, max_amount: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Min Term (Months)">
                            <Input
                                type="number"
                                required
                                value={productForm.min_term_months}
                                onChange={(e) => setProductForm({ ...productForm, min_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Max Term (Months)">
                            <Input
                                type="number"
                                required
                                value={productForm.max_term_months}
                                onChange={(e) => setProductForm({ ...productForm, max_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label="Grace Period (Months)">
                            <Input
                                type="number"
                                value={productForm.grace_period_months}
                                onChange={(e) => setProductForm({ ...productForm, grace_period_months: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    {/* Calculation Method, Payment Method & Payment Flow Selection */}
                    <div className="p-3.5 bg-gradient-to-br from-indigo-50/70 via-slate-50 to-amber-50/40 rounded-xl border border-indigo-100 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label="Calculation Method (Amortization Formula)">
                                <Select
                                    value={productForm.interest_method_code}
                                    onChange={(e) => setProductForm({ ...productForm, interest_method_code: e.target.value })}
                                >
                                    {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                        <option key={m.code} value={m.code}>{m.label}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label="Payment Method (Frequency)">
                                <Select
                                    value={productForm.repayment_frequency_code}
                                    onChange={(e) => setProductForm({ ...productForm, repayment_frequency_code: e.target.value })}
                                >
                                    {REPAYMENT_FREQUENCY_OPTIONS.map((r) => (
                                        <option key={r.code} value={r.code}>{r.label}</option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                        <div>
                            <Field label="Payment Flow (Repayment Waterfall Order)">
                                <Select
                                    value={productForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"}
                                    onChange={(e) => setProductForm({ ...productForm, payment_flow: e.target.value })}
                                >
                                    {LOAN_PAYMENT_FLOW_OPTIONS.map((f) => (
                                        <option key={f.code} value={f.code}>{f.label}</option>
                                    ))}
                                </Select>
                            </Field>
                            <span className="text-[11px] text-slate-500 mt-1 block">
                                {LOAN_PAYMENT_FLOW_OPTIONS.find(f => f.code === (productForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"))?.description}
                            </span>
                        </div>
                    </div>

                    {/* Collateral & Security Requirements (Create Product) */}
                    <div className="p-3.5 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-2.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                            <span>🛡️</span>
                            <span>Collateral & Security Requirements</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Field label="Does this Loan Product Require Collateral?">
                                <Select
                                    value={productForm.requires_collateral ? "YES" : "NO"}
                                    onChange={(e) => setProductForm({ ...productForm, requires_collateral: e.target.value === "YES" })}
                                >
                                    <option value="NO">🔓 No — Collateral Not Required (Unsecured Facility)</option>
                                    <option value="YES">🛡️ Yes — Collateral Required (Secured Facility)</option>
                                </Select>
                            </Field>
                            <Field label="Does this Loan Product Require a Guarantor?">
                                <Select
                                    value={productForm.requires_guarantor ? "YES" : "NO"}
                                    onChange={(e) => setProductForm({ ...productForm, requires_guarantor: e.target.value === "YES" })}
                                >
                                    <option value="NO">No — Guarantor Optional</option>
                                    <option value="YES">👥 Yes — Requires Co-Signer / Guarantor</option>
                                </Select>
                            </Field>
                        </div>
                        <p className="text-[11px] text-amber-800">
                            {productForm.requires_collateral
                                ? "🛡️ Secured Product: Borrowers must pledge at least one appraised collateral asset when applying for this loan product."
                                : "🔓 Unsecured Product: Applications can be submitted without mandatory collateral security."}
                        </p>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-100">
                        <div className="grid grid-cols-3 gap-3">
                            <Field label="Portfolio Asset GL (Optional)">
                                <Select
                                    value={productForm.portfolio_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, portfolio_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">Select Asset GL...</option>
                                    {glAccounts
                                        .filter(a => a.account_category_code === "ASSET" || a.usage_type === "LOAN_PRODUCT")
                                        .map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                        ))}
                                    {glAccounts.length > 0 && glAccounts.filter(a => a.account_category_code === "ASSET" || a.usage_type === "LOAN_PRODUCT").length === 0 && (
                                        glAccounts.map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name} ({a.account_category_code})</option>
                                        ))
                                    )}
                                </Select>
                            </Field>

                            <Field label="Default Funding Source GL">
                                <Select
                                    value={productForm.funding_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, funding_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">Select Funding GL...</option>
                                    {glAccounts
                                        .filter(a => a.account_category_code === "ASSET" || ["VAULT", "CASH", "TELLER", "BANK", "GENERAL"].includes(a.usage_type || ""))
                                        .map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                        ))}
                                </Select>
                            </Field>

                            <Field label="Interest Income GL Account (Optional)">
                                <Select
                                    value={productForm.interest_income_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, interest_income_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">Select Income GL...</option>
                                    {glAccounts
                                        .filter(a => a.account_category_code === "REVENUE" || a.account_category_code === "INCOME" || a.usage_type === "INTEREST_INCOME")
                                        .map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                                        ))}
                                    {glAccounts.length > 0 && glAccounts.filter(a => a.account_category_code === "REVENUE" || a.account_category_code === "INCOME" || a.usage_type === "INTEREST_INCOME").length === 0 && (
                                        glAccounts.map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name} ({a.account_category_code})</option>
                                        ))
                                    )}
                                </Select>
                            </Field>
                        </div>

                        {glAccounts.length === 0 && !glLoading && (
                            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs text-amber-900">
                                <div className="space-y-0.5">
                                    <p className="font-bold">No Chart of Accounts Found</p>
                                    <p className="text-[11px] text-amber-700">This institution does not have GL accounts setup yet.</p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={seedCoaMutation.isPending}
                                    onClick={() => seedCoaMutation.mutate()}
                                    className="bg-amber-600 hover:bg-amber-700 text-white text-[11px] py-1 px-2.5 font-semibold"
                                >
                                    {seedCoaMutation.isPending ? "Seeding..." : "🌱 Seed Standard COA"}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowCreateProductModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createProductMutation.isPending}
                            className="bg-emerald-600 text-white"
                        >
                            {createProductMutation.isPending ? "Saving..." : "Create Product"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: SUBMIT ENRICHED LOAN APPLICATION                      */}
            {/* ============================================================ */}
            <Modal
                open={showCreateAppModal}
                title="Submit New Loan Application"
                onClose={() => setShowCreateAppModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!appForm.client_id) {
                            alert("Please select a borrower / client.");
                            return;
                        }
                        if (!appForm.loan_product_id) {
                            alert("Please select a credit product.");
                            return;
                        }

                        const selectedProd = products.find((p) => p.id === appForm.loan_product_id);
                        if (selectedProd?.requires_collateral && collateralsList.length === 0) {
                            alert(
                                `Loan product "${selectedProd.name}" (${selectedProd.code}) requires collateral security. Please add at least one collateral asset in the "2. Collateral" tab before submitting.`
                            );
                            setAppSectionTab("collateral");
                            return;
                        }
                        if (selectedProd?.requires_guarantor && guarantorsList.length === 0) {
                            alert(
                                `Loan product "${selectedProd.name}" (${selectedProd.code}) requires a guarantor. Please add at least one guarantor in the "3. Guarantors" tab before submitting.`
                            );
                            setAppSectionTab("guarantors");
                            return;
                        }

                        // Attach collaterals, guarantors, and files summary into application notes
                        const collateralNotes = collateralsList.length > 0
                            ? `\n[Collateral Pledges: ${collateralsList.map(c => `${c.type} (${c.description} - Value: ${formatMoney(c.value)})`).join("; ")}]`
                            : "";
                        const guarantorNotes = guarantorsList.length > 0
                            ? `\n[Guarantors: ${guarantorsList.map(g => `${clientMap.get(g.clientId) || "Guarantor"} - Amt: ${formatMoney(g.amount)}`).join("; ")}]`
                            : "";
                        const filesNotes = uploadedFiles.length > 0
                            ? `\n[Attachments: ${uploadedFiles.map(f => `${f.name} (${f.type})`).join(", ")}]`
                            : "";

                        const fullPurpose = `${appForm.purpose || "Loan Application"}${collateralNotes}${guarantorNotes}${filesNotes}`;

                        createAppMutation.mutate({
                            institution_id: selectedInstId,
                            client_id: appForm.client_id!,
                            loan_product_id: appForm.loan_product_id!,
                            requested_amount: Number(appForm.requested_amount),
                            requested_term_months: Number(appForm.requested_term_months),
                            requested_rate: Number(appForm.requested_rate || 18),
                            purpose: fullPurpose,
                            created_by: user?.id || null,
                            collaterals: collateralsList.map((c) => ({
                                collateral_type_code: c.type,
                                description: c.description || getCollateralTypeLabel(c.type),
                                market_value: Number(c.value || 0),
                                estimated_value: Number(c.value || 0),
                                valuation_date: c.valuationDate || new Date().toISOString().split("T")[0],
                            })),
                            guarantors: guarantorsList
                                .filter((g) => Boolean(g.clientId))
                                .map((g) => ({
                                    client_id: g.clientId,
                                    guaranteed_amount: Number(g.amount || 0),
                                    relationship_code: g.relationship || "1",
                                    notes: g.notes || "",
                                })),
                        });
                    }}
                    className="space-y-4 max-h-[80vh] overflow-y-auto pr-1"
                >
                    {/* Sub-Tabs for Application Setup */}
                    {(() => {
                        const selectedProd = products.find((p) => p.id === appForm.loan_product_id);
                        return (
                            <div className="flex border-b border-slate-200 gap-2 text-xs font-bold">
                                {[
                                    { id: "terms", label: "1. Terms & Borrower", icon: "📋", req: false },
                                    { id: "collateral", label: `2. Collateral (${collateralsList.length})`, icon: "🏠", req: Boolean(selectedProd?.requires_collateral) },
                                    { id: "guarantors", label: `3. Guarantors (${guarantorsList.length})`, icon: "👥", req: Boolean(selectedProd?.requires_guarantor) },
                                    { id: "docs", label: `4. Letter & Files (${uploadedFiles.length})`, icon: "📎", req: false },
                                ].map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setAppSectionTab(tab.id as any)}
                                        className={`pb-2 px-2 border-b-2 transition flex items-center gap-1.5 ${appSectionTab === tab.id
                                            ? "border-emerald-600 text-emerald-700 font-extrabold"
                                            : "border-transparent text-slate-500 hover:text-slate-900"
                                            }`}
                                    >
                                        <span>{tab.icon}</span>
                                        <span>{tab.label}</span>
                                        {tab.req && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold uppercase">
                                                Required
                                            </span>
                                        )}
                                    </button>
                                ))}
                            </div>
                        );
                    })()}

                    {/* SECTION 1: TERMS & BORROWER */}
                    {appSectionTab === "terms" && (
                        <div className="space-y-3.5">
                            {products.length === 0 && (
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">
                                    ⚠️ No loan products available. You must configure at least one loan product before submitting an application.
                                </div>
                            )}
                            <Field label="Borrower / Client">
                                <Select
                                    required
                                    value={appForm.client_id}
                                    onChange={(e) => setAppForm({ ...appForm, client_id: e.target.value })}
                                >
                                    <option value="">Select Borrower Client...</option>
                                    {clients.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {getClientDisplayName(c)}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Loan Product">
                                <Select
                                    required
                                    value={appForm.loan_product_id}
                                    onChange={(e) => {
                                        const prod = products.find(p => p.id === e.target.value);
                                        setAppForm({
                                            ...appForm,
                                            loan_product_id: e.target.value,
                                            requested_rate: prod ? Number(prod.interest_rate) : appForm.requested_rate,
                                            requested_amount: prod ? Number(prod.min_amount) : appForm.requested_amount,
                                            requested_term_months: prod ? prod.min_term_months : appForm.requested_term_months,
                                        });
                                    }}
                                >
                                    <option value="">Select Credit Product...</option>
                                    {products.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} ({p.code}) — {p.interest_rate}% p.a. {p.requires_collateral ? "• 🛡️ Collateral Required" : "• 🔓 Unsecured"}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            {appForm.loan_product_id && (() => {
                                const prod = products.find(p => p.id === appForm.loan_product_id);
                                if (!prod) return null;
                                return (
                                    <div className="p-3 bg-gradient-to-r from-indigo-50/80 to-slate-50 border border-indigo-100 rounded-xl text-xs space-y-2 text-slate-700">
                                        <div className="flex justify-between items-center">
                                            <div>
                                                <span className="text-[10px] uppercase font-bold text-indigo-700 block">📐 Calculation Method</span>
                                                <span className="font-bold text-slate-800 text-xs">{getInterestMethodLabel(prod.interest_method_code)}</span>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px] uppercase font-bold text-indigo-700 block">🗓️ Payment Method</span>
                                                <span className="font-bold text-slate-800 text-xs">{getRepaymentFrequencyLabel(prod.repayment_frequency_code)}</span>
                                            </div>
                                        </div>
                                        <div className="pt-2 border-t border-indigo-100/80 flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                {prod.requires_collateral ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                                        🛡️ Collateral Required (Pledged Security Mandatory)
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                                        🔓 No Collateral Required (Unsecured Facility)
                                                    </span>
                                                )}
                                                {prod.requires_guarantor && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                                        👥 Guarantor Required
                                                    </span>
                                                )}
                                            </div>
                                            {prod.requires_collateral && collateralsList.length === 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAppSectionTab("collateral")}
                                                    className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
                                                >
                                                    + Pledge Collateral →
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Requested Principal Amount">
                                    <Input
                                        type="number"
                                        required
                                        value={appForm.requested_amount}
                                        onChange={(e) => setAppForm({ ...appForm, requested_amount: Number(e.target.value) })}
                                    />
                                </Field>

                                <Field label="Term (Months)">
                                    <Input
                                        type="number"
                                        required
                                        value={appForm.requested_term_months}
                                        onChange={(e) => setAppForm({ ...appForm, requested_term_months: Number(e.target.value) })}
                                    />
                                </Field>
                            </div>

                            <Field label="Requested Interest Rate (%)">
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={appForm.requested_rate || ""}
                                    onChange={(e) => setAppForm({ ...appForm, requested_rate: Number(e.target.value) })}
                                />
                            </Field>

                            <Field label="Loan Purpose & Business Rationale">
                                <Input
                                    placeholder="e.g. Asset purchase, Working capital expansion, Project finance"
                                    value={appForm.purpose || ""}
                                    onChange={(e) => setAppForm({ ...appForm, purpose: e.target.value })}
                                />
                            </Field>
                        </div>
                    )}

                    {/* SECTION 2: COLLATERAL PLEDGES */}
                    {appSectionTab === "collateral" && (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-slate-500">Pledge assets, real estate, vehicles, or cash liens:</span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        setCollateralsList([
                                            ...collateralsList,
                                            {
                                                type: "IMA2",
                                                description: "",
                                                value: 2000000,
                                                valuationDate: new Date().toISOString().split("T")[0],
                                            },
                                        ]);
                                    }}
                                    className="text-xs py-1 px-2.5 bg-emerald-50 text-emerald-700 border-emerald-200"
                                >
                                    ➕ Add Collateral Asset
                                </Button>
                            </div>

                            {collateralsList.length === 0 ? (
                                <div className="p-6 text-center border-2 border-dashed border-slate-200 rounded-xl space-y-1">
                                    <p className="text-xs font-semibold text-slate-700">No collateral items pledged yet.</p>
                                    <p className="text-[11px] text-slate-500">Click <strong>"+ Add Collateral Asset"</strong> above if security is required for this loan.</p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {collateralsList.map((col, idx) => (
                                        <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 relative">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-slate-800">Collateral #{idx + 1}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setCollateralsList(collateralsList.filter((_, i) => i !== idx))}
                                                    className="text-rose-600 hover:text-rose-800 text-xs font-bold"
                                                >
                                                    ✕ Remove
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Collateral Type</label>
                                                    <Select
                                                        value={col.type}
                                                        onChange={(e) => {
                                                            const updated = [...collateralsList];
                                                            updated[idx].type = e.target.value;
                                                            setCollateralsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    >
                                                        {COLLATERAL_TYPE_OPTIONS.map((c) => (
                                                            <option key={c.code} value={c.code}>{c.label}</option>
                                                        ))}
                                                    </Select>
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Estimated Market Value</label>
                                                    <Input
                                                        type="number"
                                                        value={col.value}
                                                        onChange={(e) => {
                                                            const updated = [...collateralsList];
                                                            updated[idx].value = Number(e.target.value);
                                                            setCollateralsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Asset Description / Title Deed #</label>
                                                    <Input
                                                        placeholder="e.g. Title Deed UPI 1/02/03/456 or Plate # RAD 123A"
                                                        value={col.description}
                                                        onChange={(e) => {
                                                            const updated = [...collateralsList];
                                                            updated[idx].description = e.target.value;
                                                            setCollateralsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    />
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Valuation Date</label>
                                                    <Input
                                                        type="date"
                                                        value={col.valuationDate}
                                                        onChange={(e) => {
                                                            const updated = [...collateralsList];
                                                            updated[idx].valuationDate = e.target.value;
                                                            setCollateralsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* SECTION 3: GUARANTORS */}
                    {appSectionTab === "guarantors" && (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-slate-500">Add co-signers and individual/corporate guarantors:</span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        setGuarantorsList([
                                            ...guarantorsList,
                                            {
                                                clientId: clients[0]?.id || "",
                                                amount: Number(appForm.requested_amount || 1000000),
                                                relationship: "1",
                                                notes: "Guarantor credit & ID verified",
                                            },
                                        ]);
                                    }}
                                    className="text-xs py-1 px-2.5 bg-indigo-50 text-indigo-700 border-indigo-200"
                                >
                                    ➕ Add Guarantor
                                </Button>
                            </div>

                            {guarantorsList.length === 0 ? (
                                <div className="p-6 text-center border-2 border-dashed border-slate-200 rounded-xl space-y-1">
                                    <p className="text-xs font-semibold text-slate-700">No guarantors added yet.</p>
                                    <p className="text-[11px] text-slate-500">Click <strong>"+ Add Guarantor"</strong> above to link personal or corporate guarantors.</p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {guarantorsList.map((g, idx) => (
                                        <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-slate-800">Guarantor #{idx + 1}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setGuarantorsList(guarantorsList.filter((_, i) => i !== idx))}
                                                    className="text-rose-600 hover:text-rose-800 text-xs font-bold"
                                                >
                                                    ✕ Remove
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Guarantor Client</label>
                                                    <Select
                                                        value={g.clientId}
                                                        onChange={(e) => {
                                                            const updated = [...guarantorsList];
                                                            updated[idx].clientId = e.target.value;
                                                            setGuarantorsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    >
                                                        {clients.map((c) => (
                                                            <option key={c.id} value={c.id}>
                                                                {getClientDisplayName(c)}
                                                            </option>
                                                        ))}
                                                    </Select>
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Guaranteed Amount</label>
                                                    <Input
                                                        type="number"
                                                        value={g.amount}
                                                        onChange={(e) => {
                                                            const updated = [...guarantorsList];
                                                            updated[idx].amount = Number(e.target.value);
                                                            setGuarantorsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Relationship to Borrower</label>
                                                    <Select
                                                        value={g.relationship}
                                                        onChange={(e) => {
                                                            const updated = [...guarantorsList];
                                                            updated[idx].relationship = e.target.value;
                                                            setGuarantorsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    >
                                                        {RELATIONSHIP_OPTIONS.map((r) => (
                                                            <option key={r.code} value={r.code}>
                                                                {r.label}
                                                            </option>
                                                        ))}
                                                    </Select>
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-slate-500 block uppercase font-semibold">Notes / Covenants</label>
                                                    <Input
                                                        placeholder="e.g. Joint and several liability guarantee"
                                                        value={g.notes}
                                                        onChange={(e) => {
                                                            const updated = [...guarantorsList];
                                                            updated[idx].notes = e.target.value;
                                                            setGuarantorsList(updated);
                                                        }}
                                                        className="text-xs py-1.5"
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* SECTION 4: APPLICATION LETTER & DOCUMENT ATTACHMENTS */}
                    {appSectionTab === "docs" && (
                        <div className="space-y-3">
                            <div className="p-4 border-2 border-dashed border-indigo-200 bg-indigo-50/40 rounded-xl text-center space-y-2">
                                <div className="text-3xl">📄</div>
                                <div>
                                    <p className="text-xs font-bold text-slate-800">Upload Application Letter & Supporting Documents</p>
                                    <p className="text-[11px] text-slate-500">PDF, Word, or Scanned Images (Max 10MB per file)</p>
                                </div>

                                <label className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer shadow-sm">
                                    <span>📁 Browse Files</span>
                                    <input
                                        type="file"
                                        multiple
                                        className="hidden"
                                        onChange={(e) => {
                                            const files = Array.from(e.target.files || []);
                                            const newDocs = files.map((f) => ({
                                                name: f.name,
                                                type: f.name.toLowerCase().includes("letter")
                                                    ? "APPLICATION_LETTER"
                                                    : f.name.toLowerCase().includes("plan")
                                                        ? "BUSINESS_PLAN"
                                                        : f.name.toLowerCase().includes("bank") || f.name.toLowerCase().includes("statement")
                                                            ? "BANK_STATEMENT"
                                                            : "SUPPORTING_DOC",
                                                size: `${(f.size / (1024 * 1024)).toFixed(2)} MB`,
                                                uploadedAt: new Date().toLocaleTimeString(),
                                            }));
                                            setUploadedFiles([...uploadedFiles, ...newDocs]);
                                        }}
                                    />
                                </label>
                            </div>

                            {uploadedFiles.length > 0 && (
                                <div className="space-y-2">
                                    <span className="text-[11px] font-bold uppercase text-slate-500 block">Attached Documents ({uploadedFiles.length})</span>
                                    {uploadedFiles.map((doc, idx) => (
                                        <div
                                            key={idx}
                                            className="p-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between text-xs shadow-xs"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <span className="text-base">📎</span>
                                                <div>
                                                    <p className="font-bold text-slate-800">{doc.name}</p>
                                                    <p className="text-[10px] text-slate-400">Type: <strong>{doc.type}</strong> | Size: {doc.size}</p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setUploadedFiles(uploadedFiles.filter((_, i) => i !== idx))}
                                                className="text-rose-600 hover:text-rose-800 text-xs font-bold px-2 py-1"
                                            >
                                                ✕ Remove
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowCreateAppModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createAppMutation.isPending || products.length === 0}
                            className="bg-emerald-600 text-white"
                        >
                            {createAppMutation.isPending ? "Submitting Application..." : "Submit Loan Application"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: APPROVE / REJECT APPLICATION                         */}
            {/* ============================================================ */}
            <Modal
                open={showApproveModal}
                title={`Application Decision — ${selectedApp?.application_number || ""}`}
                onClose={() => setShowApproveModal(false)}
            >
                <div className="space-y-4">
                    <Field label="Approval Decision">
                        <Select
                            value={approvalDecision}
                            onChange={(e) => setApprovalDecision(e.target.value as any)}
                            className="font-bold text-slate-800"
                        >
                            <option value="APPROVED">✅ APPROVE Application</option>
                            <option value="REJECTED">❌ REJECT Application</option>
                        </Select>
                    </Field>

                    <Field label="Credit Committee Comments & Terms">
                        <Input
                            value={approvalComments}
                            onChange={(e) => setApprovalComments(e.target.value)}
                            placeholder="Add approval covenants or rationale..."
                        />
                    </Field>

                    {selectedApp?.created_by === user?.id && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-1">
                            <p className="font-bold flex items-center gap-1.5 text-rose-900">
                                <span>⚠️</span>
                                <span>Dual-Control Violation (Maker-Checker)</span>
                            </p>
                            <p className="text-[11px] text-rose-700">
                                You submitted this loan application and cannot approve or decide it. Another authorized credit officer or supervisor must perform the underwriting review.
                            </p>
                        </div>
                    )}

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowApproveModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            disabled={decideAppMutation.isPending || selectedApp?.created_by === user?.id}
                            onClick={() => {
                                if (selectedApp && selectedApp.created_by !== user?.id) {
                                    decideAppMutation.mutate({
                                        appId: selectedApp.id,
                                        decision: approvalDecision,
                                        comments: approvalComments,
                                    });
                                }
                            }}
                            className={
                                selectedApp?.created_by === user?.id
                                    ? "bg-slate-300 text-slate-500 cursor-not-allowed"
                                    : approvalDecision === "APPROVED"
                                        ? "bg-emerald-600 text-white"
                                        : "bg-rose-600 text-white"
                            }
                        >
                            {decideAppMutation.isPending ? "Processing..." : `Confirm ${approvalDecision}`}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: BOOK NEW LOAN DIRECTLY                                */}
            {/* ============================================================ */}
            <Modal
                open={showBookLoanModal}
                title="Book Loan & Generate Schedule"
                onClose={() => setShowBookLoanModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!loanForm.loan_product_id || products.length === 0) {
                            alert("Cannot book loan: No loan product selected or available. Please create a loan product first.");
                            return;
                        }
                        createLoanMutation.mutate({
                            institution_id: selectedInstId,
                            client_id: loanForm.client_id!,
                            loan_product_id: loanForm.loan_product_id!,
                            loan_application_id: loanForm.loan_application_id || null,
                            disbursement_account_id: loanForm.disbursement_account_id || null,
                            principal_amount: Number(loanForm.principal_amount),
                            interest_rate: Number(loanForm.interest_rate || 18),
                            interest_method_code: loanForm.interest_method_code || "DECLINING_BALANCE",
                            term_months: Number(loanForm.term_months),
                            repayment_frequency_code: loanForm.repayment_frequency_code || "MONTHLY",
                            created_by: user?.id || null,
                        });
                    }}
                    className="space-y-4"
                >
                    {products.length === 0 && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">
                            ⚠️ No active loan products configured. You must configure at least one loan product before booking a loan.
                        </div>
                    )}
                    <Field label="Borrower / Client">
                        <Select
                            required
                            value={loanForm.client_id}
                            onChange={(e) => setLoanForm({ ...loanForm, client_id: e.target.value })}
                        >
                            <option value="">Select Client...</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {getClientDisplayName(c)}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Field label="Loan Product">
                            <Select
                                required
                                value={loanForm.loan_product_id}
                                onChange={(e) => {
                                    const prod = products.find(p => p.id === e.target.value);
                                    setLoanForm({
                                        ...loanForm,
                                        loan_product_id: e.target.value,
                                        interest_rate: prod ? Number(prod.interest_rate) : loanForm.interest_rate,
                                        interest_method_code: prod ? prod.interest_method_code : loanForm.interest_method_code,
                                    });
                                }}
                            >
                                <option value="">Select Product...</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.code}) — {p.interest_rate}%
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Interest Calculation Method">
                            <Select
                                value={loanForm.interest_method_code || "DECLINING_BALANCE"}
                                onChange={(e) => setLoanForm({ ...loanForm, interest_method_code: e.target.value })}
                            >
                                {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>{m.label}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {loanForm.loan_product_id && (() => {
                        const prod = products.find(p => p.id === loanForm.loan_product_id);
                        if (!prod) return null;
                        return (
                            <div className="p-3 bg-gradient-to-r from-indigo-50/80 to-slate-50 border border-indigo-100 rounded-xl text-xs flex justify-between items-center text-slate-700">
                                <div>
                                    <span className="text-[10px] uppercase font-bold text-indigo-700 block">📐 Active Calculation Method</span>
                                    <span className="font-bold text-slate-800 text-xs">{getInterestMethodLabel(loanForm.interest_method_code || prod.interest_method_code)}</span>
                                </div>
                                <div className="text-right">
                                    <span className="text-[10px] uppercase font-bold text-indigo-700 block">🗓️ Payment Method</span>
                                    <span className="font-bold text-slate-800 text-xs">{getRepaymentFrequencyLabel(prod.repayment_frequency_code)}</span>
                                </div>
                            </div>
                        );
                    })()}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Principal Amount">
                            <Input
                                type="number"
                                required
                                value={loanForm.principal_amount}
                                onChange={(e) => setLoanForm({ ...loanForm, principal_amount: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label="Interest Rate (%)">
                            <Input
                                type="number"
                                step="0.01"
                                required
                                value={loanForm.interest_rate}
                                onChange={(e) => setLoanForm({ ...loanForm, interest_rate: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Term (Months)">
                            <Input
                                type="number"
                                required
                                value={loanForm.term_months}
                                onChange={(e) => setLoanForm({ ...loanForm, term_months: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label="Disbursement CASA Account (Optional)">
                            <Select
                                value={loanForm.disbursement_account_id || ""}
                                onChange={(e) => setLoanForm({ ...loanForm, disbursement_account_id: e.target.value || null })}
                            >
                                <option value="">Auto-select primary client CASA account...</option>
                                {accountsList
                                    .filter(a => {
                                        if (!loanForm.client_id) return true;
                                        const matchesHolder = a.holders?.some((h: any) => h.client_id === loanForm.client_id);
                                        const matchesProp = (a as any).client_id === loanForm.client_id;
                                        return matchesHolder || matchesProp || a.account_type_code !== "LOAN";
                                    })
                                    .map(a => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}) {a.balance ? `• Bal: ${formatMoney(a.balance.available_balance)}` : ""}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowBookLoanModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            disabled={createLoanMutation.isPending || products.length === 0}
                            className="bg-emerald-600 text-white"
                        >
                            {createLoanMutation.isPending ? "Generating Schedule..." : "Book Loan & Create Schedule"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: DISBURSE LOAN                                         */}
            {/* ============================================================ */}
            <Modal
                open={showDisburseModal}
                title={`Disburse Loan — ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowDisburseModal(false)}
            >
                {(() => {
                    const borrower = clients.find(c => c.id === selectedLoan?.client_id);
                    const borrowerCasaAccounts = accountsList.filter(a => {
                        if (!selectedLoan) return false;
                        const isDisbAcc = selectedLoan.disbursement_account_id && a.id === selectedLoan.disbursement_account_id;
                        const matchesHolder = a.holders?.some((h: any) => h.client_id === selectedLoan.client_id);
                        const matchesProp = (a as any).client_id === selectedLoan.client_id || (a as any).primary_client_id === selectedLoan.client_id;
                        const matchesAccNum = borrower?.client_number && a.account_number?.startsWith(borrower.client_number);
                        const isCasa = a.account_type_code !== "LOAN" && (a as any).account_category !== "LOAN";
                        const st = String(a.status_code || "").trim().toUpperCase();
                        const isActive = st === "ACTIVE" || st === "0" || st === "APPROVED" || st === "PENDING_APPROVAL";
                        return (isDisbAcc || matchesHolder || matchesProp || matchesAccNum) && isCasa && isActive;
                    });
                    if (selectedLoan?.disbursement_account_id) {
                        const mainDisbAcc = accountsList.find(a => a.id === selectedLoan.disbursement_account_id && a.account_type_code !== "LOAN");
                        if (mainDisbAcc && !borrowerCasaAccounts.some(a => a.id === mainDisbAcc.id)) {
                            borrowerCasaAccounts.unshift(mainDisbAcc);
                        }
                    }

                    const loanProduct = selectedLoan ? productMap.get(selectedLoan.loan_product_id) : null;
                    const connectedSourceGl = glAccounts.find(
                        (g) => g.id === loanProduct?.funding_gl_account_id || g.id === loanProduct?.portfolio_gl_account_id
                    ) || glAccounts.find(
                        (g) => g.account_category_code === "ASSET" && ["LOAN_PRODUCT", "TELLER", "VAULT", "CASH", "BANK", "GENERAL"].includes(g.usage_type || "")
                    ) || glAccounts.find(
                        (g) => g.account_category_code === "ASSET"
                    );

                    const connectedGlBalance = Number(connectedSourceGl?.balance ?? 0);
                    const disburseAmt = Number(disburseForm.amount || selectedLoan?.principal_amount || 0);

                    const hasValidAccount = borrowerCasaAccounts.length > 0;
                    const hasSufficientGlBalance = connectedSourceGl ? connectedGlBalance >= disburseAmt : false;

                    return (
                        <div className="space-y-4">
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                                <p className="font-bold">Disbursement Summary:</p>
                                <p>Principal: <strong>{formatMoney(selectedLoan?.principal_amount)} {selectedLoan?.currency_code}</strong></p>
                                <p>Borrower: <strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : ""}</strong></p>
                                <p className="text-[11px] text-emerald-700 pt-1 border-t border-emerald-200/60">
                                    💡 <strong>Disbursement Rule:</strong> Drawdown proceeds are funded directly from the Chart of Account configured for product <strong>{loanProduct?.name}</strong> and credited to the borrower's active CASA deposit account. The dedicated loan liability account is then created.
                                </p>
                            </div>

                            {/* Alert 1: No Borrower CASA Account */}
                            {!hasValidAccount && (
                                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 text-xs text-rose-900">
                                    <div className="flex items-center gap-2 font-bold text-rose-800">
                                        <span className="text-base">⚠️</span>
                                        <span>Cannot Disburse: No Active Main Account for Borrower</span>
                                    </div>
                                    <p>
                                        Borrower <strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : ""}</strong> does not have an active Current or Savings (CASA) account to receive the funds.
                                    </p>
                                    <p className="text-[11px] text-rose-700">
                                        As required by core banking rules: <em>If no amount can be deposited into the main account, the loan account will <strong>not</strong> be created and no funds will be released.</em> Please create and activate a primary deposit account for this client first.
                                    </p>
                                </div>
                            )}

                            {/* Alert 2: Insufficient Source Chart of Account Liquidity */}
                            {!hasSufficientGlBalance && (
                                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 text-xs text-rose-900">
                                    <div className="flex items-center gap-2 font-bold text-rose-800">
                                        <span className="text-base">⚠️</span>
                                        <span>Cannot Disburse: Insufficient Balance in Product Funding GL Account</span>
                                    </div>
                                    <p>
                                        The Source Chart of Account connected to this product (<strong>{connectedSourceGl ? `${connectedSourceGl.code} - ${connectedSourceGl.name}` : "Product GL Account"}</strong>) has an available balance of <strong>{formatMoney(connectedGlBalance)} {selectedLoan?.currency_code}</strong>, which is less than the required disbursement amount (<strong>{formatMoney(disburseAmt)} {selectedLoan?.currency_code}</strong>).
                                    </p>
                                    <p className="text-[11px] text-rose-700">
                                        Core Banking Accounting Rule: <em>The product's funding Chart of Account must have sufficient balance available before drawdown.</em>
                                    </p>
                                </div>
                            )}

                            {/* Success Preview Box when both checks pass */}
                            {hasValidAccount && hasSufficientGlBalance && (
                                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
                                    <div className="flex items-center justify-between font-bold">
                                        <span>✅ Liquidity & Account Pre-check Passed</span>
                                        <span className="text-[11px] px-2 py-0.5 bg-blue-200/80 rounded-full text-blue-900 font-semibold">
                                            Product GL Bal: {formatMoney(connectedGlBalance)} {selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-blue-700">
                                        Drawdown of <strong>{formatMoney(disburseAmt)} {selectedLoan?.currency_code}</strong> will be debited from product GL <em>{connectedSourceGl?.code} - {connectedSourceGl?.name}</em> and credited to client account.
                                    </p>
                                </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <Field label="Disbursement Principal Amount">
                                    <Input
                                        type="number"
                                        value={disburseForm.amount}
                                        onChange={(e) => {
                                            const amt = Number(e.target.value);
                                            setDisburseForm({
                                                ...disburseForm,
                                                amount: amt,
                                                fee_amount: Math.round(amt * 0.02)
                                            });
                                        }}
                                    />
                                </Field>

                                <Field label="Origination / Processing Fee">
                                    <div className="space-y-1.5">
                                        <div className="flex items-center gap-2">
                                            <Input
                                                type="number"
                                                value={disburseForm.fee_amount}
                                                onChange={(e) => setDisburseForm({ ...disburseForm, fee_amount: Number(e.target.value) })}
                                            />
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => setDisburseForm({ ...disburseForm, fee_amount: Math.round(disburseAmt * 0.02) })}
                                                className="text-[11px] whitespace-nowrap bg-blue-50 text-blue-700 hover:bg-blue-100"
                                            >
                                                2% Tariff
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => setDisburseForm({ ...disburseForm, fee_amount: 0 })}
                                                className="text-[11px] whitespace-nowrap bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            >
                                                Waive
                                            </Button>
                                        </div>
                                    </div>
                                </Field>
                            </div>

                            {/* Live Financial Breakdown & Journal Entries Preview */}
                            <div className="p-3.5 bg-slate-900 text-slate-100 rounded-xl space-y-2.5 text-xs shadow-inner">
                                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                                    <span className="font-semibold text-slate-300">Financial Breakdown:</span>
                                    <span className="text-[11px] text-emerald-400 font-mono font-bold">
                                        Net Payout: {formatMoney(Math.max(0, disburseAmt - (disburseForm.fee_amount || 0)))} {selectedLoan?.currency_code}
                                    </span>
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                                    <div className="p-2 bg-slate-800/80 rounded-lg">
                                        <span className="text-slate-400 block text-[10px]">Gross Principal</span>
                                        <span className="font-bold text-white font-mono">{formatMoney(disburseAmt)}</span>
                                    </div>
                                    <div className="p-2 bg-slate-800/80 rounded-lg">
                                        <span className="text-slate-400 block text-[10px]">Fee (Income GL 4120)</span>
                                        <span className="font-bold text-amber-400 font-mono">-{formatMoney(disburseForm.fee_amount || 0)}</span>
                                    </div>
                                    <div className="p-2 bg-emerald-950/60 border border-emerald-500/30 rounded-lg">
                                        <span className="text-emerald-300 block text-[10px]">Client CASA Receives</span>
                                        <span className="font-bold text-emerald-400 font-mono">{formatMoney(Math.max(0, disburseAmt - (disburseForm.fee_amount || 0)))}</span>
                                    </div>
                                </div>
                                <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-800 space-y-1">
                                    <p className="font-semibold text-slate-300">Double-Entry General Ledger Postings:</p>
                                    <div className="font-mono text-[10px] bg-black/40 p-2 rounded space-y-1">
                                        <p className="text-sky-300">1. <strong>Disbursement Entry:</strong> Dr [1210] Loan Portfolio Asset {formatMoney(disburseAmt)} | Cr [2011] Customer Deposits {formatMoney(disburseAmt)}</p>
                                        {Number(disburseForm.fee_amount || 0) > 0 && (
                                            <p className="text-amber-300">2. <strong>Fee Revenue Entry:</strong> Dr [2011] Customer Deposits {formatMoney(disburseForm.fee_amount)} | Cr [4120] Loan Processing Fee Income {formatMoney(disburseForm.fee_amount)}</p>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Fixed Connected Source Chart of Account (Locked to Loan Product) */}
                            <Field label="Source Funding Chart of Account (Connected to Loan Product)">
                                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 font-mono font-bold text-slate-900 text-xs">
                                            <span>🏦</span>
                                            <span>{connectedSourceGl ? `${connectedSourceGl.code} - ${connectedSourceGl.name}` : "Product GL Account"}</span>
                                        </div>
                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${hasSufficientGlBalance
                                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                                : "bg-rose-100 text-rose-800 border border-rose-200"
                                                }`}
                                        >
                                            Balance: {formatMoney(connectedGlBalance)} {connectedSourceGl?.currency_code || selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/80">
                                        <span>Product: <strong className="text-slate-700">{loanProduct?.name || "Loan Product"} ({loanProduct?.code})</strong></span>
                                        <span className={hasSufficientGlBalance ? "text-emerald-700 font-semibold" : "text-rose-700 font-semibold"}>
                                            {hasSufficientGlBalance ? "✅ Sufficient Funding Balance" : "⚠️ Insufficient GL Balance"}
                                        </span>
                                    </div>
                                </div>
                            </Field>

                            <Field label="Destination Client CASA Account">
                                <Select
                                    value={disburseForm.disbursement_account_id}
                                    onChange={(e) => setDisburseForm({ ...disburseForm, disbursement_account_id: e.target.value })}
                                    disabled={!hasValidAccount}
                                >
                                    {hasValidAccount ? (
                                        <>
                                            <option value="">Auto-select primary borrower account...</option>
                                            {borrowerCasaAccounts.map(a => (
                                                <option key={a.id} value={a.id}>
                                                    {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}) {a.balance ? `• Bal: ${formatMoney(a.balance.available_balance)}` : ""}
                                                </option>
                                            ))}
                                        </>
                                    ) : (
                                        <option value="">No Active CASA Account Available for Borrower</option>
                                    )}
                                </Select>
                            </Field>

                            <Field label="Disbursement Notes">
                                <Input
                                    value={disburseForm.notes}
                                    onChange={(e) => setDisburseForm({ ...disburseForm, notes: e.target.value })}
                                />
                            </Field>

                            <div className="pt-3 border-t flex justify-end gap-2.5">
                                <Button variant="ghost" onClick={() => setShowDisburseModal(false)}>
                                    Cancel
                                </Button>
                                <Button
                                    disabled={disburseMutation.isPending || !hasValidAccount || !hasSufficientGlBalance}
                                    onClick={() => {
                                        if (selectedLoan && hasValidAccount && hasSufficientGlBalance) {
                                            disburseMutation.mutate({
                                                loanId: selectedLoan.id,
                                                amount: disburseForm.amount,
                                                fee_amount: disburseForm.fee_amount,
                                                fee_name: disburseForm.fee_name,
                                                deduct_fee_from_disbursement: disburseForm.deduct_fee_from_disbursement,
                                                disbursement_account_id: disburseForm.disbursement_account_id || borrowerCasaAccounts[0]?.id || undefined,
                                                source_gl_account_id: connectedSourceGl?.id || undefined,
                                                notes: disburseForm.notes,
                                            });
                                        }
                                    }}
                                    className={(!hasValidAccount || !hasSufficientGlBalance) ? "bg-slate-300 text-slate-500 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"}
                                >
                                    {disburseMutation.isPending ? "Disbursing & Posting Journal..." : "Confirm Disbursement & Post GL"}
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: LOAN FEE ASSESSMENT, CORRECTION & COLLECTION         */}
            {/* ============================================================ */}
            <Modal
                open={showChargeFeeModal}
                title={`Loan Fee Assessment & Correction — ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowChargeFeeModal(false)}
            >
                {(() => {
                    const borrowerCasaAccounts = accountsList.filter((a) => {
                        if (!selectedLoan) return false;
                        const isDisbAcc = selectedLoan.disbursement_account_id && a.id === selectedLoan.disbursement_account_id;
                        const matchesHolder = a.holders?.some((h: any) => h.client_id === selectedLoan.client_id);
                        const matchesProp = (a as any).client_id === selectedLoan.client_id || (a as any).primary_client_id === selectedLoan.client_id;
                        const isCasa = a.account_type_code !== "LOAN" && (a as any).account_category !== "LOAN";
                        const st = String(a.status_code || "").trim().toUpperCase();
                        const isActive = st === "ACTIVE" || st === "0" || st === "APPROVED" || st === "PENDING_APPROVAL";
                        return (isDisbAcc || matchesHolder || matchesProp) && isCasa && isActive;
                    });
                    const selectedAccId = chargeFeeForm.account_id || selectedLoan?.disbursement_account_id || borrowerCasaAccounts[0]?.id || "";
                    const selectedAcc = borrowerCasaAccounts.find(a => a.id === selectedAccId) || borrowerCasaAccounts[0];
                    const avail = Number(selectedAcc?.balance?.available_balance || selectedAcc?.balance?.current_balance || 0);

                    // Compute comprehensive fee metrics
                    const totalDue = Number(selectedLoan?.total_fees_due || scheduleData?.total_fees_due || (Number(selectedLoan?.outstanding_fees || 0) + Number(selectedLoan?.total_fees_paid || 0)));
                    const totalPaid = Number(selectedLoan?.total_fees_paid || scheduleData?.total_fees_paid || 0);
                    const remainingFee = Number(selectedLoan?.outstanding_fees !== undefined ? selectedLoan.outstanding_fees : Math.max(0, totalDue - totalPaid));
                    const totalWaived = Math.max(0, totalDue - totalPaid - remainingFee);

                    const feeAmt = Number(chargeFeeForm.amount || 0);
                    const hasFunds = avail >= feeAmt;
                    const corrAmt = Number(feeCorrectionAmount || 0);
                    const newRemainingAfterCorrection = Math.max(0, remainingFee - corrAmt);

                    return (
                        <div className="space-y-4">
                            {/* ── 4-CARD KPI METRIC RIBBON ── */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-slate-500 block uppercase tracking-wider">Total Assessed</span>
                                    <span className="font-extrabold text-slate-900 text-sm">{formatMoney(totalDue)}</span>
                                    <span className="text-[9px] text-slate-400 block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-emerald-700 block uppercase tracking-wider">Paid to Date</span>
                                    <span className="font-extrabold text-emerald-800 text-sm">{formatMoney(totalPaid)}</span>
                                    <span className="text-[9px] text-emerald-600 block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className="p-2.5 bg-blue-50/60 border border-blue-200 rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-blue-700 block uppercase tracking-wider">Waived to Date</span>
                                    <span className="font-extrabold text-blue-800 text-sm">{formatMoney(totalWaived)}</span>
                                    <span className="text-[9px] text-blue-600 block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className={`p-2.5 rounded-xl text-center border ${remainingFee > 0
                                    ? "bg-amber-50 border-amber-300 ring-2 ring-amber-300/40"
                                    : "bg-emerald-50 border-emerald-300"
                                    }`}>
                                    <span className={`text-[10px] font-bold block uppercase tracking-wider ${remainingFee > 0 ? "text-amber-800" : "text-emerald-800"
                                        }`}>
                                        Fee Remaining
                                    </span>
                                    <span className={`font-black text-sm ${remainingFee > 0 ? "text-amber-900" : "text-emerald-700"
                                        }`}>
                                        {formatMoney(remainingFee)}
                                    </span>
                                    <span className={`text-[9px] font-semibold block ${remainingFee > 0 ? "text-amber-700" : "text-emerald-600"
                                        }`}>
                                        {remainingFee > 0 ? "⚠️ To be Corrected" : "✓ Cleared"}
                                    </span>
                                </div>
                            </div>

                            {/* Loan & Borrower Context */}
                            <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-700 flex justify-between items-center">
                                <div>
                                    <p className="font-bold text-slate-800">
                                        Loan: {selectedLoan?.loan_number} • <span className="font-normal text-slate-600">{productMap.get(selectedLoan?.loan_product_id || "")?.name}</span>
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                        Borrower: <strong>{clientMap.get(selectedLoan?.client_id || "") || "Client"}</strong>
                                    </p>
                                </div>
                                {remainingFee <= 0 && (
                                    <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg font-bold text-xs">
                                        ✓ Fee Fully Corrected
                                    </span>
                                )}
                            </div>

                            {/* Mode Selection Tabs */}
                            <div className="flex border-b border-slate-200 gap-2 text-xs font-bold">
                                <button
                                    type="button"
                                    onClick={() => setChargeFeeTab("CORRECT")}
                                    className={`pb-2 px-3 border-b-2 transition flex items-center gap-1.5 ${chargeFeeTab === "CORRECT"
                                        ? "border-amber-600 text-amber-700 font-extrabold"
                                        : "border-transparent text-slate-500 hover:text-slate-900"
                                        }`}
                                >
                                    <span>⚡</span>
                                    <span>Waive / Concede Fee (Fee Correction)</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setChargeFeeTab("COLLECT")}
                                    className={`pb-2 px-3 border-b-2 transition flex items-center gap-1.5 ${chargeFeeTab === "COLLECT"
                                        ? "border-indigo-600 text-indigo-700 font-extrabold"
                                        : "border-transparent text-slate-500 hover:text-slate-900"
                                        }`}
                                >
                                    <span>💵</span>
                                    <span>Collect via CASA Account</span>
                                </button>
                            </div>

                            {/* ── TAB 1: WAIVE / CONCEDE FEE (FEE CORRECTION) ── */}
                            {chargeFeeTab === "CORRECT" && (
                                <div className="space-y-3.5">
                                    <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                                        <div className="flex items-center justify-between">
                                            <p className="font-bold flex items-center gap-1.5 text-amber-900">
                                                <span>⚡</span>
                                                <span>Fee Concession / Waiver Mode</span>
                                            </p>
                                            <span className="font-bold text-amber-800 font-mono text-xs">
                                                Remaining Due: {formatMoney(remainingFee)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-amber-800">
                                            Grant a credit fee waiver / concession on this loan. This does <strong>not</strong> require the customer to have cash in their deposit account. Once waived in full, the fee button will automatically disappear.
                                        </p>
                                    </div>

                                    {/* Quick Fill Preset Buttons */}
                                    {remainingFee > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-slate-500 font-bold uppercase">Quick Presets:</span>
                                            <button
                                                type="button"
                                                onClick={() => setFeeCorrectionAmount(remainingFee)}
                                                className="px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 font-bold text-[11px] rounded-lg transition"
                                            >
                                                100% Full Waiver ({formatMoney(remainingFee)})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setFeeCorrectionAmount(Math.round(remainingFee / 2))}
                                                className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] rounded-lg transition"
                                            >
                                                50% Concession ({formatMoney(Math.round(remainingFee / 2))})
                                            </button>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Waiver / Concession Amount">
                                            <Input
                                                type="number"
                                                value={feeCorrectionAmount}
                                                onChange={(e) => setFeeCorrectionAmount(Math.max(0, Number(e.target.value)))}
                                            />
                                        </Field>

                                        <Field label="Correction Reason Code">
                                            <Select
                                                value={feeCorrectionReason}
                                                onChange={(e) => setFeeCorrectionReason(e.target.value)}
                                            >
                                                <option value="MANAGEMENT_APPROVAL">Management / Credit Committee Concession</option>
                                                <option value="GOODWILL_WAIVER">Client Goodwill / Loyalty Retention Waiver</option>
                                                <option value="FINANCIAL_HARDSHIP">Borrower Hardship / Relief Concession</option>
                                                <option value="OVERCHARGED_CLIENT">Fee Assessment Overcharge Correction</option>
                                                <option value="SYSTEM_GLITCH">System Calculation Glitch Correction</option>
                                            </Select>
                                        </Field>
                                    </div>

                                    <Field label="Correction Justification Narrative">
                                        <Input
                                            value={chargeFeeForm.notes}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, notes: e.target.value })}
                                            placeholder="e.g. Concession authorized per Credit Committee Minute #204"
                                        />
                                    </Field>

                                    {/* Live Math Impact Preview */}
                                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                                            Correction Impact Calculation:
                                        </span>
                                        <div className="grid grid-cols-3 gap-2 text-center">
                                            <div className="p-2 bg-white rounded-lg border border-slate-200">
                                                <span className="text-[10px] text-slate-400 block">Current Remaining</span>
                                                <span className="font-extrabold text-amber-700 text-xs font-mono">{formatMoney(remainingFee)}</span>
                                            </div>
                                            <div className="p-2 bg-white rounded-lg border border-slate-200">
                                                <span className="text-[10px] text-slate-400 block">Waiver / Concession</span>
                                                <span className="font-extrabold text-rose-600 text-xs font-mono">-{formatMoney(corrAmt)}</span>
                                            </div>
                                            <div className="p-2 bg-white rounded-lg border border-slate-200">
                                                <span className="text-[10px] text-slate-400 block">New Remaining After</span>
                                                <span className={`font-extrabold text-xs font-mono ${newRemainingAfterCorrection === 0 ? "text-emerald-700" : "text-amber-800"}`}>
                                                    {formatMoney(newRemainingAfterCorrection)}
                                                </span>
                                            </div>
                                        </div>
                                        {newRemainingAfterCorrection === 0 && corrAmt > 0 && (
                                            <p className="text-[11px] text-emerald-700 font-semibold text-center pt-1">
                                                ✓ This 100% waiver will clear the fee in full. The Fee button will immediately disappear from this loan.
                                            </p>
                                        )}
                                    </div>

                                    <div className="pt-3 border-t flex justify-end gap-2.5">
                                        <Button variant="ghost" onClick={() => setShowChargeFeeModal(false)}>
                                            Cancel
                                        </Button>
                                        <Button
                                            disabled={correctFeeMutation.isPending || corrAmt <= 0}
                                            onClick={() => {
                                                if (selectedLoan && corrAmt > 0) {
                                                    correctFeeMutation.mutate({
                                                        loanId: selectedLoan.id,
                                                        amount: corrAmt,
                                                        correction_type: "WAIVER",
                                                        fee_name: chargeFeeForm.fee_name || "Loan Fee Concession",
                                                        reason_code: feeCorrectionReason,
                                                        reason_narrative: chargeFeeForm.notes || `Fee waiver concession granted on loan ${selectedLoan.loan_number}`,
                                                        account_id: chargeFeeForm.account_id || selectedAcc?.id || undefined,
                                                    });
                                                }
                                            }}
                                            className={corrAmt <= 0 ? "bg-slate-300 text-slate-500 cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"}
                                        >
                                            {correctFeeMutation.isPending ? "Applying Correction..." : `Confirm Fee Waiver (${formatMoney(corrAmt)} ${selectedLoan?.currency_code})`}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {/* ── TAB 2: COLLECT FEE VIA CASA DEBIT ── */}
                            {chargeFeeTab === "COLLECT" && (
                                <div className="space-y-3.5">
                                    <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl text-xs text-indigo-900 space-y-1">
                                        <div className="flex items-center justify-between">
                                            <p className="font-bold flex items-center gap-1.5 text-indigo-900">
                                                <span>💵</span>
                                                <span>Direct CASA Account Debit Mode</span>
                                            </p>
                                            <span className="font-bold text-indigo-800 font-mono text-xs">
                                                Remaining Fee: {formatMoney(remainingFee)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-indigo-800">
                                            💡 <strong>Accounting Rule:</strong> Fee is debited from customer CASA deposit account (decreasing deposit liability 2011) and credited to fee revenue (4120).
                                        </p>
                                    </div>

                                    {/* Quick Fill Button */}
                                    {remainingFee > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-slate-500 font-bold uppercase">Fill Exact Remaining:</span>
                                            <button
                                                type="button"
                                                onClick={() => setChargeFeeForm({ ...chargeFeeForm, amount: remainingFee })}
                                                className="px-2 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-bold text-[11px] rounded-lg transition"
                                            >
                                                Settle Full Remaining ({formatMoney(remainingFee)})
                                            </button>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Fee Amount to Collect">
                                            <Input
                                                type="number"
                                                value={chargeFeeForm.amount}
                                                onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, amount: Number(e.target.value) })}
                                            />
                                        </Field>

                                        <Field label="Fee Name / Description">
                                            <Input
                                                value={chargeFeeForm.fee_name}
                                                onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, fee_name: e.target.value })}
                                            />
                                        </Field>
                                    </div>

                                    <Field label="Deduct from Client CASA Account">
                                        <Select
                                            value={chargeFeeForm.account_id}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, account_id: e.target.value })}
                                            disabled={borrowerCasaAccounts.length === 0}
                                        >
                                            {borrowerCasaAccounts.length > 0 ? (
                                                borrowerCasaAccounts.map(a => (
                                                    <option key={a.id} value={a.id}>
                                                        {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}) • Avail: {formatMoney(a.balance?.available_balance)}
                                                    </option>
                                                ))
                                            ) : (
                                                <option value="">No Active CASA Account Found for Borrower</option>
                                            )}
                                        </Select>
                                    </Field>

                                    {!hasFunds && selectedAcc && (
                                        <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 p-2.5 rounded-lg space-y-1">
                                            <p className="font-bold flex items-center gap-1 text-rose-900">
                                                <span>⚠️</span>
                                                <span>Insufficient Funds in Selected Account</span>
                                            </p>
                                            <p className="text-[11px] text-rose-700">
                                                Account has available balance of <strong>{formatMoney(avail)} {selectedLoan?.currency_code}</strong>, but fee requires <strong>{formatMoney(feeAmt)} {selectedLoan?.currency_code}</strong>.
                                            </p>
                                            <p className="text-[11px] text-amber-800 font-semibold pt-1 border-t border-rose-200/60">
                                                👉 <em>Tip: Switch to the <strong>"Waive / Concede Fee (Fee Correction)"</strong> tab above to grant a fee waiver or concession without debiting cash!</em>
                                            </p>
                                        </div>
                                    )}

                                    <Field label="Fee Notes">
                                        <Input
                                            value={chargeFeeForm.notes}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, notes: e.target.value })}
                                        />
                                    </Field>

                                    <div className="p-3 bg-slate-900 text-slate-100 rounded-xl space-y-1 font-mono text-[11px]">
                                        <span className="text-slate-400 block text-[10px] font-sans">Double-Entry Journal Entry Preview:</span>
                                        <p className="text-rose-300">• <strong>Debit (2011 Customer Deposits):</strong> {formatMoney(feeAmt)} {selectedLoan?.currency_code}</p>
                                        <p className="text-emerald-300">• <strong>Credit (4120 Fee Income):</strong> {formatMoney(feeAmt)} {selectedLoan?.currency_code}</p>
                                    </div>

                                    <div className="pt-3 border-t flex justify-end gap-2.5">
                                        <Button variant="ghost" onClick={() => setShowChargeFeeModal(false)}>
                                            Cancel
                                        </Button>
                                        <Button
                                            disabled={chargeFeeMutation.isPending || !hasFunds || feeAmt <= 0}
                                            onClick={() => {
                                                if (selectedLoan && hasFunds && feeAmt > 0) {
                                                    chargeFeeMutation.mutate({
                                                        loanId: selectedLoan.id,
                                                        amount: feeAmt,
                                                        fee_name: chargeFeeForm.fee_name,
                                                        fee_code: chargeFeeForm.fee_code,
                                                        account_id: chargeFeeForm.account_id || selectedAcc?.id || undefined,
                                                        notes: chargeFeeForm.notes,
                                                    });
                                                }
                                            }}
                                            className={(!hasFunds || feeAmt <= 0) ? "bg-slate-300 text-slate-500 cursor-not-allowed" : "bg-amber-600 hover:bg-amber-700 text-white font-semibold"}
                                        >
                                            {chargeFeeMutation.isPending ? "Posting Fee & Journal Entry..." : `Confirm & Post Fee Entry (${formatMoney(feeAmt)} ${selectedLoan?.currency_code})`}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: POST LOAN REPAYMENT (REMBOURSEMENT)                   */}
            {/* ============================================================ */}
            {/* ============================================================ */}
            {/* MODAL: POST LOAN REPAYMENT (REMBOURSEMENT)                   */}
            {/* ============================================================ */}
            <Modal
                open={showRepayModal}
                title={`Post Loan Reimbursement — ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowRepayModal(false)}
            >
                {(() => {
                    const borrowerCasaAccounts = accountsList.filter((a) => {
                        if (!selectedLoan) return false;
                        const isDisbAcc = selectedLoan.disbursement_account_id && a.id === selectedLoan.disbursement_account_id;
                        const matchesHolder = a.holders?.some((h: any) => h.client_id === selectedLoan.client_id);
                        const matchesProp = (a as any).client_id === selectedLoan.client_id || (a as any).primary_client_id === selectedLoan.client_id;
                        const isCasa = a.account_type_code !== "LOAN" && (a as any).account_category !== "LOAN";
                        const st = String(a.status_code || "").trim().toUpperCase();
                        const isActive = st === "ACTIVE" || st === "0" || st === "APPROVED" || st === "PENDING_APPROVAL";
                        return (isDisbAcc || matchesHolder || matchesProp) && isCasa && isActive;
                    });
                    if (selectedLoan?.disbursement_account_id) {
                        const mainDisbAcc = accountsList.find(a => a.id === selectedLoan.disbursement_account_id && a.account_type_code !== "LOAN");
                        if (mainDisbAcc && !borrowerCasaAccounts.some(a => a.id === mainDisbAcc.id)) {
                            borrowerCasaAccounts.unshift(mainDisbAcc);
                        }
                    }
                    const selectedAccId = repayForm.repayment_account_id || selectedLoan?.disbursement_account_id || borrowerCasaAccounts[0]?.id || "";
                    const selectedAcc = borrowerCasaAccounts.find((a) => a.id === selectedAccId) || borrowerCasaAccounts[0];
                    const availBalance = Number(selectedAcc?.balance?.available_balance ?? selectedAcc?.balance?.current_balance ?? 0);
                    const repayAmt = Number(repayForm.amount || 0);
                    const hasAccount = borrowerCasaAccounts.length > 0;
                    const hasEnoughBalance = hasAccount && availBalance >= repayAmt && repayAmt > 0;

                    // Resolve loan product and configured repayment waterfall flow
                    const loanProd = products.find(p => p.id === selectedLoan?.loan_product_id);
                    const flowCode = loanProd?.payment_flow || "PENALTIES_INTEREST_PRINCIPAL";

                    // Compute Schedule Installment Breakdown
                    const nextPendingLine = scheduleData?.lines.find((l) => l.status_code !== "PAID") || scheduleData?.lines[0];
                    const penDue = nextPendingLine
                        ? Math.max(0, Number(nextPendingLine.penalty_due || 0) - Number(nextPendingLine.penalty_paid || 0))
                        : 0;
                    const feesDue = nextPendingLine
                        ? Math.max(0, Number(nextPendingLine.fees_due || 0) - Number(nextPendingLine.fees_paid || 0))
                        : 0;
                    const princDue = nextPendingLine
                        ? Math.max(0, Number(nextPendingLine.principal_due) - Number(nextPendingLine.principal_paid))
                        : (Number(selectedLoan?.principal_amount || 0) / Math.max(1, Number(selectedLoan?.term_months || 1)));
                    const intDue = nextPendingLine
                        ? Math.max(0, Number(nextPendingLine.interest_due) - Number(nextPendingLine.interest_paid))
                        : ((Number(selectedLoan?.outstanding_principal || 0) * (Number(selectedLoan?.interest_rate || 0) / 100)) / 12);
                    const installmentTotalDue = Math.round((penDue + feesDue + princDue + intDue) * 100) / 100;

                    const totalOutstandingPrincipal = Number(selectedLoan?.outstanding_principal || 0);
                    const totalOutstandingInterest = scheduleData?.lines
                        ? scheduleData.lines.reduce((s, l) => s + Math.max(0, Number(l.interest_due) - Number(l.interest_paid)), 0)
                        : Number(selectedLoan?.outstanding_interest || (intDue * Math.max(1, Number(selectedLoan?.term_months || 1))));
                    const totalOutstandingPenalties = scheduleData?.lines
                        ? scheduleData.lines.reduce((s, l) => s + Math.max(0, Number(l.penalty_due || 0) - Number(l.penalty_paid || 0)), 0)
                        : penDue;
                    const totalLoanPayoff = Math.round((totalOutstandingPrincipal + totalOutstandingInterest + totalOutstandingPenalties) * 100) / 100;

                    const waiveInt = Boolean(repayForm.waive_interest);

                    // Multi-installment Waterfall Simulation matching backend payment flow
                    let remSim = repayAmt;
                    let simPenPaid = 0;
                    let simFeesPaid = 0;
                    let simIntPaid = 0;
                    let simPrincPaid = 0;
                    const lines = scheduleData?.lines || [];

                    // Determine components order from flowCode
                    const rawFlow = flowCode.replace(/->/g, "_").replace(/-/g, "_").replace(/>/g, "_").split("_").map(s => s.trim().toUpperCase());
                    const compOrder: string[] = [];
                    for (const tok of rawFlow) {
                        if (tok.includes("PENAL")) { if (!compOrder.includes("PENALTY")) compOrder.push("PENALTY"); }
                        else if (tok.includes("FEE") || tok.includes("CHARGE")) { if (!compOrder.includes("FEES")) compOrder.push("FEES"); }
                        else if (tok.includes("INT")) { if (!compOrder.includes("INTEREST")) compOrder.push("INTEREST"); }
                        else if (tok.includes("PRINCIP")) { if (!compOrder.includes("PRINCIPAL")) compOrder.push("PRINCIPAL"); }
                    }
                    ["PENALTY", "FEES", "INTEREST", "PRINCIPAL"].forEach(c => {
                        if (!compOrder.includes(c)) compOrder.push(c);
                    });

                    if (lines.length > 0) {
                        for (const l of lines) {
                            if (remSim <= 0) break;
                            if (l.status_code === "PAID") continue;

                            const lPenPending = Math.max(0, Number(l.penalty_due || 0) - Number(l.penalty_paid || 0));
                            const lFeePending = Math.max(0, Number(l.fees_due || 0) - Number(l.fees_paid || 0));
                            const lIntPending = waiveInt ? 0 : Math.max(0, Number(l.interest_due) - Number(l.interest_paid));
                            const lPrincPending = Math.max(0, Number(l.principal_due) - Number(l.principal_paid));

                            for (const comp of compOrder) {
                                if (remSim <= 0) break;
                                if (comp === "PENALTY") {
                                    const a = Math.min(remSim, lPenPending);
                                    remSim -= a;
                                    simPenPaid += a;
                                } else if (comp === "FEES") {
                                    const a = Math.min(remSim, lFeePending);
                                    remSim -= a;
                                    simFeesPaid += a;
                                } else if (comp === "INTEREST") {
                                    const a = Math.min(remSim, lIntPending);
                                    remSim -= a;
                                    simIntPaid += a;
                                } else if (comp === "PRINCIPAL") {
                                    const a = Math.min(remSim, lPrincPending);
                                    remSim -= a;
                                    simPrincPaid += a;
                                }
                            }
                        }
                        if (remSim > 0) {
                            const extraP = Math.min(remSim, Math.max(0, totalOutstandingPrincipal - simPrincPaid));
                            simPrincPaid += extraP;
                            remSim -= extraP;
                        }
                    } else {
                        simIntPaid = waiveInt ? 0 : Math.min(repayAmt, intDue);
                        simPrincPaid = Math.min(Math.max(0, repayAmt - simIntPaid), totalOutstandingPrincipal);
                    }

                    const previewRemPrincipal = Math.max(0, totalOutstandingPrincipal - simPrincPaid);
                    const previewRemInterest = waiveInt ? 0 : Math.max(0, totalOutstandingInterest - simIntPaid);
                    const previewRemPenalties = Math.max(0, totalOutstandingPenalties - simPenPaid);
                    const willFullyPayInstallment = (waiveInt ? repayAmt >= princDue : repayAmt >= installmentTotalDue) && (princDue > 0);

                    const accrual = scheduleData?.accrual_summary;

                    return (
                        <div className="space-y-4">
                            {/* Daily Linear Accrual Breakdown Card */}
                            {accrual && (
                                <div className="p-3.5 bg-gradient-to-r from-blue-900 via-indigo-950 to-slate-900 text-white rounded-xl shadow-xs space-y-2 border border-indigo-800/40">
                                    <div className="flex items-center justify-between text-xs border-b border-indigo-800/50 pb-2">
                                        <div className="flex items-center gap-2">
                                            <span className="w-6 h-6 rounded-lg bg-indigo-600/60 text-indigo-200 flex items-center justify-center font-bold text-xs">
                                                📆
                                            </span>
                                            <div>
                                                <p className="font-bold text-white text-xs">
                                                    Cycle #{accrual.current_cycle_installment} Daily Accrual ({accrual.days_elapsed} of {accrual.days_in_cycle} Days Elapsed)
                                                </p>
                                                <p className="text-[10px] text-slate-300">
                                                    Period: {accrual.cycle_start_date} → {accrual.cycle_due_date}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-[10px] text-indigo-300 block">Total Due Today</span>
                                            <span className="font-extrabold text-emerald-400 text-sm">
                                                {formatMoney(accrual.total_payable_today)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-slate-400 block">Daily Interest Rate</span>
                                            <span className="font-bold text-indigo-300">{formatMoney(accrual.daily_accrual_rate)}/day</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-slate-400 block">Past-Days Accrued Interest</span>
                                            <span className="font-bold text-amber-300">{formatMoney(accrual.accrued_interest_payable_today)}</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-slate-400 block">Full Scheduled Month</span>
                                            <span className="font-semibold text-slate-300">{formatMoney(accrual.expected_monthly_interest)}</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-slate-400 block">Principal Payable</span>
                                            <span className="font-bold text-emerald-300">{formatMoney(accrual.principal_payable_today)}</span>
                                        </div>
                                    </div>
                                    <p className="text-[10px] text-slate-300 pt-1 border-t border-indigo-900/50">
                                        💡 <strong>Past-Days Rule:</strong> Client only pays interest for the {accrual.days_elapsed} days elapsed in this cycle. Any payment exceeding this amount immediately reduces loan principal.
                                    </p>
                                </div>
                            )}

                            {/* Schedule & Dues Breakdown Card */}
                            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                                <div className="flex items-center justify-between text-xs border-b border-slate-200 pb-2">
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                                                Next Due: Installment #{nextPendingLine?.installment_number || 1}
                                            </span>
                                            {nextPendingLine?.due_date && (
                                                <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 text-slate-700 rounded font-mono">
                                                    Due: {nextPendingLine.due_date}
                                                </span>
                                            )}
                                        </div>
                                        <span className="font-extrabold text-slate-900 text-base">
                                            {formatMoney(waiveInt ? princDue : (accrual ? accrual.total_payable_today : installmentTotalDue))} {selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <div className="text-right text-[11px] space-y-0.5">
                                        <div className="text-slate-600">
                                            Principal Due: <strong className="text-emerald-700 font-bold">{formatMoney(princDue)}</strong>
                                        </div>
                                        <div className="text-slate-600">
                                            Interest Due: <strong className={waiveInt ? "text-slate-400 line-through" : "text-indigo-700 font-bold"}>
                                                {formatMoney(accrual ? accrual.accrued_interest_payable_today : intDue)}
                                            </strong>
                                            {waiveInt && <span className="text-emerald-600 font-bold ml-1">(Waived)</span>}
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                                    <div className="p-2 bg-white rounded-lg border border-slate-200/80">
                                        <span className="text-[10px] text-slate-500 block">Remaining Principal Balance</span>
                                        <span className="font-bold text-slate-900 text-xs">{formatMoney(totalOutstandingPrincipal)} {selectedLoan?.currency_code}</span>
                                    </div>
                                    <div className="p-2 bg-white rounded-lg border border-slate-200/80">
                                        <span className="text-[10px] text-slate-500 block">Total Remaining Interest</span>
                                        <span className={`font-bold text-xs ${waiveInt ? "text-slate-400 line-through" : "text-indigo-700"}`}>
                                            {formatMoney(totalOutstandingInterest)} {selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                </div>

                                {/* Quick Fill Buttons */}
                                <div className="grid grid-cols-2 gap-1.5 pt-1">
                                    {accrual && (
                                        <button
                                            type="button"
                                            onClick={() => setRepayForm({ ...repayForm, amount: Number(accrual.total_payable_today), waive_interest: false })}
                                            className="py-1 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-bold transition text-center"
                                            title="Pay accrued dues up to today (past days elapsed)"
                                        >
                                            🎯 Pay Today's Accrued ({formatMoney(accrual.total_payable_today)})
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: installmentTotalDue, waive_interest: false })}
                                        className="py-1 px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-[11px] font-semibold transition text-center"
                                        title="Fill scheduled installment with full month interest"
                                    >
                                        📅 Full Month #{nextPendingLine?.installment_number || 1} ({formatMoney(installmentTotalDue)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: Math.round(princDue * 100) / 100, waive_interest: true })}
                                        className="py-1 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-lg text-[11px] font-bold transition text-center"
                                        title="Early repayment: Pay principal only, waive interest"
                                    >
                                        ⚡ Principal Only ({formatMoney(princDue)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: totalOutstandingPrincipal, waive_interest: true })}
                                        className="py-1 px-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold transition text-center"
                                        title="Early full payoff: Pay principal balance only"
                                    >
                                        🚀 Early Principal Payoff ({formatMoney(totalOutstandingPrincipal)})
                                    </button>
                                </div>
                            </div>

                            {/* Early Repayment / Waive Interest Checkbox */}
                            <div className="p-3 bg-gradient-to-r from-emerald-50/80 to-teal-50/50 border border-emerald-200 rounded-xl flex items-start gap-3">
                                <input
                                    type="checkbox"
                                    id="waiveInterestCheckbox"
                                    checked={repayForm.waive_interest}
                                    onChange={(e) => setRepayForm({ ...repayForm, waive_interest: e.target.checked })}
                                    className="mt-0.5 h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                                />
                                <label htmlFor="waiveInterestCheckbox" className="text-xs text-emerald-950 cursor-pointer select-none">
                                    <span className="font-bold flex items-center gap-1">
                                        <span>⚡ Early Repayment: Waive Interest</span>
                                        <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-1.5 py-0.2 rounded-full font-bold">100% to Principal</span>
                                    </span>
                                    <span className="text-[11px] text-emerald-800 block mt-0.5 leading-relaxed">
                                        If borrower is paying before the scheduled due date, check this box to waive unaccrued interest. 100% of the funds will directly amortize the principal balance.
                                    </span>
                                </label>
                            </div>

                            {/* Warning: No Active Deposit Account */}
                            {!hasAccount && (
                                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                        <span>⚠️</span>
                                        <span>Cannot Repay: No Active Deposit Account for Client</span>
                                    </div>
                                    <p className="text-[11px] text-rose-700">
                                        Borrower <strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : ""}</strong> does not have an active Current or Savings account to deduct repayment funds from.
                                    </p>
                                </div>
                            )}

                            {/* Warning: Insufficient Funds in Main Account */}
                            {hasAccount && !hasEnoughBalance && (
                                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                        <span>⚠️</span>
                                        <span>Insufficient Funds in Client Main Account</span>
                                    </div>
                                    <p className="text-[11px] text-rose-700 leading-relaxed">
                                        Client main account <strong>{selectedAcc?.account_number}</strong> has an available balance of <strong>{formatMoney(availBalance)} {selectedLoan?.currency_code}</strong>, which is insufficient for the repayment amount of <strong>{formatMoney(repayAmt)} {selectedLoan?.currency_code}</strong>.
                                    </p>
                                    <p className="text-[10px] text-rose-600">
                                        Core Banking Rule: <em>Repayment funds must be available in the client's main deposit account to execute the deduction.</em>
                                    </p>
                                </div>
                            )}

                            {/* Success Preview & Waterfall Breakdown */}
                            {hasAccount && hasEnoughBalance && (
                                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-2.5">
                                    <div className="flex items-center justify-between font-bold text-emerald-800">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span>✅ Waterfall Deduction Preview</span>
                                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${willFullyPayInstallment ? "bg-emerald-200 text-emerald-900" : "bg-amber-200 text-amber-900"}`}>
                                                {willFullyPayInstallment ? `Installment #${nextPendingLine?.installment_number || 1} Fully Cleared` : "Partial Principal Payment"}
                                            </span>
                                        </div>
                                        <span className="text-[11px] px-2 py-0.5 bg-emerald-200/80 rounded-full font-semibold">
                                            Main Bal: {formatMoney(availBalance)} {selectedLoan?.currency_code}
                                        </span>
                                    </div>

                                    {/* Configured Product Payment Flow Indicator */}
                                    <div className="px-2.5 py-1.5 bg-white/95 rounded-lg border border-emerald-300 flex items-center justify-between text-[11px]">
                                        <span className="text-amber-800 font-bold flex items-center gap-1">
                                            <span>🌊 Configured Payment Flow:</span>
                                        </span>
                                        <span className="font-extrabold text-indigo-950 font-mono text-[10px] bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                                            {getPaymentFlowLabel(flowCode)}
                                        </span>
                                    </div>

                                    <div className={`grid ${simPenPaid > 0 || totalOutstandingPenalties > 0 ? "grid-cols-4" : "grid-cols-3"} gap-2 text-[11px] pt-0.5`}>
                                        {(simPenPaid > 0 || totalOutstandingPenalties > 0) && (
                                            <div className="bg-white/90 p-2 rounded-lg border border-amber-300">
                                                <span className="text-amber-800 font-bold block text-[10px]">1. Penalties Paid</span>
                                                <strong className="text-rose-700 font-bold">{formatMoney(simPenPaid)} {selectedLoan?.currency_code}</strong>
                                                <span className="text-[10px] text-slate-400 block pt-0.5">
                                                    Rem Pen: {formatMoney(previewRemPenalties)}
                                                </span>
                                            </div>
                                        )}
                                        <div className="bg-white/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-slate-500 block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? "2. Interest Settled" : "1. Interest Settled"}
                                            </span>
                                            {waiveInt ? (
                                                <strong className="text-emerald-700 font-bold">0.00 {selectedLoan?.currency_code} <span className="text-[10px] text-emerald-600 font-normal">(Waived)</span></strong>
                                            ) : (
                                                <strong className="text-indigo-700 font-bold">{formatMoney(simIntPaid)} {selectedLoan?.currency_code}</strong>
                                            )}
                                            <span className="text-[10px] text-slate-400 block pt-0.5">
                                                {waiveInt ? "Zero interest charged" : `Rem Int: ${formatMoney(previewRemInterest)}`}
                                            </span>
                                        </div>
                                        <div className="bg-white/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-slate-500 block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? "3. Principal Amortized" : "2. Principal Amortized"}
                                            </span>
                                            <strong className="text-emerald-700 font-bold">{formatMoney(simPrincPaid)} {selectedLoan?.currency_code}</strong>
                                            <span className="text-[10px] text-teal-600 font-semibold block pt-0.5">
                                                {waiveInt ? "100% applied to balance" : "Applied to principal"}
                                            </span>
                                        </div>
                                        <div className="bg-white/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-slate-500 block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? "4. New Balance" : "3. New Balance"}
                                            </span>
                                            <strong className="text-slate-900 font-extrabold">{formatMoney(previewRemPrincipal)} {selectedLoan?.currency_code}</strong>
                                            <span className="text-[10px] text-emerald-600 font-semibold block pt-0.5">
                                                {previewRemPrincipal === 0 ? "🎉 Loan Fully Cleared" : "Active Balance"}
                                            </span>
                                        </div>
                                    </div>
                                    <p className="text-[10px] text-emerald-700 pt-0.5">
                                        <strong>{formatMoney(repayAmt)} {selectedLoan?.currency_code}</strong> will be debited from client main account <em>{selectedAcc?.account_number}</em> and credited to loan account <em>{selectedLoan?.loan_number}</em> according to the waterfall sequence.
                                    </p>
                                </div>
                            )}

                            <Field label="Client Main Deposit Account (Deduction Source)">
                                <Select
                                    value={repayForm.repayment_account_id || selectedAcc?.id || ""}
                                    onChange={(e) => setRepayForm({ ...repayForm, repayment_account_id: e.target.value })}
                                    disabled={!hasAccount}
                                >
                                    {borrowerCasaAccounts.map((a) => {
                                        const bal = Number(a.balance?.available_balance ?? a.balance?.current_balance ?? 0);
                                        const isLow = bal < repayAmt;
                                        return (
                                            <option key={a.id} value={a.id}>
                                                {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}) • Avail: {formatMoney(bal)} {a.currency_code} {isLow ? "⚠️ Insufficient" : "✅ Funded"}
                                            </option>
                                        );
                                    })}
                                    {borrowerCasaAccounts.length === 0 && (
                                        <option value="">No Active CASA Account Found for Borrower</option>
                                    )}
                                </Select>
                            </Field>

                            <Field label="Repayment Amount">
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={repayForm.amount}
                                    onChange={(e) => setRepayForm({ ...repayForm, amount: Number(e.target.value) })}
                                />
                            </Field>

                            <div className="grid grid-cols-2 gap-3">
                                <Field label="Payment Channel">
                                    <Select
                                        value={repayForm.channel_code}
                                        onChange={(e) => setRepayForm({ ...repayForm, channel_code: e.target.value })}
                                    >
                                        <option value="TRANSFER">TRANSFER (Account Debit)</option>
                                        <option value="TELLER">TELLER (Cash Vault Deposit & Deduct)</option>
                                        <option value="MOBILE_MONEY">MOBILE MONEY</option>
                                    </Select>
                                </Field>

                                <Field label="Currency">
                                    <Input disabled value={selectedLoan?.currency_code || "RWF"} />
                                </Field>
                            </div>

                            <Field label="Transaction Reference / Notes">
                                <Input
                                    value={repayForm.notes}
                                    onChange={(e) => setRepayForm({ ...repayForm, notes: e.target.value })}
                                />
                            </Field>

                            <div className="pt-3 border-t flex justify-end gap-2.5">
                                <Button variant="ghost" onClick={() => setShowRepayModal(false)}>
                                    Cancel
                                </Button>
                                <Button
                                    disabled={repayMutation.isPending || !hasAccount || !hasEnoughBalance}
                                    onClick={() => {
                                        if (selectedLoan && hasAccount && hasEnoughBalance) {
                                            repayMutation.mutate({
                                                loanId: selectedLoan.id,
                                                amount: repayForm.amount,
                                                repayment_account_id: repayForm.repayment_account_id || selectedAcc?.id,
                                                currency_code: selectedLoan.currency_code,
                                                channel_code: repayForm.channel_code,
                                                notes: repayForm.notes,
                                                waive_interest: repayForm.waive_interest,
                                            });
                                        }
                                    }}
                                    className={(!hasAccount || !hasEnoughBalance) ? "bg-slate-300 text-slate-500 cursor-not-allowed" : "bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"}
                                >
                                    {repayMutation.isPending ? "Deducting & Liquidating Waterfall..." : "Confirm Repayment"}
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: VIEW PAYMENT AMORTIZATION SCHEDULE                    */}
            {/* ============================================================ */}
            <Modal
                open={showScheduleModal}
                size="5xl"
                title={`Amortization Schedule — ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowScheduleModal(false)}
            >
                <div className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
                    {scheduleLoading ? (
                        <Spinner label="Loading schedule..." />
                    ) : !scheduleData || scheduleData.lines.length === 0 ? (
                        <Empty message="No amortization schedule generated yet." />
                    ) : (
                        <>
                            {(() => {
                                const sortedLines = [...scheduleData.lines].sort(
                                    (a, b) => Number(a.installment_number) - Number(b.installment_number)
                                );
                                const totalExpectedInterest = sortedLines.reduce((s, l) => s + Number(l.interest_due || 0), 0);
                                const totalExpectedPenalties = sortedLines.reduce((s, l) => s + Number(l.penalty_due || 0), 0);
                                const totalScheduledPrincipal = sortedLines.reduce((s, l) => s + Number(l.principal_due || 0), 0);
                                const totalRepayable = totalScheduledPrincipal + totalExpectedInterest + totalExpectedPenalties;
                                const totalPrincPaid = sortedLines.reduce((s, l) => s + Number(l.principal_paid || 0), 0);
                                const totalIntPaid = sortedLines.reduce((s, l) => s + Number(l.interest_paid || 0), 0);
                                const totalPenPaid = sortedLines.reduce((s, l) => s + Number(l.penalty_paid || 0), 0);
                                const totalPaidOverall = totalPrincPaid + totalIntPaid + totalPenPaid;

                                let runningBal = Number(selectedLoan?.principal_amount || totalScheduledPrincipal);
                                const enrichedLines = sortedLines.map((line) => {
                                    const balBefore = runningBal;
                                    const pDue = Number(line.principal_due);
                                    const balAfter = Math.max(0, runningBal - pDue);
                                    runningBal = balAfter;
                                    return {
                                        ...line,
                                        balBefore,
                                        balAfter,
                                    };
                                });

                                return (
                                    <>
                                        {/* Schedule Controls / Action Toolbar */}
                                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-100/80 border border-slate-200 rounded-xl">
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-semibold text-slate-700">Amortization Method:</span>
                                                <Badge color="blue">{scheduleData.notes || selectedLoan?.interest_method_code || "DECLINING_BALANCE"}</Badge>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {/* Download CSV Button */}
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() => {
                                                        if (!scheduleData?.lines || !selectedLoan) return;
                                                        const sorted = [...scheduleData.lines].sort((a, b) => Number(a.installment_number) - Number(b.installment_number));
                                                        const inst = institutions.find((i) => i.id === selectedLoan.institution_id);
                                                        const client = clients.find((c) => c.id === selectedLoan.client_id);
                                                        const clientName = client ? `${client.f_name} ${client.l_name || ""}`.trim() : (selectedLoan.client?.display_name || "Borrower");

                                                        let running = Number(selectedLoan.principal_amount || 0);
                                                        const headers = [
                                                            "Installment Number",
                                                            "Due Date",
                                                            "Days Overdue",
                                                            "Principal Balance",
                                                            "Principal Due",
                                                            "Interest Due",
                                                            "Fees Due",
                                                            "Penalties Due",
                                                            "Total Installment Due",
                                                            "Principal Paid",
                                                            "Interest Paid",
                                                            "Fees Paid",
                                                            "Penalty Paid",
                                                            "Total Paid",
                                                            "Remaining Principal",
                                                            "Status",
                                                        ];

                                                        let totPrincDue = 0;
                                                        let totIntDue = 0;
                                                        let totFeesDue = 0;
                                                        let totPenDue = 0;
                                                        let totDueSum = 0;
                                                        let totPrincPaid = 0;
                                                        let totIntPaid = 0;
                                                        let totFeesPaid = 0;
                                                        let totPenPaid = 0;
                                                        let totPaidSum = 0;

                                                        const rows = sorted.map((l) => {
                                                            const balBefore = running;
                                                            const pDue = Number(l.principal_due);
                                                            const balAfter = Math.max(0, running - pDue);
                                                            running = balAfter;
                                                            const penDue = Number(l.penalty_due || 0);
                                                            const tDue = Number(l.principal_due) + Number(l.interest_due) + Number(l.fees_due || 0) + penDue;
                                                            const tPaid = Number(l.principal_paid) + Number(l.interest_paid) + Number(l.fees_paid || 0) + Number(l.penalty_paid || 0);

                                                            totPrincDue += Number(l.principal_due || 0);
                                                            totIntDue += Number(l.interest_due || 0);
                                                            totFeesDue += Number(l.fees_due || 0);
                                                            totPenDue += penDue;
                                                            totDueSum += tDue;
                                                            totPrincPaid += Number(l.principal_paid || 0);
                                                            totIntPaid += Number(l.interest_paid || 0);
                                                            totFeesPaid += Number(l.fees_paid || 0);
                                                            totPenPaid += Number(l.penalty_paid || 0);
                                                            totPaidSum += tPaid;

                                                            return [
                                                                l.installment_number,
                                                                l.due_date,
                                                                Number(l.days_past_due || 0),
                                                                balBefore.toFixed(2),
                                                                Number(l.principal_due).toFixed(2),
                                                                Number(l.interest_due).toFixed(2),
                                                                Number(l.fees_due || 0).toFixed(2),
                                                                penDue.toFixed(2),
                                                                tDue.toFixed(2),
                                                                Number(l.principal_paid).toFixed(2),
                                                                Number(l.interest_paid).toFixed(2),
                                                                Number(l.fees_paid).toFixed(2),
                                                                Number(l.penalty_paid).toFixed(2),
                                                                tPaid.toFixed(2),
                                                                balAfter.toFixed(2),
                                                                l.status_code,
                                                            ];
                                                        });

                                                        const loanRef = selectedLoan.loan_number || selectedLoan.id;
                                                        downloadBrandedCSV({
                                                            filename: `Loan_Schedule_${loanRef}`,
                                                            headers,
                                                            rows,
                                                            meta: {
                                                                institutionName: inst?.name || user?.institution_name,
                                                                institutionCode: inst?.code || user?.institution_code,
                                                                institutionLogo: inst?.logo_url || user?.institution_logo,
                                                                reportTitle: "Official Loan Amortization Repayment Schedule",
                                                                reportCode: `LN_SCHED_${loanRef}`,
                                                                period: `Term: ${selectedLoan.term_months || 0} Months`,
                                                                generatedBy: user?.employee_name || user?.username,
                                                                department: user?.department_name || "Credit Risk & Lending Operations",
                                                                extraMeta: {
                                                                    "Loan Account Number": selectedLoan.loan_number,
                                                                    "Borrower Client": clientName,
                                                                    "Principal Amount": `${Number(selectedLoan.principal_amount || 0).toFixed(2)} ${selectedLoan.currency_code || "RWF"}`,
                                                                    "Interest Rate": `${selectedLoan.interest_rate || 0}%`,
                                                                    "Disbursement Date": selectedLoan.disbursement_date || "—",
                                                                    "Maturity Date": selectedLoan.maturity_date || "—",
                                                                    "Loan Status": selectedLoan.status_code,
                                                                },
                                                            },
                                                            footerRows: [
                                                                [
                                                                    "TOTALS",
                                                                    "Schedule Totals",
                                                                    "—",
                                                                    "—",
                                                                    totPrincDue.toFixed(2),
                                                                    totIntDue.toFixed(2),
                                                                    totFeesDue.toFixed(2),
                                                                    totPenDue.toFixed(2),
                                                                    totDueSum.toFixed(2),
                                                                    totPrincPaid.toFixed(2),
                                                                    totIntPaid.toFixed(2),
                                                                    totFeesPaid.toFixed(2),
                                                                    totPenPaid.toFixed(2),
                                                                    totPaidSum.toFixed(2),
                                                                    "0.00",
                                                                    "VERIFIED",
                                                                ],
                                                            ],
                                                        });
                                                    }}
                                                    className="text-xs py-1 px-2.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium flex items-center gap-1.5 shadow-2xs"
                                                    title="Download loan amortization schedule as branded CSV spreadsheet with institution logo"
                                                >
                                                    📥 Download CSV
                                                </Button>

                                                {/* Download / Print Statement Button */}
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() => {
                                                        if (!scheduleData?.lines || !selectedLoan) return;
                                                        const sorted = [...scheduleData.lines].sort((a, b) => Number(a.installment_number) - Number(b.installment_number));
                                                        const inst = institutions.find((i) => i.id === selectedLoan.institution_id);
                                                        const client = clients.find((c) => c.id === selectedLoan.client_id);
                                                        const clientName = client ? `${client.f_name} ${client.l_name || ""}`.trim() : (selectedLoan.client?.display_name || "Borrower");
                                                        const instName = inst?.name || user?.institution_name || "DOEZ CORE BANKING SYSTEM";
                                                        const instLogo = inst?.logo || user?.institution_logo || "/logo.png";
                                                        const currency = selectedLoan.currency_code || "RWF";

                                                        let running = Number(selectedLoan.principal_amount || 0);
                                                        const tableRowsHtml = sorted.map((l) => {
                                                            const balBefore = running;
                                                            const pDue = Number(l.principal_due);
                                                            const balAfter = Math.max(0, running - pDue);
                                                            running = balAfter;
                                                            const penDue = Number(l.penalty_due || 0);
                                                            const tDue = Number(l.principal_due) + Number(l.interest_due) + Number(l.fees_due || 0) + penDue;
                                                            const tPaid = Number(l.principal_paid) + Number(l.interest_paid) + Number(l.fees_paid || 0) + Number(l.penalty_paid || 0);
                                                            const dpd = Number(l.days_past_due || 0);
                                                            return `
                                                                <tr style="${dpd > 0 ? 'background: #fff1f2;' : ''}">
                                                                    <td style="text-align: center; font-weight: bold;">${l.installment_number}</td>
                                                                    <td style="text-align: center;">${l.due_date}</td>
                                                                    <td style="text-align: center; font-weight: bold; color: ${dpd > 0 ? '#b91c1c' : '#64748b'};">${dpd > 0 ? `${dpd}d` : '—'}</td>
                                                                    <td style="text-align: right; font-family: monospace;">${balBefore.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; font-weight: 600;">${pDue.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; color: #4338ca;">${Number(l.interest_due).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; color: #b91c1c; font-weight: 600;">${penDue > 0 ? penDue.toLocaleString(undefined, { minimumFractionDigits: 2 }) : "0.00"}</td>
                                                                    <td style="text-align: right; font-weight: bold;">${tDue.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; color: #047857;">${Number(l.principal_paid).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; color: #0284c7;">${Number(l.interest_paid).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; color: #b91c1c;">${Number(l.penalty_paid || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: right; font-weight: bold;">${tPaid.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                                                    <td style="text-align: center;"><span style="padding: 2px 6px; border-radius: 4px; font-size: 9px; font-weight: bold; background: ${l.status_code === 'PAID' ? '#dcfce7; color: #15803d;' : '#f1f5f9; color: #475569;'}">${l.status_code}</span></td>
                                                                </tr>
                                                            `;
                                                        }).join("");

                                                        const totalScheduledPrincipal = sorted.reduce((s, l) => s + Number(l.principal_due), 0);
                                                        const totalExpectedInterest = sorted.reduce((s, l) => s + Number(l.interest_due), 0);
                                                        const totalRepayable = totalScheduledPrincipal + totalExpectedInterest;
                                                        const totalPrincPaid = sorted.reduce((s, l) => s + Number(l.principal_paid), 0);
                                                        const outstanding = Math.max(0, totalScheduledPrincipal - totalPrincPaid);

                                                        const win = window.open("", "_blank");
                                                        if (!win) return;
                                                        win.document.write(`
                                                            <!DOCTYPE html>
                                                            <html>
                                                            <head>
                                                                <title>Loan Amortization Schedule - ${selectedLoan.loan_number}</title>
                                                                <style>
                                                                    @page { size: A4 landscape; margin: 8mm; }
                                                                    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 20px; font-size: 11px; }
                                                                    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px; }
                                                                    .logo-area { display: flex; align-items: center; gap: 12px; }
                                                                    .logo-area img { height: 42px; max-width: 120px; object-fit: contain; }
                                                                    .doc-meta { text-align: right; font-size: 10px; color: #475569; }
                                                                    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; margin-bottom: 14px; font-size: 11px; }
                                                                    .meta-item strong { display: block; font-size: 9px; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
                                                                    .kpi-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
                                                                    .kpi-box { background: #f1f5f9; border-radius: 6px; padding: 8px 10px; text-align: center; border: 1px solid #e2e8f0; }
                                                                    .kpi-box .lbl { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: 600; }
                                                                    .kpi-box .val { font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 3px; font-family: monospace; }
                                                                    table { width: 100%; border-collapse: collapse; font-size: 10px; }
                                                                    th { background: #f1f5f9; padding: 6px 5px; text-transform: uppercase; font-size: 9px; border-bottom: 2px solid #cbd5e1; font-weight: 700; color: #334155; }
                                                                    td { padding: 5px 5px; border-bottom: 1px solid #e2e8f0; }
                                                                    tr:nth-child(even) { background: #f8fafc; }
                                                                    .sig-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 25px; padding-top: 15px; border-top: 1px dashed #cbd5e1; }
                                                                    .sig-box { text-align: center; font-size: 10px; color: #64748b; }
                                                                    .sig-line { border-bottom: 1px solid #94a3b8; height: 30px; margin-bottom: 4px; }
                                                                    .print-bar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 12px; }
                                                                    .print-bar button { padding: 6px 14px; background: #4f46e5; color: white; border: none; border-radius: 6px; font-size: 12px; font-weight: bold; cursor: pointer; }
                                                                    @media print { .print-bar { display: none; } }
                                                                </style>
                                                            </head>
                                                            <body>
                                                                <div class="print-bar">
                                                                    <button onclick="window.print()">🖨️ Print / Save as PDF</button>
                                                                </div>
                                                                <div class="header">
                                                                    <div class="logo-area">
                                                                        <img src="${instLogo}" alt="Logo" onerror="this.style.display='none'" />
                                                                        <div>
                                                                            <h1 style="margin: 0; font-size: 15px; font-weight: 800;">${instName}</h1>
                                                                            <p style="margin: 2px 0 0; font-size: 10px; color: #475569;">Official Loan Repayment & Amortization Schedule</p>
                                                                        </div>
                                                                    </div>
                                                                    <div class="doc-meta">
                                                                        <div><strong>Facility Ref:</strong> ${selectedLoan.loan_number}</div>
                                                                        <div><strong>Printed At:</strong> ${new Date().toLocaleString()}</div>
                                                                        <div><strong>Officer:</strong> ${user?.employee_name || user?.username || "Credit Officer"}</div>
                                                                    </div>
                                                                </div>

                                                                <div class="meta-grid">
                                                                    <div class="meta-item"><strong>Borrower Name</strong>${clientName}</div>
                                                                    <div class="meta-item"><strong>Loan Principal</strong>${Number(selectedLoan.principal_amount).toLocaleString()} ${currency}</div>
                                                                    <div class="meta-item"><strong>Interest Rate / Method</strong>${selectedLoan.interest_rate}% p.a. · ${scheduleData.notes || selectedLoan.interest_method_code || "Declining Balance"}</div>
                                                                    <div class="meta-item"><strong>Tenor / Installments</strong>${scheduleData.total_installments} Months</div>
                                                                </div>

                                                                <div class="kpi-row">
                                                                    <div class="kpi-box"><div class="lbl">Principal Sum</div><div class="val">${totalScheduledPrincipal.toLocaleString()} ${currency}</div></div>
                                                                    <div class="kpi-box"><div class="lbl">Total Interest</div><div class="val" style="color: #4338ca;">${totalExpectedInterest.toLocaleString()} ${currency}</div></div>
                                                                    <div class="kpi-box"><div class="lbl">Total Repayable</div><div class="val">${totalRepayable.toLocaleString()} ${currency}</div></div>
                                                                    <div class="kpi-box"><div class="lbl">Recovered</div><div class="val" style="color: #047857;">${totalPrincPaid.toLocaleString()} ${currency}</div></div>
                                                                    <div class="kpi-box"><div class="lbl">Outstanding</div><div class="val" style="color: #b45309;">${outstanding.toLocaleString()} ${currency}</div></div>
                                                                </div>

                                                                <table>
                                                                    <thead>
                                                                        <tr>
                                                                            <th>#</th>
                                                                            <th>Due Date</th>
                                                                            <th style="text-align: center; color: #b91c1c;">Overdue</th>
                                                                            <th style="text-align: right;">Principal Balance</th>
                                                                            <th style="text-align: right;">Principal Due</th>
                                                                            <th style="text-align: right;">Interest Due</th>
                                                                            <th style="text-align: right; color: #b91c1c;">Penalties</th>
                                                                            <th style="text-align: right;">Total Due</th>
                                                                            <th style="text-align: right;">Principal Paid</th>
                                                                            <th style="text-align: right;">Interest Paid</th>
                                                                            <th style="text-align: right; color: #b91c1c;">Penalty Paid</th>
                                                                            <th style="text-align: right;">Total Paid</th>
                                                                            <th style="text-align: center;">Status</th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        ${tableRowsHtml}
                                                                    </tbody>
                                                                </table>

                                                                <div class="sig-grid">
                                                                    <div class="sig-box"><div class="sig-line"></div>Credit Appraisal Officer</div>
                                                                    <div class="sig-box"><div class="sig-line"></div>Branch Manager / Authorizer</div>
                                                                    <div class="sig-box"><div class="sig-line"></div>Borrower Acknowledgement</div>
                                                                </div>
                                                            </body>
                                                            </html>
                                                        `);
                                                        win.document.close();
                                                    }}
                                                    className="text-xs py-1 px-2.5 bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-medium flex items-center gap-1.5 shadow-2xs"
                                                    title="Open official printable loan amortization schedule statement"
                                                >
                                                    🖨️ Print / PDF Document
                                                </Button>

                                                <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-slate-200 shadow-2xs">
                                                    <select
                                                        value={recalcMethod || selectedLoan?.interest_method_code || "DECLINING_BALANCE"}
                                                        onChange={(e) => setRecalcMethod(e.target.value)}
                                                        className="text-xs py-1 px-2 border-0 bg-transparent text-slate-700 font-semibold focus:ring-0 cursor-pointer"
                                                        title="Select interest calculation method to recalculate schedule"
                                                    >
                                                        {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                                            <option key={m.code} value={m.code}>{m.label}</option>
                                                        ))}
                                                    </select>
                                                    <Button
                                                        size="sm"
                                                        onClick={() => {
                                                            if (selectedLoan) {
                                                                const rawRate = Number(selectedLoan.interest_rate);
                                                                const correctedRate = rawRate > 0 && rawRate < 1 ? rawRate * 100 : rawRate;
                                                                regenerateScheduleMutation.mutate({
                                                                    loanId: selectedLoan.id,
                                                                    rate: correctedRate > 0 ? correctedRate : 24,
                                                                    method: recalcMethod || selectedLoan.interest_method_code || "DECLINING_BALANCE",
                                                                });
                                                            }
                                                        }}
                                                        loading={regenerateScheduleMutation.isPending}
                                                        className="text-xs py-1 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium flex items-center gap-1 shadow-xs"
                                                    >
                                                        🔄 Recalculate Schedule
                                                    </Button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Active Cycle Daily Accrual Banner */}
                                        {scheduleData.accrual_summary && (
                                            <div className="p-3.5 bg-gradient-to-r from-blue-900 via-indigo-950 to-slate-900 text-white rounded-xl shadow-xs space-y-2 border border-indigo-800/40">
                                                <div className="flex items-center justify-between text-xs border-b border-indigo-800/50 pb-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className="w-6 h-6 rounded-lg bg-indigo-600/60 text-indigo-200 flex items-center justify-center font-bold text-xs">
                                                            📈
                                                        </span>
                                                        <div>
                                                            <p className="font-bold text-white text-xs">
                                                                Active Cycle #{scheduleData.accrual_summary.current_cycle_installment} Daily Linear Accrual
                                                            </p>
                                                            <p className="text-[10px] text-slate-300">
                                                                {scheduleData.accrual_summary.days_elapsed} of {scheduleData.accrual_summary.days_in_cycle} days elapsed ({scheduleData.accrual_summary.cycle_start_date} → {scheduleData.accrual_summary.cycle_due_date})
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-[10px] text-indigo-300 block">Payable Dues If Settled Today</span>
                                                        <span className="font-extrabold text-emerald-400 text-sm">
                                                            {formatMoney(scheduleData.accrual_summary.total_payable_today)} {selectedLoan?.currency_code}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-slate-400 block">Daily Accrual Increment</span>
                                                        <span className="font-bold text-indigo-300">{formatMoney(scheduleData.accrual_summary.daily_accrual_rate)}/day</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-slate-400 block">Accrued Interest (Past {scheduleData.accrual_summary.days_elapsed} Days)</span>
                                                        <span className="font-bold text-amber-300">{formatMoney(scheduleData.accrual_summary.accrued_interest_to_date)}</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-slate-400 block">Full Month Scheduled Interest</span>
                                                        <span className="font-semibold text-slate-300">{formatMoney(scheduleData.accrual_summary.expected_monthly_interest)}</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-slate-400 block">Remaining Principal Due</span>
                                                        <span className="font-bold text-emerald-300">{formatMoney(scheduleData.accrual_summary.principal_payable_today)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                                            <div>
                                                <span className="text-[10px] text-slate-500 block uppercase font-semibold">Tenor</span>
                                                <span className="font-bold text-slate-800">{scheduleData.total_installments} Months</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-500 block uppercase font-semibold">Principal Sum</span>
                                                <span className="font-bold text-emerald-700">{formatMoney(selectedLoan?.principal_amount)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-500 block uppercase font-semibold">Total Interest ({formatRate(selectedLoan?.interest_rate)})</span>
                                                <span className="font-bold text-indigo-700">{formatMoney(totalExpectedInterest)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-500 block uppercase font-semibold">Total Penalties</span>
                                                <span className="font-bold text-rose-700">{formatMoney(totalExpectedPenalties)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-500 block uppercase font-semibold">Total Repayable</span>
                                                <span className="font-extrabold text-slate-900">{formatMoney(totalRepayable)} {selectedLoan?.currency_code}</span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-emerald-50/60 p-2.5 rounded-xl border border-emerald-200/80">
                                            <div>
                                                <span className="text-[10px] text-emerald-800 block font-semibold">Principal Recovered</span>
                                                <span className="font-bold text-emerald-700">{formatMoney(totalPrincPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-indigo-800 block font-semibold">Interest Collected</span>
                                                <span className="font-bold text-indigo-700">{formatMoney(totalIntPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-rose-800 block font-semibold">Penalties Paid</span>
                                                <span className="font-bold text-rose-700">{formatMoney(totalPenPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-slate-700 block font-semibold">Outstanding Principal</span>
                                                <span className="font-extrabold text-slate-900">{formatMoney(selectedLoan?.outstanding_principal ?? (totalScheduledPrincipal - totalPrincPaid))} {selectedLoan?.currency_code}</span>
                                            </div>
                                        </div>

                                        <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                            <table className="w-full text-left text-xs">
                                                <thead className="bg-slate-50 text-slate-700 font-semibold border-b">
                                                    <tr>
                                                        <th className="p-2.5 text-center">#</th>
                                                        <th className="p-2.5">Due Date</th>
                                                        <th className="p-2.5 text-center text-rose-700">Days Overdue</th>
                                                        <th className="p-2.5 text-right">Principal Balance</th>
                                                        <th className="p-2.5 text-right">Principal Due</th>
                                                        <th className="p-2.5 text-right">Interest Due</th>
                                                        <th className="p-2.5 text-right text-rose-700">Penalties</th>
                                                        <th className="p-2.5 text-right">Total Due</th>
                                                        <th className="p-2.5 text-right">Principal Paid</th>
                                                        <th className="p-2.5 text-right">Interest Paid</th>
                                                        <th className="p-2.5 text-right text-rose-700">Penalty Paid</th>
                                                        <th className="p-2.5 text-right">Total Paid</th>
                                                        <th className="p-2.5 text-center">Status</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {enrichedLines.map((line) => {
                                                        const dpd = Number(line.days_past_due || 0);
                                                        const pDue = Number(line.penalty_due || 0);
                                                        const pPaid = Number(line.penalty_paid || 0);
                                                        const totalDue = Number(line.principal_due) + Number(line.interest_due) + Number(line.fees_due || 0) + pDue;
                                                        const totalPaid = Number(line.principal_paid) + Number(line.interest_paid) + Number(line.fees_paid || 0) + pPaid;
                                                        const isLineOverdue = dpd > 0 && line.status_code !== "PAID";
                                                        return (
                                                            <tr key={line.id} className={`hover:bg-slate-50/80 ${isLineOverdue ? "bg-rose-50/30" : ""}`}>
                                                                <td className="p-2.5 text-center font-bold text-slate-700">{line.installment_number}</td>
                                                                <td className="p-2.5 font-medium text-slate-900">{line.due_date}</td>
                                                                <td className="p-2.5 text-center">
                                                                    {isLineOverdue ? (
                                                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs">
                                                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                                                            {dpd}d overdue
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-slate-400 font-mono text-[11px]">—</span>
                                                                    )}
                                                                </td>
                                                                <td className="p-2.5 text-right font-mono text-slate-600">{formatMoney(line.balBefore)}</td>
                                                                <td className="p-2.5 text-right font-semibold text-slate-800">{formatMoney(line.principal_due)}</td>
                                                                <td className="p-2.5 text-right text-indigo-700 font-medium">{formatMoney(line.interest_due)}</td>
                                                                <td className="p-2.5 text-right font-semibold text-rose-600">
                                                                    {pDue > 0 ? (
                                                                        <span className="inline-flex items-center gap-1 font-bold text-rose-700">
                                                                            {formatMoney(pDue)}
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-slate-400">0.00</span>
                                                                    )}
                                                                </td>
                                                                <td className="p-2.5 text-right font-extrabold text-slate-900">{formatMoney(totalDue)}</td>
                                                                <td className="p-2.5 text-right font-semibold text-emerald-700">{formatMoney(line.principal_paid)}</td>
                                                                <td className="p-2.5 text-right font-medium text-indigo-600">{formatMoney(line.interest_paid)}</td>
                                                                <td className="p-2.5 text-right font-medium text-rose-600">{formatMoney(pPaid)}</td>
                                                                <td className="p-2.5 text-right font-bold text-blue-700">{formatMoney(totalPaid)}</td>
                                                                <td className="p-2.5 text-center">
                                                                    <Badge color={isLineOverdue ? "red" : getStatusColor(line.status_code)}>
                                                                        {isLineOverdue ? "OVERDUE" : line.status_code}
                                                                    </Badge>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </>
                                );
                            })()}
                        </>
                    )}
                </div>
            </Modal>
        </div>
    );
};
