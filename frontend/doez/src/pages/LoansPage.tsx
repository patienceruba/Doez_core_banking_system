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
import { LoanRepaymentCorrectionsModal } from "./loans/LoanRepaymentCorrectionsModal";
import { useLanguage } from "../context";
import { ChevronDown } from "lucide-react";

const isRepayableLoanStatus = (statusCode: string) =>
    ["ACTIVE", "OVERDUE", "DELINQUENT", "DEFAULTED", "IN_ARREARS", "NON_PERFORMING"].includes(
        statusCode.toUpperCase()
    );

export const LoansPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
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
    const canExecuteDisbursement = Boolean(
        user?.permissions?.some((permission) => permission.toUpperCase() === "LOAN_LOANDISBURSEMENT_APPROVE")
        && user.roles.some((role) => role.toUpperCase() === "SUPERVISOR")
    );
    const canRepayLoan = isAdmin || hasAnyPermission(["LOAN_LOANREPAYMENT_CREATE", "LOAN_LOANREPAYMENT_APPROVE"]);
    const canRequestRepaymentCorrection = isAdmin || hasPermission("LOAN_LOANREPAYMENT_CREATE");
    const canApproveRepaymentCorrection = isAdmin || hasPermission("LOAN_LOANREPAYMENT_APPROVE");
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
            alert(translate("Standard Chart of Accounts seeded successfully!"));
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
    const [showRepaymentCorrectionsModal, setShowRepaymentCorrectionsModal] = useState(false);
    const [showAutoRepaymentMandateModal, setShowAutoRepaymentMandateModal] = useState(false);
    const [showScheduleModal, setShowScheduleModal] = useState(false);
    const [expandedScheduleLineId, setExpandedScheduleLineId] = useState<string | null>(null);
    const [showApproveModal, setShowApproveModal] = useState(false);

    const {
        data: collateralTypeSettings = [],
        isLoading: collateralSettingsLoading,
        error: collateralSettingsError,
    } = useQuery({
        queryKey: ["collateral-settings", selectedInstId],
        queryFn: () => LoanAPI.getCollateralSettings(selectedInstId && selectedInstId !== "ALL" ? selectedInstId : undefined),
        enabled: showCreateAppModal && Boolean(selectedInstId),
    });

    const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);
    const [selectedApp, setSelectedApp] = useState<LoanApplication | null>(null);
    const [editingProduct, setEditingProduct] = useState<LoanProduct | null>(null);
    const [editProductForm, setEditProductForm] = useState<Partial<LoanProductCreatePayload>>({});
    const [recalcMethod, setRecalcMethod] = useState<string>("");
    const [autoRepaymentMandateForm, setAutoRepaymentMandateForm] = useState({
        funding_account_id: "",
        consent_reference: "",
    });

    const { data: autoRepaymentMandates = [], isLoading: autoRepaymentMandatesLoading } = useQuery({
        queryKey: ["loan-auto-repayment-mandates", selectedLoan?.client_id],
        queryFn: () => LoanAPI.listAutoRepaymentMandates(selectedLoan!.client_id),
        enabled: showAutoRepaymentMandateModal && !!selectedLoan,
    });

    useEffect(() => {
        if (!showAutoRepaymentMandateModal || !selectedLoan || autoRepaymentMandatesLoading) return;
        const mandate = autoRepaymentMandates.find(
            (item) => item.currency_code === selectedLoan.currency_code
        );
        setAutoRepaymentMandateForm({
            funding_account_id: mandate?.funding_account_id || "",
            consent_reference: mandate?.consent_reference || "",
        });
    }, [autoRepaymentMandatesLoading, autoRepaymentMandates, selectedLoan, showAutoRepaymentMandateModal]);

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
    const collateralSettingsByType = useMemo(
        () => new Map(collateralTypeSettings.map((setting) => [setting.collateral_type_code.toUpperCase(), setting])),
        [collateralTypeSettings]
    );
    const collateralLoanSupport = useMemo(
        () => collateralsList.reduce((total, collateral) => {
            const setting = collateralSettingsByType.get(collateral.type.toUpperCase());
            const marketValue = Number(collateral.value);
            const maxLtv = Number(setting?.max_ltv_percentage);
            if (!setting?.is_active || !Number.isFinite(marketValue) || marketValue < 0 || !Number.isFinite(maxLtv) || maxLtv <= 0) return total;
            return total + marketValue * maxLtv / 100;
        }, 0),
        [collateralsList, collateralSettingsByType]
    );
    const invalidCollateralValue = collateralsList.some(
        (collateral) => !Number.isFinite(Number(collateral.value)) || Number(collateral.value) < 0
    );
    const missingCollateralPolicy = collateralsList.some((collateral) => {
        const setting = collateralSettingsByType.get(collateral.type.toUpperCase());
        return !setting?.is_active || Number(setting.max_ltv_percentage) <= 0;
    });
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
    const collateralCoverageMeetsRequest =
        collateralsList.length > 0 &&
        !collateralSettingsError &&
        !invalidCollateralValue &&
        !missingCollateralPolicy &&
        collateralLoanSupport >= Number(appForm.requested_amount || 0);
    const selectedAppProduct = products.find((product) => product.id === appForm.loan_product_id);
    const collateralValidationRequired = Boolean(selectedAppProduct?.requires_collateral || collateralsList.length > 0);
    const collateralFormBlocked = collateralValidationRequired && !collateralCoverageMeetsRequest;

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
            qc.invalidateQueries({ queryKey: ["accounts-for-loans", selectedInstId] });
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

    const authorizeAutoRepaymentMandateMutation = useMutation({
        mutationFn: () => {
            if (!selectedLoan) throw new Error("Select a loan before authorizing automatic repayment.");
            return LoanAPI.authorizeAutoRepaymentMandate(selectedLoan.client_id, autoRepaymentMandateForm);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-auto-repayment-mandates", selectedLoan?.client_id] });
            setShowAutoRepaymentMandateModal(false);
            setActionBanner({
                type: "success",
                message: "Mandate saved. The system checks the designated current account for overdue instalments now, and again during EOD and after deposits.",
            });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({ type: "error", message: msg });
            alert(msg);
        },
    });

    const revokeAutoRepaymentMandateMutation = useMutation({
        mutationFn: (mandateId: string) => LoanAPI.revokeAutoRepaymentMandate(mandateId, "Client mandate revoked by authorized staff."),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["loan-auto-repayment-mandates", selectedLoan?.client_id] });
            setShowAutoRepaymentMandateModal(false);
            setActionBanner({ type: "success", message: "Automatic loan repayment mandate revoked." });
        },
        onError: (err) => {
            const msg = formatErrorMessage(err);
            setActionBanner({ type: "error", message: msg });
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
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-paper-2 p-5 rounded-2xl shadow-sm border border-rule/80">
                <div className="flex items-center gap-4">
                    <div>
                        <div className="flex items-center gap-3">
                            <h1 className="text-xl font-extrabold text-ink tracking-tight">{translate("Loans & Credit Management")}</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                                {translate("Portfolio & Amortization")}</span>
                        </div>
                        <p className="text-xs text-muted mt-0.5">
                            {translate("Manage credit products, loan origination, multi-tier approvals, disbursements, and waterfall repayments.")}</p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-64">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="bg-paper-3 font-medium text-xs py-1.5"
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
                            className="text-xs py-2 px-3.5 border-rule text-ink-2 hover:bg-paper-3 flex items-center gap-1.5 font-medium"
                        >
                            <span>{translate("New Product")}</span>
                        </Button>
                    )}

                    {canCreateApp && (
                        <Button
                            variant="ghost"
                            disabled={products.length === 0}
                            title={products.length === 0 ? translate("Cannot apply for loan: No loan products exist. Please create a loan product first.") : translate("")}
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
                            className={`text-xs py-2 px-3.5 border-rule flex items-center gap-1.5 font-medium ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-paper-3 text-muted" : "text-ink-2 hover:bg-paper-3"}`}
                        >
                            <span>{translate("New Application")}</span>
                        </Button>
                    )}

                    {canBookLoan && (
                        <Button
                            disabled={products.length === 0}
                            title={products.length === 0 ? translate("Cannot book loan: No loan products exist. Please create a loan product first.") : translate("")}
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
                            className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-slate-300 text-muted shadow-none" : "bg-chrome hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25"}`}
                        >
                            <span>{translate("Book New Loan")}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* No Products Available Warning Banner */}
            {canViewProducts && products.length === 0 && !productsLoading && !productsError && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2.5">
                        <div>
                            <p className="font-bold text-sm text-amber-950">{translate("No Loan Products Configured")}</p>
                            <p className="text-amber-800 mt-0.5">
                                {translate("You cannot submit loan applications or book loans because no loan products are configured for this institution.")}</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {(canCreateProduct || canBookLoan) && (
                            <Button
                                onClick={() => seedLoansMutation.mutate()}
                                disabled={seedLoansMutation.isPending}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs py-1.5 px-3 font-semibold whitespace-nowrap shadow-sm flex items-center gap-1.5"
                            >
                                <span>{seedLoansMutation.isPending ? translate("Provisioning...") : translate("Auto-Seed Standard Portfolio")}</span>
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
                                {translate("+ Create Custom Product")}</Button>
                        )}
                    </div>
                </div>
            )}

            {/* Action Notification Banner */}
            {actionBanner && (
                <div
                    className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-medium transition-colors ${actionBanner.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : actionBanner.type === "error"
                            ? "bg-rose-50 border-rose-200 text-rose-900"
                            : "bg-amber-50 border-amber-200 text-amber-900"
                        }`}
                >
                    <div className="flex items-center gap-2">
                        <span>{actionBanner.type === "success" ? translate("") : actionBanner.type === "error" ? translate("") : translate("")}</span>
                        <span>{actionBanner.message}</span>
                    </div>
                    <button
                        onClick={() => setActionBanner(null)}
                        className="text-muted hover:text-ink-2 font-bold ml-3 text-sm"
                    >
                        
                    </button>
                </div>
            )}

            {/* KPI Financial Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
                {/* Total Portfolio Disbursed */}
                <Card className="p-4 bg-paper-2 border-rule shadow-sm min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400 font-semibold mb-1">
                        <span className="truncate">{translate("Total Portfolio Disbursed")}</span>
                    </div>
                    <div
                        className="text-lg xl:text-xl font-bold text-ink tabular-nums tracking-tight mt-1 truncate"
                        title={loansLoading ? translate("Loading") : formatMoney(totalPrincipal)}
                    >
                        {loansLoading ? translate("…") : formatMoney(totalPrincipal)}
                    </div>
                    <div className="text-xs text-muted font-medium mt-1.5 flex items-center gap-1.5">
                        <span>{loans.length} {translate("Total Loans")}</span>
                    </div>
                </Card>

                {/* Outstanding Principal */}
                <Card className="p-4 bg-paper-2 border-rule shadow-sm min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-accent font-semibold mb-1">
                        <span className="truncate">{translate("Active Outstanding")}</span>
                    </div>
                    <div
                        className="text-lg xl:text-xl font-bold text-ink tabular-nums tracking-tight mt-1 truncate"
                        title={loansLoading ? translate("Loading") : formatMoney(totalOutstanding)}
                    >
                        {loansLoading ? translate("…") : formatMoney(totalOutstanding)}
                    </div>
                    <div className="text-xs text-muted font-medium mt-1.5">
                        <span>{translate("Recoverable Asset")}</span>
                    </div>
                </Card>

                {/* Principal Recovered */}
                <Card className="p-4 bg-paper-2 border-rule shadow-sm min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-teal-700 dark:text-teal-400 font-semibold mb-1">
                        <span className="truncate">{translate("Principal Repaid")}</span>
                    </div>
                    <div
                        className="text-lg xl:text-xl font-bold text-ink tabular-nums tracking-tight mt-1 truncate"
                        title={loansLoading ? translate("Loading") : formatMoney(totalRepaidPrincipal)}
                    >
                        {loansLoading ? translate("…") : formatMoney(totalRepaidPrincipal)}
                    </div>
                    <div className="text-xs text-muted font-medium mt-1.5 flex flex-wrap items-center justify-between gap-1">
                        <span>{translate("Principal Recovered")}</span>
                        <span className="text-[11px] bg-teal-500/10 text-teal-700 dark:text-teal-300 px-1.5 py-0.5 rounded font-semibold tabular-nums">
                            {translate("Total Cash:")}{' '}{formatMoney(totalRepaidPrincipal + totalInterestEarned)}
                        </span>
                    </div>
                </Card>

                {/* Interest Income Collected */}
                <Card className="p-4 bg-paper-2 border-rule shadow-sm min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-accent font-semibold mb-1">
                        <span className="truncate">{translate("Interest Income")}</span>
                    </div>
                    <div
                        className="text-lg xl:text-xl font-bold text-ink tabular-nums tracking-tight mt-1 truncate"
                        title={loansLoading ? translate("Loading") : formatMoney(totalInterestEarned)}
                    >
                        {loansLoading ? translate("…") : formatMoney(totalInterestEarned)}
                    </div>
                    <div className="text-xs text-muted font-medium mt-1.5 flex flex-wrap items-center justify-between gap-1">
                        <span>{translate("Earned Profit Revenue")}</span>
                        {totalAccruedInterestToday > 0 && (
                            <span
                                className="text-[11px] bg-blue-500/10 text-accent px-1.5 py-0.5 rounded font-semibold tabular-nums cursor-help"
                                title={translate("Unbilled linear interest accrued across the active loan portfolio up to today")}
                            >
                                +{formatMoney(totalAccruedInterestToday)} {translate("unbilled")}</span>
                        )}
                    </div>
                </Card>

                {/* Delinquency / DPD Alert */}
                <Card className="p-4 bg-paper-2 border-rule shadow-sm min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between text-xs text-error font-semibold mb-1">
                        <span className="truncate">{translate("At-Risk Delinquency")}</span>
                    </div>
                    <div className="text-lg xl:text-xl font-bold text-error tabular-nums tracking-tight mt-1">
                        {loansLoading ? translate("…") : delinquentLoans.length}
                    </div>
                    <div className="text-xs text-muted font-medium mt-1.5">
                        <span>{translate("Loans with DPD &gt; 0")}</span>
                    </div>
                </Card>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center justify-between border-b border-rule">
                <div className="flex gap-2 text-xs font-bold">
                    {canViewLoans && (
                        <button
                            onClick={() => setActiveTab("loans")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "loans"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("Loan Portfolio (")}{loans.length})</span>
                        </button>
                    )}

                    {canViewApps && (
                        <button
                            onClick={() => setActiveTab("applications")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "applications"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("Applications & Approvals (")}{activeApplications.length})</span>
                        </button>
                    )}

                    {canViewProducts && (
                        <button
                            onClick={() => setActiveTab("products")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "products"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("Credit Products Catalog (")}{products.length})</span>
                        </button>
                    )}

                    {canViewCollateral && (
                        <button
                            onClick={() => setActiveTab("collateral")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "collateral"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("Collateral Registry")}</span>
                        </button>
                    )}

                    {canViewCollateral && (
                        <button
                            onClick={() => setActiveTab("collateral-settings")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "collateral-settings"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("Collateral Settings & Preferences")}</span>
                        </button>
                    )}

                    {canViewIFRS9 && (
                        <button
                            onClick={() => setActiveTab("ifrs9")}
                            className={`pb-3 px-3.5 border-b-2 transition flex items-center gap-2 ${activeTab === "ifrs9"
                                ? "border-emerald-600 text-emerald-700 font-extrabold"
                                : "border-transparent text-muted hover:text-ink"
                                }`}
                        >
                            <span>{translate("IFRS 9 ECL & Impairment")}</span>
                        </button>
                    )}
                </div>

                {activeTab === "loans" && (
                    <div className="flex items-center gap-3 pb-2">
                        <Input
                            placeholder={translate("Search by loan # or client name...")}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-64 text-xs py-1.5"
                        />
                        <Select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="text-xs py-1.5"
                        >
                            <option value="ALL">{translate("All Statuses")}</option>
                            <option value="ACTIVE">{translate("ACTIVE")}</option>
                            <option value="PENDING">{translate("PENDING")}</option>
                            <option value="DELINQUENT">{translate("DELINQUENT")}</option>
                            <option value="CLOSED">{translate("CLOSED")}</option>
                        </Select>
                    </div>
                )}

                {activeTab === "applications" && (
                    <div className="flex items-center gap-3 pb-2">
                        <Input
                            placeholder={translate("Search applications or purpose...")}
                            value={appSearchTerm}
                            onChange={(e) => setAppSearchTerm(e.target.value)}
                            className="w-64 text-xs py-1.5"
                        />
                        <Select
                            value={appStatusFilter}
                            onChange={(e) => setAppStatusFilter(e.target.value)}
                            className="text-xs py-1.5 font-medium"
                        >
                            <option value="ACTIVE_PENDING">{translate("Pending Review (")}{activeApplications.length})</option>
                            <option value="APPROVED">{translate("Approved & Booked")}</option>
                            <option value="REJECTED">{translate("Rejected")}</option>
                            <option value="DISBURSED">{translate("Disbursed")}</option>
                            <option value="ALL">{translate("All Applications (")}{applications.length})</option>
                        </Select>
                    </div>
                )}
            </div>

            {/* TAB 1: LOANS PORTFOLIO TABLE */}
            {activeTab === "loans" && (
                <Card className="overflow-hidden border-rule">
                    {loansLoading ? (
                        <Spinner label={translate("Loading loan portfolio...")} />
                    ) : loansError ? (
                        <div className="p-12 text-center space-y-4">
                            <div className="text-4xl text-rose-500"></div>
                            <div>
                                <p className="text-sm font-semibold text-rose-700">{translate("Failed to load loan portfolio")}</p>
                                <p className="text-xs text-muted max-w-md mx-auto mt-1">
                                    {formatErrorMessage(loansError)}
                                </p>
                            </div>
                            <div className="flex items-center justify-center gap-3">
                                <Button
                                    onClick={() => refetchLoans()}
                                    className="bg-slate-800 hover:bg-slate-900 text-white text-xs py-1.5 px-4 font-semibold rounded-lg shadow-sm"
                                >{translate("Retry Loading")}</Button>
                            </div>
                        </div>
                    ) : filteredLoans.length === 0 ? (
                        <div className="p-12 text-center space-y-4">
                            <div className="text-4xl"></div>
                            <div>
                                <p className="text-sm font-semibold text-ink-2">{translate("No active loans found matching criteria.")}</p>
                                {canBookLoan && (
                                    <p className="text-xs text-muted max-w-sm mx-auto mt-1">
                                        {translate("Click")}{' '}<strong>{translate("\"Book New Loan\"")}</strong> {translate("to issue a loan or auto-seed standard loan products and active demo loans.")}</p>
                                )}
                            </div>
                            {(canCreateProduct || canBookLoan) && (
                                <div className="flex items-center justify-center gap-3">
                                    <Button
                                        onClick={() => seedLoansMutation.mutate()}
                                        disabled={seedLoansMutation.isPending}
                                        className="bg-chrome hover:from-emerald-700 hover:to-teal-700 text-white text-xs py-2 px-4 font-semibold shadow-md shadow-emerald-500/20 flex items-center gap-2"
                                    >
                                        <span>{seedLoansMutation.isPending ? translate("Provisioning...") : translate("Auto-Seed Standard Loan Portfolio")}</span>
                                    </Button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs text-ink-2">
                                <thead className="bg-paper-3 text-ink-2  font-semibold text-[10px]  border-b border-rule">
                                    <tr>
                                        <th className="p-3">{translate("Loan Number")}</th>
                                        <th className="p-3">{translate("Borrower / Client")}</th>
                                        <th className="p-3">{translate("Product")}</th>
                                        <th className="p-3 text-right">{translate("Principal")}</th>
                                        <th className="p-3 text-right">{translate("Rate / Term")}</th>
                                        <th className="p-3 text-right">{translate("Outstanding")}</th>
                                        <th className="p-3 text-right">{translate("Paid to Date")}</th>
                                        <th className="p-3 text-center">{translate("DPD")}</th>
                                        <th className="p-3">{translate("Status")}</th>
                                        <th className="p-3 text-center">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {filteredLoans.map((loan) => {
                                        const clientName = clientMap.get(loan.client_id) || "Client";
                                        const prod = productMap.get(loan.loan_product_id);
                                        const loanApplication = applications.find(
                                            (application) => application.id === loan.loan_application_id,
                                        );
                                        const disbursementInitiatorId = loanApplication
                                            ? loanApplication.loan_officer_id || loan.loan_officer_id || loanApplication.created_by
                                            : null;
                                        const approvedForDisbursement = !loan.loan_application_id
                                            || String(loanApplication?.status_code || "").toUpperCase() === "APPROVED";
                                        const isDisbursementInitiator = loanApplication
                                            ? disbursementInitiatorId === user?.id
                                            : loan.created_by === user?.id || loan.loan_officer_id === user?.id;
                                        return (
                                            <tr key={loan.id} className="hover:bg-paper-3/80 transition">
                                                <td className="p-3 font-bold text-ink font-mono">
                                                    {loan.loan_number}
                                                </td>
                                                <td className="p-3 font-semibold text-ink">
                                                    {clientName}
                                                </td>
                                                <td className="p-3 text-ink-2">
                                                    {prod?.name || "Loan Product"}
                                                </td>
                                                <td className="p-3 text-right font-bold text-ink">
                                                    {formatMoney(loan.principal_amount)} {loan.currency_code}
                                                </td>
                                                <td className="p-3 text-right text-ink-2">
                                                    <span className="font-semibold text-emerald-700">{formatRate(loan.interest_rate)}</span> / {loan.term_months}{translate("m")}</td>
                                                <td className="p-3 text-right">
                                                    <span className="font-extrabold text-blue-700 block">{formatMoney(loan.outstanding_principal)}</span>
                                                    {loan.disbursement_date && (loan.status_code === "ACTIVE" || loan.status_code === "DELINQUENT") && loan.accrual_summary && Number(loan.accrual_summary.accrued_interest_payable_today || 0) > 0 ? (
                                                        <span
                                                            className="text-[10px] text-accent font-semibold bg-indigo-50 hover:bg-indigo-100 px-1.5 py-0.5 rounded border border-indigo-200/80 cursor-help inline-flex items-center gap-1 mt-0.5"
                                                            title={`Active Cycle #${loan.accrual_summary.current_cycle_installment} (${loan.accrual_summary.cycle_start_date} → ${loan.accrual_summary.cycle_due_date}): ${loan.accrual_summary.days_elapsed}/${loan.accrual_summary.days_in_cycle} days elapsed. Accrued interest today: ${formatMoney(loan.accrual_summary.accrued_interest_payable_today)} (${formatMoney(loan.accrual_summary.daily_accrual_rate)}/day). Total payable today: ${formatMoney(loan.accrual_summary.total_payable_today)}.`}
                                                        >
                                                            <span>+{formatMoney(loan.accrual_summary.accrued_interest_payable_today)} ({loan.accrual_summary.days_elapsed}{translate("d)")}</span>
                                                        </span>
                                                    ) : Number(loan.outstanding_interest || 0) > 0 ? (
                                                        <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/80 block mt-0.5">
                                                            +{formatMoney(loan.outstanding_interest)} {translate("int")}</span>
                                                    ) : null}
                                                    {Number(loan.outstanding_fees || 0) > 0 ? (
                                                        <span className="text-[10px] text-amber-900 bg-amber-100/90 border border-amber-300 px-1.5 py-0.5 rounded font-bold block mt-0.5 shadow-xs" title={translate("Remaining loan fee to be collected or corrected")}>{translate("Fee Due:")}{' '}{formatMoney(loan.outstanding_fees)}
                                                        </span>
                                                    ) : (Number(loan.total_fees_paid || 0) > 0 || Number(loan.total_fees_due || 0) > 0) ? (
                                                        <span className="text-[9px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.2 rounded font-medium block mt-0.5">
                                                             {translate("Fee Cleared")}</span>
                                                    ) : null}
                                                </td>
                                                <td className="p-3 text-right text-ink-2">
                                                    <span className="font-bold text-ink block">{formatMoney(loan.total_principal_paid)}</span>
                                                    {Number(loan.total_interest_paid || 0) > 0 && (
                                                        <span className="text-[10px] text-teal-700 font-medium block">
                                                            {translate("Total:")}{' '}{formatMoney(Number(loan.total_principal_paid || 0) + Number(loan.total_interest_paid || 0))}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="p-3 text-center">
                                                    {!loan.disbursement_date || ["PENDING", "APPROVED", "DRAFT", "SUBMITTED"].includes(loan.status_code) ? (
                                                        <span className="text-muted text-xs italic" title={translate("Loan not yet disbursed; day counting inactive")}>-</span>
                                                    ) : loan.days_past_due > 0 ? (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                                            {loan.days_past_due}{translate("d")}</span>
                                                    ) : (
                                                        <span className="text-muted">{translate("0d")}</span>
                                                    )}
                                                </td>
                                                <td className="p-3">
                                                    <div className="space-y-0.5">
                                                        <Badge color={getStatusColor(loan.status_code)}>
                                                            {loan.status_code}
                                                        </Badge>
                                                        <p className="text-[10px] text-muted font-medium">
                                                            {loan.status_code === "PENDING"
                                                                ? translate("No Loan Acc Yet")
                                                                : loan.status_code === "ACTIVE"
                                                                    ? translate("Acc Created")
                                                                    : translate("")}
                                                        </p>
                                                    </div>
                                                </td>
                                                <td className="p-3">
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        {loan.status_code === "PENDING"
                                                            && approvedForDisbursement
                                                            && canExecuteDisbursement
                                                            && !isDisbursementInitiator && (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    setSelectedLoan(loan);
                                                                    setDisburseForm({
                                                                        amount: Number(loan.principal_amount),
                                                                        fee_amount: (() => {
                                                                            const application = applications.find(
                                                                                (item) => item.id === loan.loan_application_id,
                                                                            );
                                                                            if (["COLLECTED", "WAIVED"].includes(String(application?.fee_status || "").toUpperCase())) {
                                                                                return 0;
                                                                            }
                                                                            return Number(application?.net_fee_amount || 0);
                                                                        })(),
                                                                        fee_name: "Loan Processing & Origination Fee",
                                                                        deduct_fee_from_disbursement: true,
                                                                        disbursement_account_id: loan.disbursement_account_id || "",
                                                                        source_gl_account_id: "",
                                                                        notes: `Approved loan disbursement for ${loan.loan_number}`,
                                                                    });
                                                                    setShowDisburseModal(true);
                                                                }}
                                                                className="text-[11px] py-1 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                                                            >{translate("Execute Disbursement")}</Button>
                                                        )}

                                                        {isRepayableLoanStatus(loan.status_code) && canRepayLoan && (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    const borrowerAccounts = accountsList.filter((a) => {
                                                                        const isDisbAcc = loan.disbursement_account_id && a.id === loan.disbursement_account_id;
                                                                        const matchesHolder = a.holders?.some((h: any) => h.client_id === loan.client_id);
                                                                        const matchesProp = (a as any).client_id === loan.client_id || (a as any).primary_client_id === loan.client_id;
                                                                        const isCasa = ["CURRENT", "SAVINGS"].includes(String(a.account_type_code || "").toUpperCase());
                                                                        const isActive = ["ACTIVE", "0", "APPROVED"].includes(String(a.status_code || "").toUpperCase());
                                                                        const currencyMatches = String(a.currency_code || "").toUpperCase() === loan.currency_code.toUpperCase();
                                                                        return (isDisbAcc || matchesHolder || matchesProp) && isCasa && isActive && currencyMatches;
                                                                    });
                                                                    const defaultAcc =
                                                                        borrowerAccounts.find((account) => account.id === loan.disbursement_account_id)?.id ||
                                                                        borrowerAccounts[0]?.id ||
                                                                        "";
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
                                                                className="text-[11px] py-1 px-2.5 bg-accent hover:bg-accent-hover text-white font-semibold"
                                                            >
                                                                 {translate("Repay")}</Button>
                                                        )}

                                                        {(canRequestRepaymentCorrection || canApproveRepaymentCorrection) && (
                                                                 <Button
                                                                     size="sm"
                                                                     variant="secondary"
                                                                     onClick={() => {
                                                                         setSelectedLoan(loan);
                                                                         setShowRepaymentCorrectionsModal(true);
                                                                     }}
                                                                     className="text-[11px] py-1 px-2.5 whitespace-nowrap shrink-0"
                                                                 >
                                                                     {translate("Corrections")}
                                                                 </Button>
                                                        )}

                                                        {isRepayableLoanStatus(loan.status_code) && canRepayLoan && (
                                                            <Button
                                                                size="sm"
                                                                variant="secondary"
                                                                onClick={() => {
                                                                    const eligibleAccounts = accountsList.filter((account) => {
                                                                        const belongsToClient =
                                                                            account.client_id === loan.client_id ||
                                                                            account.holders?.some((holder: any) => holder.client_id === loan.client_id) ||
                                                                            account.id === loan.disbursement_account_id;
                                                                        const active = ["ACTIVE", "0", "APPROVED"].includes(
                                                                            String(account.status_code || "").toUpperCase()
                                                                        );
                                                                        return (
                                                                            belongsToClient &&
                                                                            account.account_type_code === "CURRENT" &&
                                                                            account.currency_code === loan.currency_code &&
                                                                            active
                                                                        );
                                                                    });
                                                                    setSelectedLoan(loan);
                                                                    setAutoRepaymentMandateForm({
                                                                        funding_account_id:
                                                                            eligibleAccounts.find((account) => account.id === loan.disbursement_account_id)?.id ||
                                                                            eligibleAccounts[0]?.id ||
                                                                            "",
                                                                        consent_reference: "",
                                                                    });
                                                                    setShowAutoRepaymentMandateModal(true);
                                                                }}
                                                                className="text-[11px] py-1 px-2.5 whitespace-nowrap shrink-0"
                                                            >
                                                                {translate("Auto-pay mandate")}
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
                                                                <span>{translate("Fee")}</span>
                                                                <span className="bg-amber-800/40 px-1 py-0.2 rounded text-[10px] font-mono">{formatMoney(loan.outstanding_fees)}</span>
                                                            </Button>
                                                        )}
                                                        {loan.status_code === "ACTIVE" && Number(loan.outstanding_fees || 0) <= 0 && (Number(loan.total_fees_paid || 0) > 0 || Number(loan.total_fees_due || 0) > 0) && (
                                                            <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200/80 px-2 py-1 rounded-md inline-flex items-center gap-1" title={translate("Loan fee has been corrected or paid in full")}>
                                                                <span>{translate("Fee Settled")}</span>
                                                            </span>
                                                        )}

                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => {
                                                                setSelectedLoan(loan);
                                                                setExpandedScheduleLineId(null);
                                                                setShowScheduleModal(true);
                                                            }}
                                                            className="text-[11px] py-1 px-2 border-rule hover:bg-paper-3"
                                                            title={translate("View Payment Schedule")}
                                                        >{translate("Schedule")}</Button>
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
                <Card className="overflow-hidden border-rule">
                    {appsLoading ? (
                        <Spinner label={translate("Loading loan applications...")} />
                    ) : filteredApplications.length === 0 ? (
                        <div className="p-12 text-center space-y-3">
                            <div className="text-4xl"></div>
                            <p className="text-sm font-semibold text-ink-2">{translate("No loan applications found matching criteria.")}</p>
                            <p className="text-xs text-muted max-w-sm mx-auto">
                                {translate("Disbursed loans are archived from this list. Click")}{' '}<strong>{translate("\"New Application\"")}</strong> {translate("to create a borrower loan request.")}</p>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs text-ink-2">
                                <thead className="bg-paper-3 text-ink-2  font-semibold text-[10px]  border-b border-rule">
                                    <tr>
                                        <th className="p-3">{translate("Application #")}</th>
                                        <th className="p-3">{translate("Client")}</th>
                                        <th className="p-3">{translate("Product")}</th>
                                        <th className="p-3 text-right">{translate("Requested Amount")}</th>
                                        <th className="p-3 text-right">{translate("Term")}</th>
                                        <th className="p-3">{translate("Purpose")}</th>
                                        <th className="p-3">{translate("Status")}</th>
                                        <th className="p-3 text-center">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {filteredApplications.map((app: LoanApplication) => {
                                        const clientName = clientMap.get(app.client_id) || "Client";
                                        const prod = productMap.get(app.loan_product_id);
                                        return (
                                            <tr key={app.id} className="hover:bg-paper-3/80 transition">
                                                <td className="p-3 font-bold text-ink font-mono">
                                                    {app.application_number}
                                                </td>
                                                <td className="p-3 font-semibold text-ink">{clientName}</td>
                                                <td className="p-3 text-ink-2">{prod?.name || "Product"}</td>
                                                <td className="p-3 text-right font-bold text-ink">
                                                    {formatMoney(app.requested_amount)}
                                                </td>
                                                <td className="p-3 text-right font-medium text-ink-2">
                                                    {app.requested_term_months} {translate("Months")}</td>
                                                <td className="p-3 text-muted truncate max-w-xs">{app.purpose || "N/A"}</td>
                                                <td className="p-3">
                                                    <Badge color={getStatusColor(app.status_code)}>
                                                        {app.status_code}
                                                    </Badge>
                                                </td>
                                                <td className="p-3 text-center">
                                                    {isPendingStatus(app.status_code) ? (
                                                        app.created_by && user?.id && app.created_by === user.id ? (
                                                            <span
                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted rounded font-semibold border border-rule cursor-not-allowed inline-flex items-center gap-1"
                                                                title={translate("Dual-Control: You originated this loan application. An independent credit officer or committee must review and decide.")}
                                                            >{translate("Originator cannot approve")}</span>
                                                        ) : canApproveApp ? (
                                                            <Button
                                                                size="sm"
                                                                onClick={() => {
                                                                    setSelectedApp(app);
                                                                    setApprovalDecision("APPROVED");
                                                                    setApprovalComments("Credit terms and collateral verified.");
                                                                    setShowApproveModal(true);
                                                                }}
                                                                className="text-xs py-1 px-2.5 bg-accent text-white font-medium hover:bg-accent-hover"
                                                            >
                                                                 {translate("Review & Decide")}</Button>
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
                                                             {translate("Book as Loan")}</Button>
                                                    ) : (
                                                        <span className="text-muted text-xs italic">{app.status_code === "APPROVED" ? translate("Approved") : translate("Pending Review")}</span>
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
                            <Spinner label={translate("Loading loan products...")} />
                        </div>
                    ) : products.length === 0 ? (
                        <div className="col-span-full p-12 text-center bg-paper-2 rounded-2xl border border-rule">
                            <div className="text-4xl"></div>
                            <p className="text-sm font-semibold text-ink-2 mt-2">{translate("No loan products configured.")}</p>
                            <p className="text-xs text-muted max-w-sm mx-auto mt-1">
                                {translate("Click")}{' '}<strong>{translate("\"New Product\"")}</strong> {translate("to set up loan types and interest formulas.")}</p>
                        </div>
                    ) : (
                        products.map((p) => (
                            <Card key={p.id} className="p-5 border-rule/90 shadow-sm space-y-4 relative overflow-hidden">
                                <div className="flex items-start justify-between">
                                    <div>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-paper-3 text-ink-2  font-mono">
                                            {p.code}
                                        </span>
                                        <h3 className="text-base font-bold text-ink mt-1">{p.name}</h3>
                                        <p className="text-xs text-muted line-clamp-2">{p.description || "General purpose credit facility"}</p>
                                    </div>
                                    <Badge color={p.is_active ? "green" : "gray"}>
                                        {p.is_active ? translate("ACTIVE") : translate("INACTIVE")}
                                    </Badge>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs bg-paper-3 p-3 rounded-xl border border-rule">
                                    <div>
                                        <span className="text-[10px] text-muted block  font-medium">{translate("Interest Rate")}</span>
                                        <span className="font-extrabold text-emerald-700 text-sm">{p.interest_rate}{translate("% p.a.")}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] text-muted block  font-medium">{translate("Penalty Rate")}</span>
                                        <span className="font-semibold text-rose-700 text-sm">{p.penalty_rate || 0}%</span>
                                    </div>
                                </div>

                                {/* Calculation Method & Payment Method Badges */}
                                <div className="p-3 bg-chrome rounded-xl border border-indigo-100 space-y-2 text-xs">
                                    <div>
                                        <span className="text-[10px] text-accent font-bold  tracking-wide flex items-center gap-1">
 {translate("Calculation Method")}</span>
                                        <span className="font-bold text-ink text-xs block mt-0.5">
                                            {translate(getInterestMethodLabel(p.interest_method_code))}
                                        </span>
                                    </div>
                                    <div className="pt-1.5 border-t border-indigo-100/80">
                                        <span className="text-[10px] text-accent font-bold  tracking-wide flex items-center gap-1">
 {translate("Payment Method / Frequency")}</span>
                                        <span className="font-bold text-ink text-xs block mt-0.5">
                                            {translate(getRepaymentFrequencyLabel(p.repayment_frequency_code))}
                                        </span>
                                    </div>
                                    <div className="pt-1.5 border-t border-indigo-100/80">
                                        <span className="text-[10px] text-amber-700 font-bold  tracking-wide flex items-center gap-1">
 {translate("Payment Flow (Waterfall)")}</span>
                                        <span className="font-bold text-ink text-xs block mt-0.5">
                                            {translate(getPaymentFlowLabel(p.payment_flow))}
                                        </span>
                                    </div>
                                </div>

                                <div className="space-y-1 text-xs text-ink-2">
                                    <div className="flex justify-between">
                                        <span>{translate("Principal Range:")}</span>
                                        <span className="font-bold text-ink">
                                            {formatMoney(p.min_amount)}, {formatMoney(p.max_amount)} {p.currency_code}
                                        </span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span>{translate("Term Duration:")}</span>
                                        <span className="font-bold text-ink">
                                            {p.min_term_months}, {p.max_term_months} {translate("Months")}</span>
                                    </div>
                                    <div className="flex justify-between text-[11px] text-muted">
                                        <span>{translate("Grace Period:")}</span>
                                        <span>{p.grace_period_months} {translate("Months")}</span>
                                    </div>
                                    <div className="pt-2 border-t border-rule flex flex-wrap items-center gap-1.5">
                                        {p.requires_collateral ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                <span>{translate("Collateral Required (Secured)")}</span>
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-paper-3 text-ink-2 border border-rule">
                                                <span>{translate("No Collateral Required (Unsecured)")}</span>
                                            </span>
                                        )}
                                        {p.requires_guarantor && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                <span>{translate("Guarantor Required")}</span>
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="pt-2 border-t border-rule flex justify-end">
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
                                        className="text-xs py-1 px-2.5 text-accent hover:text-indigo-900 hover:bg-indigo-50 border-indigo-200 flex items-center gap-1.5 font-medium"
                                    >
                                        <span>{translate("Edit Product")}</span>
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
                title={`Edit Credit Product, ${editingProduct?.code || ""}`}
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
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Product Code")}>
                            <Input disabled value={editingProduct?.code || ""} />
                        </Field>
                        <Field label={translate("Product Name")}>
                            <Input
                                required
                                value={editProductForm.name || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label={translate("Description")}>
                        <Input
                            value={editProductForm.description || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                        />
                    </Field>

                    {/* Calculation Method, Payment Method & Payment Flow Selection */}
                    <div className="p-3.5 bg-chrome rounded-xl border border-indigo-100 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={translate("Calculation Method (Amortization Formula)")}>
                                <Select
                                    value={editProductForm.interest_method_code || "DECLINING_BALANCE"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, interest_method_code: e.target.value })}
                                >
                                    {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                        <option key={m.code} value={m.code}>{translate(m.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label={translate("Payment Method (Frequency)")}>
                                <Select
                                    value={editProductForm.repayment_frequency_code || "MTH"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, repayment_frequency_code: e.target.value })}
                                >
                                    {REPAYMENT_FREQUENCY_OPTIONS.map((r) => (
                                        <option key={r.code} value={r.code}>{translate(r.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                        <div>
                            <Field label={translate("Payment Flow (Repayment Waterfall Order)")}>
                                <Select
                                    value={editProductForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, payment_flow: e.target.value })}
                                >
                                    {LOAN_PAYMENT_FLOW_OPTIONS.map((f) => (
                                        <option key={f.code} value={f.code}>{translate(f.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                            <span className="text-[11px] text-muted mt-1 block">
                                {LOAN_PAYMENT_FLOW_OPTIONS.find(f => f.code === (editProductForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"))?.description}
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Annual Interest Rate (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                required
                                value={editProductForm.interest_rate ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_rate: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Late Penalty Rate (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                value={editProductForm.penalty_rate ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, penalty_rate: e.target.value ? Number(e.target.value) : null })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Min Principal Amount")}>
                            <Input
                                type="number"
                                required
                                value={editProductForm.min_amount ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, min_amount: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Max Principal Amount")}>
                            <Input
                                type="number"
                                required
                                value={editProductForm.max_amount ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, max_amount: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Min Term (Months)")}>
                            <Input
                                type="number"
                                required
                                value={editProductForm.min_term_months ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, min_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Max Term (Months)")}>
                            <Input
                                type="number"
                                required
                                value={editProductForm.max_term_months ?? ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, max_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Grace Period (Months)")}>
                            <Input
                                type="number"
                                value={editProductForm.grace_period_months ?? 0}
                                onChange={(e) => setEditProductForm({ ...editProductForm, grace_period_months: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3 pt-2">
                        <Field label={translate("Portfolio Asset GL Account")}>
                            <Select
                                value={editProductForm.portfolio_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, portfolio_gl_account_id: e.target.value || null })}
                            >
                                <option value="">{translate("Select Asset GL...")}</option>
                                {glAccounts
                                    .filter(a => a.account_category_code === "ASSET" || a.usage_type === "LOAN_PRODUCT")
                                    .map(a => (
                                        <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                    ))}
                            </Select>
                        </Field>

                        <Field label={translate("Required Funding Source GL")}>
                            <Select
                                required
                                value={editProductForm.funding_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, funding_gl_account_id: e.target.value || null })}
                            >
                                <option value="">{translate("Select Funding GL (required for disbursement)...")}</option>
                                {glAccounts
                                    .filter(a => a.institution_id === selectedInstId
                                        && a.account_category_code === "ASSET"
                                        && a.is_active
                                        && a.is_postable
                                        && (!a.currency_code || a.currency_code.toUpperCase() === String(editProductForm.currency_code || "").toUpperCase()))
                                    .map(a => (
                                        <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                    ))}
                            </Select>
                        </Field>

                        <Field label={translate("Interest Income GL Account")}>
                            <Select
                                value={editProductForm.interest_income_gl_account_id || ""}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_income_gl_account_id: e.target.value || null })}
                            >
                                <option value="">{translate("Select Income GL...")}</option>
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
                        <span className="text-[11px] font-bold  text-amber-900 flex items-center gap-1.5">
                            <span>{translate("Collateral & Security Requirements")}</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Field label={translate("Collateral Security Requirement")}>
                                <Select
                                    value={editProductForm.requires_collateral ? "YES" : "NO"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, requires_collateral: e.target.value === "YES" })}
                                >
                                    <option value="NO">{translate("No Collateral Required (Unsecured Facility)")}</option>
                                    <option value="YES">{translate("Requires Collateral Security (Secured Facility)")}</option>
                                </Select>
                            </Field>
                            <Field label={translate("Guarantor Requirement")}>
                                <Select
                                    value={editProductForm.requires_guarantor ? "YES" : "NO"}
                                    onChange={(e) => setEditProductForm({ ...editProductForm, requires_guarantor: e.target.value === "YES" })}
                                >
                                    <option value="NO">{translate("No Guarantor Required (Optional)")}</option>
                                    <option value="YES">{translate("Requires Co-Signer / Guarantor")}</option>
                                </Select>
                            </Field>
                        </div>
                        <p className="text-[11px] text-amber-800">
                            {editProductForm.requires_collateral
                                ? translate("Borrowers applying for this product must pledge at least one appraised collateral asset (mitigates LGD under IFRS 9 ECL).")
                                : translate("This credit product can be originated without mandatory collateral security.")}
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
                            <span className="font-semibold text-xs text-ink-2">{translate("Active (Available for new loan applications)")}</span>
                        </label>
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button type="button" variant="ghost" onClick={() => setShowEditProductModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            disabled={updateProductMutation.isPending}
                            className="bg-accent text-white"
                        >
                            {updateProductMutation.isPending ? translate("Updating...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: CREATE LOAN PRODUCT                                   */}
            {/* ============================================================ */}
            <Modal
                open={showCreateProductModal}
                title={translate("Create New Credit / Loan Product")}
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
                            funding_gl_account_id: productForm.funding_gl_account_id || null,
                            interest_income_gl_account_id: productForm.interest_income_gl_account_id || null,
                            is_active: productForm.is_active ?? true,
                        });
                    }}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Product Code (e.g. MSME-01)")}>
                            <Input
                                required
                                placeholder={translate("e.g. SME-LOAN")}
                                value={productForm.code}
                                onChange={(e) => setProductForm({ ...productForm, code: e.target.value })}
                            />
                        </Field>
                        <Field label={translate("Product Name")}>
                            <Input
                                required
                                placeholder={translate("e.g. Small Business Growth Loan")}
                                value={productForm.name}
                                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Currency")}>
                            <Select
                                value={productForm.currency_code}
                                onChange={(e) => setProductForm({ ...productForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>{c.code} - {c.name}</option>
                                ))}
                            </Select>
                        </Field>
                        <Field label={translate("Annual Interest Rate (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                required
                                value={productForm.interest_rate}
                                onChange={(e) => setProductForm({ ...productForm, interest_rate: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Late Penalty Rate (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                value={productForm.penalty_rate || ""}
                                onChange={(e) => setProductForm({ ...productForm, penalty_rate: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Min Principal Amount")}>
                            <Input
                                type="number"
                                required
                                value={productForm.min_amount}
                                onChange={(e) => setProductForm({ ...productForm, min_amount: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Max Principal Amount")}>
                            <Input
                                type="number"
                                required
                                value={productForm.max_amount}
                                onChange={(e) => setProductForm({ ...productForm, max_amount: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Min Term (Months)")}>
                            <Input
                                type="number"
                                required
                                value={productForm.min_term_months}
                                onChange={(e) => setProductForm({ ...productForm, min_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Max Term (Months)")}>
                            <Input
                                type="number"
                                required
                                value={productForm.max_term_months}
                                onChange={(e) => setProductForm({ ...productForm, max_term_months: Number(e.target.value) })}
                            />
                        </Field>
                        <Field label={translate("Grace Period (Months)")}>
                            <Input
                                type="number"
                                value={productForm.grace_period_months}
                                onChange={(e) => setProductForm({ ...productForm, grace_period_months: Number(e.target.value) })}
                            />
                        </Field>
                    </div>

                    {/* Calculation Method, Payment Method & Payment Flow Selection */}
                    <div className="p-3.5 bg-chrome rounded-xl border border-indigo-100 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={translate("Calculation Method (Amortization Formula)")}>
                                <Select
                                    value={productForm.interest_method_code}
                                    onChange={(e) => setProductForm({ ...productForm, interest_method_code: e.target.value })}
                                >
                                    {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                        <option key={m.code} value={m.code}>{translate(m.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label={translate("Payment Method (Frequency)")}>
                                <Select
                                    value={productForm.repayment_frequency_code}
                                    onChange={(e) => setProductForm({ ...productForm, repayment_frequency_code: e.target.value })}
                                >
                                    {REPAYMENT_FREQUENCY_OPTIONS.map((r) => (
                                        <option key={r.code} value={r.code}>{translate(r.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                        <div>
                            <Field label={translate("Payment Flow (Repayment Waterfall Order)")}>
                                <Select
                                    value={productForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"}
                                    onChange={(e) => setProductForm({ ...productForm, payment_flow: e.target.value })}
                                >
                                    {LOAN_PAYMENT_FLOW_OPTIONS.map((f) => (
                                        <option key={f.code} value={f.code}>{translate(f.label)}</option>
                                    ))}
                                </Select>
                            </Field>
                            <span className="text-[11px] text-muted mt-1 block">
                                {LOAN_PAYMENT_FLOW_OPTIONS.find(f => f.code === (productForm.payment_flow || "PENALTIES_INTEREST_PRINCIPAL"))?.description}
                            </span>
                        </div>
                    </div>

                    {/* Collateral & Security Requirements (Create Product) */}
                    <div className="p-3.5 bg-amber-50/50 border border-amber-200/80 rounded-xl space-y-2.5">
                        <span className="text-[11px] font-bold  text-amber-900 flex items-center gap-1.5">
                            <span>{translate("Collateral & Security Requirements")}</span>
                        </span>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Field label={translate("Does this Loan Product Require Collateral?")}>
                                <Select
                                    value={productForm.requires_collateral ? "YES" : "NO"}
                                    onChange={(e) => setProductForm({ ...productForm, requires_collateral: e.target.value === "YES" })}
                                >
                                    <option value="NO">{translate("No, Collateral Not Required (Unsecured Facility)")}</option>
                                    <option value="YES">{translate("Yes, Collateral Required (Secured Facility)")}</option>
                                </Select>
                            </Field>
                            <Field label={translate("Does this Loan Product Require a Guarantor?")}>
                                <Select
                                    value={productForm.requires_guarantor ? "YES" : "NO"}
                                    onChange={(e) => setProductForm({ ...productForm, requires_guarantor: e.target.value === "YES" })}
                                >
                                    <option value="NO">{translate("No, Guarantor Optional")}</option>
                                    <option value="YES">{translate("Yes, Requires Co-Signer / Guarantor")}</option>
                                </Select>
                            </Field>
                        </div>
                        <p className="text-[11px] text-amber-800">
                            {productForm.requires_collateral
                                ? translate("Secured Product: Borrowers must pledge at least one appraised collateral asset when applying for this loan product.")
                                : translate("Unsecured Product: Applications can be submitted without mandatory collateral security.")}
                        </p>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-rule">
                        <div className="grid grid-cols-3 gap-3">
                            <Field label={translate("Portfolio Asset GL (Optional)")}>
                                <Select
                                    value={productForm.portfolio_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, portfolio_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">{translate("Select Asset GL...")}</option>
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

                            <Field label={translate("Required Funding Source GL")}>
                                <Select
                                    required
                                    value={productForm.funding_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, funding_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">{translate("Select Funding GL (required for disbursement)...")}</option>
                                    {glAccounts
                                        .filter(a => a.institution_id === selectedInstId
                                            && a.account_category_code === "ASSET"
                                            && a.is_active
                                            && a.is_postable
                                            && (!a.currency_code || a.currency_code.toUpperCase() === String(productForm.currency_code || "").toUpperCase()))
                                        .map(a => (
                                            <option key={a.id} value={a.id}>{a.code} - {a.name} ({formatMoney(a.balance)})</option>
                                        ))}
                                </Select>
                            </Field>

                            <Field label={translate("Interest Income GL Account (Optional)")}>
                                <Select
                                    value={productForm.interest_income_gl_account_id || ""}
                                    onChange={(e) => setProductForm({ ...productForm, interest_income_gl_account_id: e.target.value || null })}
                                >
                                    <option value="">{translate("Select Income GL...")}</option>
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
                                    <p className="font-bold">{translate("No Chart of Accounts Found")}</p>
                                    <p className="text-[11px] text-amber-700">{translate("This institution does not have GL accounts setup yet.")}</p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={seedCoaMutation.isPending}
                                    onClick={() => seedCoaMutation.mutate()}
                                    className="bg-amber-600 hover:bg-amber-700 text-white text-[11px] py-1 px-2.5 font-semibold"
                                >
                                    {seedCoaMutation.isPending ? translate("Seeding...") : translate(" Seed Standard COA")}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowCreateProductModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            disabled={createProductMutation.isPending}
                            className="bg-emerald-600 text-white"
                        >
                            {createProductMutation.isPending ? translate("Saving...") : translate("Create Product")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: SUBMIT ENRICHED LOAN APPLICATION                      */}
            {/* ============================================================ */}
            <Modal
                open={showCreateAppModal}
                title={translate("Submit New Loan Application")}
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
                        if (collateralsList.length > 0 && collateralSettingsLoading) {
                            alert("Collateral policy settings are still loading. Please wait and try again.");
                            setAppSectionTab("collateral");
                            return;
                        }
                        if (collateralsList.length > 0 && collateralSettingsError) {
                            const errorMessage = collateralSettingsError instanceof Error
                                ? collateralSettingsError.message
                                : String(collateralSettingsError);
                            alert(`Could not load collateral policy settings: ${errorMessage}`);
                            setAppSectionTab("collateral");
                            return;
                        }
                        if (collateralsList.length > 0 && invalidCollateralValue) {
                            alert("Collateral market values must be valid non-negative numbers.");
                            setAppSectionTab("collateral");
                            return;
                        }
                        if (collateralsList.length > 0 && missingCollateralPolicy) {
                            alert("An active BNR maximum LTV policy is missing for one or more collateral types. Configure the collateral settings before submitting.");
                            setAppSectionTab("collateral");
                            return;
                        }
                        if (collateralsList.length > 0 && !collateralCoverageMeetsRequest) {
                            alert(
                                `Pledged collateral supports ${formatMoney(collateralLoanSupport)} of the requested ${formatMoney(Number(appForm.requested_amount || 0))} at the configured BNR maximum LTVs.`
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
                    className="space-y-4"
                >
                    {/* Sub-Tabs for Application Setup */}
                    {(() => {
                        const selectedProd = products.find((p) => p.id === appForm.loan_product_id);
                        return (
                            <div className="flex border-b border-rule gap-2 text-xs font-bold">
                                {[
                                    { id: "terms", label: "1. Terms & Borrower", icon: "", req: false },
                                    { id: "collateral", label: `2. Collateral (${collateralsList.length})`, icon: "", req: Boolean(selectedProd?.requires_collateral) },
                                    { id: "guarantors", label: `3. Guarantors (${guarantorsList.length})`, icon: "", req: Boolean(selectedProd?.requires_guarantor) },
                                    { id: "docs", label: `4. Letter & Files (${uploadedFiles.length})`, icon: "", req: false },
                                ].map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setAppSectionTab(tab.id as any)}
                                        className={`pb-2 px-2 border-b-2 transition flex items-center gap-1.5 ${appSectionTab === tab.id
                                            ? "border-emerald-600 text-emerald-700 font-extrabold"
                                            : "border-transparent text-muted hover:text-ink"
                                            }`}
                                    >
                                        <span>{tab.icon}</span>
                                        <span>{tab.label}</span>
                                        {tab.req && (
                                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-extrabold ">
                                                {translate("Required")}</span>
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
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">{translate("No loan products available. You must configure at least one loan product before submitting an application.")}</div>
                            )}
                            <Field label={translate("Borrower / Client")}>
                                <Select
                                    required
                                    value={appForm.client_id}
                                    onChange={(e) => setAppForm({ ...appForm, client_id: e.target.value })}
                                >
                                    <option value="">{translate("Select Borrower Client...")}</option>
                                    {clients.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {getClientDisplayName(c)}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label={translate("Loan Product")}>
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
                                    <option value="">{translate("Select Credit Product...")}</option>
                                    {products.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} ({p.code}), {p.interest_rate}{translate("% p.a.")}{' '}{p.requires_collateral ? translate("•  Collateral Required") : translate("•  Unsecured")}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            {appForm.loan_product_id && (() => {
                                const prod = products.find(p => p.id === appForm.loan_product_id);
                                if (!prod) return null;
                                return (
                                    <div className="p-3 bg-chrome border border-indigo-100 rounded-xl text-xs space-y-2 text-ink-2">
                                        <div className="flex justify-between items-center">
                                            <div>
                                                <span className="text-[10px]  font-bold text-accent block"> {translate("Calculation Method")}</span>
                                                <span className="font-bold text-ink text-xs">{translate(getInterestMethodLabel(prod.interest_method_code))}</span>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px]  font-bold text-accent block"> {translate("Payment Method")}</span>
                                                <span className="font-bold text-ink text-xs">{translate(getRepaymentFrequencyLabel(prod.repayment_frequency_code))}</span>
                                            </div>
                                        </div>
                                        <div className="pt-2 border-t border-indigo-100/80 flex items-center justify-between">
                                            <div className="flex items-center gap-1.5">
                                                {prod.requires_collateral ? (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">{translate("Collateral Required (Pledged Security Mandatory)")}</span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-paper-3 text-ink-2 border border-rule">{translate("No Collateral Required (Unsecured Facility)")}</span>
                                                )}
                                                {prod.requires_guarantor && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">{translate("Guarantor Required")}</span>
                                                )}
                                            </div>
                                            {prod.requires_collateral && collateralsList.length === 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setAppSectionTab("collateral")}
                                                    className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950"
                                                >
                                                    {translate("+ Pledge Collateral")}</button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="grid grid-cols-2 gap-3">
                                <Field label={translate("Requested Principal Amount")}>
                                    <Input
                                        type="number"
                                        required
                                        value={appForm.requested_amount}
                                        onChange={(e) => setAppForm({ ...appForm, requested_amount: Number(e.target.value) })}
                                    />
                                </Field>

                                <Field label={translate("Term (Months)")}>
                                    <Input
                                        type="number"
                                        required
                                        value={appForm.requested_term_months}
                                        onChange={(e) => setAppForm({ ...appForm, requested_term_months: Number(e.target.value) })}
                                    />
                                </Field>
                            </div>

                            <Field label={translate("Requested Interest Rate (%)")}>
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={appForm.requested_rate || ""}
                                    onChange={(e) => setAppForm({ ...appForm, requested_rate: Number(e.target.value) })}
                                />
                            </Field>

                            <Field label={translate("Loan Purpose & Business Rationale")}>
                                <Input
                                    placeholder={translate("e.g. Asset purchase, Working capital expansion, Project finance")}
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
                                <span className="text-xs text-muted">{translate("Pledge assets, real estate, vehicles, or cash liens:")}</span>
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
                                >{translate("Add Collateral Asset")}</Button>
                            </div>

                            {collateralsList.length === 0 ? (
                                <div className="p-6 text-center border-2 border-dashed border-rule rounded-xl space-y-1">
                                    <p className="text-xs font-semibold text-ink-2">{translate("No collateral items pledged yet.")}</p>
                                    <p className="text-[11px] text-muted">{translate("Click")}{' '}<strong>{translate("\"+ Add Collateral Asset\"")}</strong> {translate("above if security is required for this loan.")}</p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {collateralsList.map((col, idx) => {
                                        const policy = collateralSettingsByType.get(col.type.toUpperCase());
                                        const maxLtv = Number(policy?.max_ltv_percentage);
                                        const hasActivePolicy = Boolean(policy?.is_active) && Number.isFinite(maxLtv) && maxLtv > 0;
                                        const marketValue = Number(col.value);
                                        const supportedAmount = hasActivePolicy && Number.isFinite(marketValue) && marketValue >= 0
                                            ? marketValue * maxLtv / 100
                                            : 0;
                                        return (
                                        <div key={idx} className="p-3 bg-paper-3 border border-rule rounded-xl space-y-2 relative">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-ink">{translate("Collateral #")}{idx + 1}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setCollateralsList(collateralsList.filter((_, i) => i !== idx))}
                                                    className="text-rose-600 hover:text-rose-800 text-xs font-bold"
                                                >
                                                     {translate("Remove")}</button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Collateral Type")}</label>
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
                                                            <option key={c.code} value={c.code}>{translate(c.label)}</option>
                                                        ))}
                                                    </Select>
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Estimated Market Value")}</label>
                                                    <Input
                                                        type="number"
                                                        min={0}
                                                        step="0.01"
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
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Asset Description / Title Deed #")}</label>
                                                    <Input
                                                        placeholder={translate("e.g. Title Deed UPI 1/02/03/456 or Plate # RAD 123A")}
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
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Valuation Date")}</label>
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
                                            <p className="text-[11px] text-muted">
                                                {hasActivePolicy ? (
                                                    <>
                                                        {translate("Maximum LTV:")}{" "}
                                                        <strong>{maxLtv}%</strong>
                                                        {" · "}{translate("Supported loan amount:")}{" "}
                                                        <strong>{formatMoney(supportedAmount)}</strong>
                                                    </>
                                                ) : (
                                                    <span className="text-rose-700 font-semibold">
                                                        {translate("No active maximum LTV policy is configured for this type.")}
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                    )})}
                                </div>
                            )}
                            {collateralValidationRequired && (
                                <div className={`p-3 rounded-xl border text-xs space-y-1 ${
                                    collateralCoverageMeetsRequest
                                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                                        : "bg-amber-50 border-amber-200 text-amber-900"
                                }`}>
                                    <p className="font-bold">{translate("BNR Maximum LTV Coverage Check")}</p>
                                    {collateralSettingsLoading && collateralsList.length > 0 ? (
                                        <p>{translate("Loading configured collateral LTV policies...")}</p>
                                    ) : collateralSettingsError ? (
                                        <p>
                                            {translate("Could not load collateral policy settings:")}{" "}
                                            {collateralSettingsError instanceof Error
                                                ? collateralSettingsError.message
                                                : String(collateralSettingsError)}
                                        </p>
                                    ) : invalidCollateralValue ? (
                                        <p>{translate("Collateral market values must be valid non-negative numbers.")}</p>
                                    ) : missingCollateralPolicy ? (
                                        <p>{translate("An active maximum LTV policy is missing for at least one collateral type.")}</p>
                                    ) : (
                                        <>
                                            <p>
                                                {translate("Collateral supports")}{" "}
                                                <strong>{formatMoney(collateralLoanSupport)}</strong>
                                                {" "}{translate("of")}{" "}
                                                <strong>{formatMoney(Number(appForm.requested_amount || 0))}</strong>
                                                {" "}{translate("requested, using each type's configured maximum LTV.")}
                                            </p>
                                            {collateralCoverageMeetsRequest ? (
                                                <p className="font-semibold">{translate("Collateral coverage meets the requested amount.")}</p>
                                            ) : (
                                                <p className="font-semibold">
                                                    {translate("Additional eligible loan support required:")}{" "}
                                                    {formatMoney(Math.max(0, Number(appForm.requested_amount || 0) - collateralLoanSupport))}
                                                </p>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {/* SECTION 3: GUARANTORS */}
                    {appSectionTab === "guarantors" && (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs text-muted">{translate("Add co-signers and individual/corporate guarantors:")}</span>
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
                                    className="text-xs py-1 px-2.5 bg-indigo-50 text-accent border-indigo-200"
                                >{translate("Add Guarantor")}</Button>
                            </div>

                            {guarantorsList.length === 0 ? (
                                <div className="p-6 text-center border-2 border-dashed border-rule rounded-xl space-y-1">
                                    <p className="text-xs font-semibold text-ink-2">{translate("No guarantors added yet.")}</p>
                                    <p className="text-[11px] text-muted">{translate("Click")}{' '}<strong>{translate("\"+ Add Guarantor\"")}</strong> {translate("above to link personal or corporate guarantors.")}</p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {guarantorsList.map((g, idx) => (
                                        <div key={idx} className="p-3 bg-paper-3 border border-rule rounded-xl space-y-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-ink">{translate("Guarantor #")}{idx + 1}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setGuarantorsList(guarantorsList.filter((_, i) => i !== idx))}
                                                    className="text-rose-600 hover:text-rose-800 text-xs font-bold"
                                                >
                                                     {translate("Remove")}</button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Guarantor Client")}</label>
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
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Guaranteed Amount")}</label>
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
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Relationship to Borrower")}</label>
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
                                                                {translate(r.label)}
                                                            </option>
                                                        ))}
                                                    </Select>
                                                </div>

                                                <div>
                                                    <label className="text-[10px] text-muted block  font-semibold">{translate("Notes / Covenants")}</label>
                                                    <Input
                                                        placeholder={translate("e.g. Joint and several liability guarantee")}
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
                                <div className="text-3xl"></div>
                                <div>
                                    <p className="text-xs font-bold text-ink">{translate("Upload Application Letter & Supporting Documents")}</p>
                                    <p className="text-[11px] text-muted">{translate("PDF, Word, or Scanned Images (Max 10MB per file)")}</p>
                                </div>

                                <label className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium cursor-pointer shadow-sm">
                                    <span> {translate("Browse Files")}</span>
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
                                    <span className="text-[11px] font-bold  text-muted block">{translate("Attached Documents (")}{uploadedFiles.length})</span>
                                    {uploadedFiles.map((doc, idx) => (
                                        <div
                                            key={idx}
                                            className="p-2.5 bg-paper-2 border border-rule rounded-xl flex items-center justify-between text-xs shadow-xs"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <div>
                                                    <p className="font-bold text-ink">{doc.name}</p>
                                                    <p className="text-[10px] text-muted">{translate("Type:")}{' '}<strong>{doc.type}</strong> {translate("| Size:")}{' '}{doc.size}</p>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => setUploadedFiles(uploadedFiles.filter((_, i) => i !== idx))}
                                                className="text-rose-600 hover:text-rose-800 text-xs font-bold px-2 py-1"
                                            >
                                                 {translate("Remove")}</button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        {collateralFormBlocked && (
                            <p className="mr-auto self-center text-[11px] text-amber-800">
                                {translate("Collateral coverage must meet the requested amount before submission.")}
                                {" "}
                                <button
                                    type="button"
                                    onClick={() => setAppSectionTab("collateral")}
                                    className="font-bold underline"
                                >
                                    {translate("Review collateral")}
                                </button>
                            </p>
                        )}
                        <Button variant="ghost" onClick={() => setShowCreateAppModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            disabled={createAppMutation.isPending || products.length === 0 || collateralFormBlocked}
                            className="bg-emerald-600 text-white"
                        >
                            {createAppMutation.isPending ? translate("Submitting Application...") : translate("Submit Loan Application")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: APPROVE / REJECT APPLICATION                         */}
            {/* ============================================================ */}
            <Modal
                open={showApproveModal}
                title={`Application Decision, ${selectedApp?.application_number || ""}`}
                onClose={() => setShowApproveModal(false)}
            >
                <div className="space-y-4">
                    <Field label={translate("Approval Decision")}>
                        <Select
                            value={approvalDecision}
                            onChange={(e) => setApprovalDecision(e.target.value as any)}
                            className="font-bold text-ink"
                        >
                            <option value="APPROVED">{translate("APPROVE Application")}</option>
                            <option value="REJECTED">{translate("REJECT Application")}</option>
                        </Select>
                    </Field>

                    <Field label={translate("Credit Committee Comments & Terms")}>
                        <Input
                            value={approvalComments}
                            onChange={(e) => setApprovalComments(e.target.value)}
                            placeholder={translate("Add approval covenants or rationale...")}
                        />
                    </Field>

                    {selectedApp?.created_by === user?.id && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-1">
                            <p className="font-bold flex items-center gap-1.5 text-rose-900">
                                <span>{translate("Dual-Control Violation (Maker-Checker)")}</span>
                            </p>
                            <p className="text-[11px] text-rose-700">
                                {translate("You submitted this loan application and cannot approve or decide it. Another authorized credit officer or supervisor must perform the underwriting review.")}</p>
                        </div>
                    )}

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowApproveModal(false)}>
                            {translate("Cancel")}</Button>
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
                                    ? "bg-slate-300 text-muted cursor-not-allowed"
                                    : approvalDecision === "APPROVED"
                                        ? "bg-emerald-600 text-white"
                                        : "bg-rose-600 text-white"
                            }
                        >
                            {decideAppMutation.isPending ? translate("Processing...") : `Confirm ${approvalDecision}`}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: BOOK NEW LOAN DIRECTLY                                */}
            {/* ============================================================ */}
            <Modal
                open={showBookLoanModal}
                title={translate("Book Loan & Generate Schedule")}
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
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">{translate("No active loan products configured. You must configure at least one loan product before booking a loan.")}</div>
                    )}
                    <Field label={translate("Borrower / Client")}>
                        <Select
                            required
                            value={loanForm.client_id}
                            onChange={(e) => setLoanForm({ ...loanForm, client_id: e.target.value })}
                        >
                            <option value="">{translate("Select Client...")}</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {getClientDisplayName(c)}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Field label={translate("Loan Product")}>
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
                                <option value="">{translate("Select Product...")}</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.code}), {p.interest_rate}%
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Interest Calculation Method")}>
                            <Select
                                value={loanForm.interest_method_code || "DECLINING_BALANCE"}
                                onChange={(e) => setLoanForm({ ...loanForm, interest_method_code: e.target.value })}
                            >
                                {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>{translate(m.label)}</option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {loanForm.loan_product_id && (() => {
                        const prod = products.find(p => p.id === loanForm.loan_product_id);
                        if (!prod) return null;
                        return (
                            <div className="p-3 bg-chrome border border-indigo-100 rounded-xl text-xs flex justify-between items-center text-ink-2">
                                <div>
                                    <span className="text-[10px]  font-bold text-accent block"> {translate("Active Calculation Method")}</span>
                                    <span className="font-bold text-ink text-xs">{translate(getInterestMethodLabel(loanForm.interest_method_code || prod.interest_method_code))}</span>
                                </div>
                                <div className="text-right">
                                    <span className="text-[10px]  font-bold text-accent block"> {translate("Payment Method")}</span>
                                    <span className="font-bold text-ink text-xs">{translate(getRepaymentFrequencyLabel(prod.repayment_frequency_code))}</span>
                                </div>
                            </div>
                        );
                    })()}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Principal Amount")}>
                            <Input
                                type="number"
                                required
                                value={loanForm.principal_amount}
                                onChange={(e) => setLoanForm({ ...loanForm, principal_amount: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label={translate("Interest Rate (%)")}>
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
                        <Field label={translate("Term (Months)")}>
                            <Input
                                type="number"
                                required
                                value={loanForm.term_months}
                                onChange={(e) => setLoanForm({ ...loanForm, term_months: Number(e.target.value) })}
                            />
                        </Field>

                        <Field label={translate("Disbursement CASA Account (Optional)")}>
                            <Select
                                value={loanForm.disbursement_account_id || ""}
                                onChange={(e) => setLoanForm({ ...loanForm, disbursement_account_id: e.target.value || null })}
                            >
                                <option value="">{translate("Auto-select primary client CASA account...")}</option>
                                {accountsList
                                    .filter(a => {
                                        if (!loanForm.client_id) return true;
                                        const matchesHolder = a.holders?.some((h: any) => h.client_id === loanForm.client_id);
                                        const matchesProp = (a as any).client_id === loanForm.client_id;
                                        return matchesHolder || matchesProp || a.account_type_code !== "LOAN";
                                    })
                                    .map(a => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code || "CASA"}, {a.currency_code}) {a.balance ? `• Bal: ${formatMoney(a.balance.available_balance)}` : translate("")}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="pt-3 border-t flex justify-end gap-2.5">
                        <Button variant="ghost" onClick={() => setShowBookLoanModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            disabled={createLoanMutation.isPending || products.length === 0}
                            className="bg-emerald-600 text-white"
                        >
                            {createLoanMutation.isPending ? translate("Generating Schedule...") : translate("Book Loan & Create Schedule")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: DISBURSE LOAN                                         */}
            {/* ============================================================ */}
            <Modal
                open={showDisburseModal}
                title={`${translate("Execute Approved Loan Disbursement")}, ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowDisburseModal(false)}
            >
                {(() => {
                    const borrowerCasaAccounts = accountsList.filter(a => {
                        if (!selectedLoan) return false;
                        const belongsToBorrower = a.client_id === selectedLoan.client_id;
                        const isCasa = ["CURRENT", "SAVINGS"].includes(String(a.account_type_code || "").toUpperCase());
                        const st = String(a.status_code || "").trim().toUpperCase();
                        const isActive = st === "ACTIVE" || st === "0";
                        const matchesCurrency = String(a.currency_code || "").toUpperCase() === String(selectedLoan.currency_code || "").toUpperCase();
                        const matchesInstitution = a.institution_id === selectedLoan.institution_id;
                        return belongsToBorrower && isCasa && isActive && matchesCurrency && matchesInstitution;
                    });

                    const loanProduct = selectedLoan ? productMap.get(selectedLoan.loan_product_id) : null;
                    const connectedSourceGl = glAccounts.find(
                        (g) => g.id === loanProduct?.funding_gl_account_id
                    );

                    const connectedGlBalance = Number(connectedSourceGl?.balance ?? 0);
                    const disburseAmt = Number(disburseForm.amount || selectedLoan?.principal_amount || 0);

                    const hasValidAccount = borrowerCasaAccounts.length > 0;
                    const hasSufficientGlBalance = Boolean(
                        loanProduct?.funding_gl_account_id
                        && connectedSourceGl
                        && connectedGlBalance >= disburseAmt
                    );

                    return (
                        <div className="space-y-4">
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                                <p className="font-bold">{translate("Disbursement Summary:")}</p>
                                <p>{translate("Principal:")}{' '}<strong>{formatMoney(selectedLoan?.principal_amount)} {selectedLoan?.currency_code}</strong></p>
                                <p>{translate("Borrower:")}{' '}<strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : translate("")}</strong></p>
                                <p className="text-[11px] text-emerald-700 pt-1 border-t border-emerald-200/60">
                                    <strong>{translate("Disbursement Rule:")}</strong> {translate("This approved loan will be credited to the borrower's active account, and the dedicated loan account and balanced GL postings will be created atomically.")}</p>
                            </div>

                            {/* Alert 1: No Borrower CASA Account */}
                            {!hasValidAccount && (
                                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 text-xs text-rose-900">
                                    <div className="flex items-center gap-2 font-bold text-rose-800">
                                        <span>{translate("Cannot Disburse: No Active Main Account for Borrower")}</span>
                                    </div>
                                    <p>
                                        {translate("Borrower")}{' '}<strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : translate("")}</strong> {translate("does not have an active Current or Savings (CASA) account to receive the funds.")}</p>
                                    <p className="text-[11px] text-rose-700">
                                        {translate("As required by core banking rules:")}{' '}<em>{translate("If no amount can be deposited into the main account, the loan account will not be created and no funds will be released.")}</em> {translate("Please create and activate a primary deposit account for this client first.")}</p>
                                </div>
                            )}

                            {/* Alert 2: Insufficient Source Chart of Account Liquidity */}
                            {!hasSufficientGlBalance && (
                                <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-1.5 text-xs text-rose-900">
                                    <div className="flex items-center gap-2 font-bold text-rose-800">
                                        <span>{loanProduct?.funding_gl_account_id
                                            ? translate("Cannot Disburse: Insufficient Balance in Product Funding GL Account")
                                            : translate("Cannot Disburse: Configure the Product Funding GL Account")}</span>
                                    </div>
                                    <p>
                                        {loanProduct?.funding_gl_account_id
                                            ? <>{translate("The Funding GL linked to this product (")}<strong>{connectedSourceGl ? `${connectedSourceGl.code} - ${connectedSourceGl.name}` : translate("configured Funding GL")}</strong>{translate(") has an available balance of")}{' '}<strong>{formatMoney(connectedGlBalance)} {selectedLoan?.currency_code}</strong>{translate(", which is less than the required disbursement amount (")}<strong>{formatMoney(disburseAmt)} {selectedLoan?.currency_code}</strong>).</>
                                            : translate("Select an active, postable asset GL with sufficient balance in the loan product settings before executing this disbursement.")}
                                    </p>
                                    <p className="text-[11px] text-rose-700">
                                        {translate("Core Banking Accounting Rule:")}{' '}<em>{translate("The product's funding Chart of Account must have sufficient balance available before drawdown.")}</em>
                                    </p>
                                </div>
                            )}

                            {/* Success Preview Box when both checks pass */}
                            {hasValidAccount && hasSufficientGlBalance && (
                                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
                                    <div className="flex items-center justify-between font-bold">
                                        <span>{translate("Liquidity & Account Pre-check Passed")}</span>
                                        <span className="text-[11px] px-2 py-0.5 bg-blue-200/80 rounded-full text-blue-900 font-semibold">
                                            {translate("Product GL Bal:")}{' '}{formatMoney(connectedGlBalance)} {selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-blue-700">
                                        {translate("The Funding GL linked to this loan product has sufficient available balance for")}{' '}<strong>{formatMoney(disburseAmt)} {selectedLoan?.currency_code}</strong>. {translate("The approved principal will be posted to the loan portfolio and credited to the client account.")}</p>
                                </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <Field label={translate("Disbursement Principal Amount")}>
                                    <Input
                                        type="number"
                                        value={disburseForm.amount}
                                        disabled
                                    />
                                </Field>

                                <Field label={translate("Origination / Processing Fee")}>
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
                                                {translate("2% Tariff")}</Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => setDisburseForm({ ...disburseForm, fee_amount: 0 })}
                                                className="text-[11px] whitespace-nowrap bg-paper-3 text-ink-2 hover:bg-slate-200"
                                            >
                                                {translate("Waive")}</Button>
                                        </div>
                                    </div>
                                </Field>
                            </div>

                            {/* Live Financial Breakdown & Journal Entries Preview */}
                            <div className="p-3.5 bg-slate-900 text-slate-100 rounded-xl space-y-2.5 text-xs shadow-inner">
                                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                                    <span className="font-semibold text-slate-300">{translate("Financial Breakdown:")}</span>
                                    <span className="text-[11px] text-emerald-400 font-mono font-bold">
                                        {translate("Net Account Credit:")}{' '}{formatMoney(Math.max(0, disburseAmt - (disburseForm.fee_amount || 0)))} {selectedLoan?.currency_code}
                                    </span>
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                                    <div className="p-2 bg-slate-800/80 rounded-lg">
                                        <span className="text-muted block text-[10px]">{translate("Gross Principal")}</span>
                                        <span className="font-bold text-white font-mono">{formatMoney(disburseAmt)}</span>
                                    </div>
                                    <div className="p-2 bg-slate-800/80 rounded-lg">
                                        <span className="text-muted block text-[10px]">{translate("Fee (Income GL 4120)")}</span>
                                        <span className="font-bold text-amber-400 font-mono">-{formatMoney(disburseForm.fee_amount || 0)}</span>
                                    </div>
                                    <div className="p-2 bg-emerald-950/60 border border-emerald-500/30 rounded-lg">
                                        <span className="text-emerald-300 block text-[10px]">{translate("Client Account Receives")}</span>
                                        <span className="font-bold text-emerald-400 font-mono">{formatMoney(Math.max(0, disburseAmt - (disburseForm.fee_amount || 0)))}</span>
                                    </div>
                                </div>
                                <div className="text-[10px] text-muted pt-1 border-t border-slate-800 space-y-1">
                                    <p className="font-semibold text-slate-300">{translate("Double-Entry General Ledger Postings:")}</p>
                                    <div className="font-mono text-[10px] bg-black/40 p-2 rounded space-y-1">
                                        <p className="text-sky-300">1. <strong>{translate("Disbursement Entry:")}</strong> {translate("Dr [1210] Loan Portfolio Asset")}{' '}{formatMoney(disburseAmt)} {translate("| Cr [2011] Customer Deposits")}{' '}{formatMoney(disburseAmt)}</p>
                                        {Number(disburseForm.fee_amount || 0) > 0 && (
                                            <p className="text-amber-300">2. <strong>{translate("Fee Revenue Entry:")}</strong> {translate("Dr [2011] Customer Deposits")}{' '}{formatMoney(disburseForm.fee_amount)} {translate("| Cr [4120] Loan Processing Fee Income")}{' '}{formatMoney(disburseForm.fee_amount)}</p>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Fixed Connected Source Chart of Account (Locked to Loan Product) */}
                            <Field label={translate("Source Funding Chart of Account (Connected to Loan Product)")}>
                                <div className="p-3.5 bg-paper-3 border border-rule rounded-xl space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 font-mono font-bold text-ink text-xs">
                                            <span>{connectedSourceGl ? `${connectedSourceGl.code} - ${connectedSourceGl.name}` : translate("Product GL Account")}</span>
                                        </div>
                                        <span
                                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${hasSufficientGlBalance
                                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                                : "bg-rose-100 text-rose-800 border border-rose-200"
                                                }`}
                                        >
                                            {translate("Balance:")}{' '}{formatMoney(connectedGlBalance)} {connectedSourceGl?.currency_code || selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-muted pt-1 border-t border-rule/80">
                                        <span>{translate("Product:")}{' '}<strong className="text-ink-2">{loanProduct?.name || "Loan Product"} ({loanProduct?.code})</strong></span>
                                        <span className={hasSufficientGlBalance ? "text-emerald-700 font-semibold" : "text-rose-700 font-semibold"}>
                                            {hasSufficientGlBalance ? translate("Sufficient Funding Balance") : translate("Insufficient GL Balance")}
                                        </span>
                                    </div>
                                </div>
                            </Field>

                            <Field label={translate("Destination Client CASA Account")}>
                                <Select
                                    value={disburseForm.disbursement_account_id}
                                    onChange={(e) => setDisburseForm({ ...disburseForm, disbursement_account_id: e.target.value })}
                                    disabled={!hasValidAccount}
                                >
                                    {hasValidAccount ? (
                                        <>
                                            <option value="">{translate("Auto-select primary borrower account...")}</option>
                                            {borrowerCasaAccounts.map(a => (
                                                <option key={a.id} value={a.id}>
                                                    {a.account_number} ({a.account_type_code || "CASA"}, {a.currency_code}) {a.balance ? `• Bal: ${formatMoney(a.balance.available_balance)}` : translate("")}
                                                </option>
                                            ))}
                                        </>
                                    ) : (
                                        <option value="">{translate("No Active CASA Account Available for Borrower")}</option>
                                    )}
                                </Select>
                            </Field>

                            <Field label={translate("Disbursement Notes")}>
                                <Input
                                    value={disburseForm.notes}
                                    onChange={(e) => setDisburseForm({ ...disburseForm, notes: e.target.value })}
                                />
                            </Field>

                            <div className="pt-3 border-t flex justify-end gap-2.5">
                                <Button variant="ghost" onClick={() => setShowDisburseModal(false)}>
                                    {translate("Cancel")}</Button>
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
                                    className={(!hasValidAccount || !hasSufficientGlBalance) ? "bg-slate-300 text-muted cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"}
                                >
                                    {disburseMutation.isPending ? translate("Executing & Posting...") : translate("Execute Disbursement & Post GL")}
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
                title={`Loan Fee Assessment & Correction, ${selectedLoan?.loan_number || ""}`}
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
                                <div className="p-2.5 bg-paper-3 border border-rule rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-muted block ">{translate("Total Assessed")}</span>
                                    <span className="font-extrabold text-ink text-sm">{formatMoney(totalDue)}</span>
                                    <span className="text-[9px] text-muted block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className="p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-emerald-700 block ">{translate("Paid to Date")}</span>
                                    <span className="font-extrabold text-emerald-800 text-sm">{formatMoney(totalPaid)}</span>
                                    <span className="text-[9px] text-emerald-600 block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className="p-2.5 bg-blue-50/60 border border-blue-200 rounded-xl text-center">
                                    <span className="text-[10px] font-semibold text-blue-700 block ">{translate("Waived to Date")}</span>
                                    <span className="font-extrabold text-blue-800 text-sm">{formatMoney(totalWaived)}</span>
                                    <span className="text-[9px] text-blue-600 block">{selectedLoan?.currency_code}</span>
                                </div>
                                <div className={`p-2.5 rounded-xl text-center border ${remainingFee > 0
                                    ? "bg-amber-50 border-amber-300 ring-2 ring-amber-300/40"
                                    : "bg-emerald-50 border-emerald-300"
                                    }`}>
                                    <span className={`text-[10px] font-bold block  ${remainingFee > 0 ? "text-amber-800" : "text-emerald-800"
                                        }`}>
                                        {translate("Fee Remaining")}</span>
                                    <span className={`font-black text-sm ${remainingFee > 0 ? "text-amber-900" : "text-emerald-700"
                                        }`}>
                                        {formatMoney(remainingFee)}
                                    </span>
                                    <span className={`text-[9px] font-semibold block ${remainingFee > 0 ? "text-amber-700" : "text-emerald-600"
                                        }`}>
                                        {remainingFee > 0 ? translate("To be Corrected") : translate(" Cleared")}
                                    </span>
                                </div>
                            </div>

                            {/* Loan & Borrower Context */}
                            <div className="p-2.5 bg-paper-3 border border-rule/80 rounded-xl text-xs text-ink-2 flex justify-between items-center">
                                <div>
                                    <p className="font-bold text-ink">
                                        {translate("Loan:")}{' '}{selectedLoan?.loan_number} • <span className="font-normal text-ink-2">{productMap.get(selectedLoan?.loan_product_id || "")?.name}</span>
                                    </p>
                                    <p className="text-[11px] text-muted">
                                        {translate("Borrower:")}{' '}<strong>{clientMap.get(selectedLoan?.client_id || "") || "Client"}</strong>
                                    </p>
                                </div>
                                {remainingFee <= 0 && (
                                    <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg font-bold text-xs">
                                         {translate("Fee Fully Corrected")}</span>
                                )}
                            </div>

                            {/* Mode Selection Tabs */}
                            <div className="flex border-b border-rule gap-2 text-xs font-bold">
                                <button
                                    type="button"
                                    onClick={() => setChargeFeeTab("CORRECT")}
                                    className={`pb-2 px-3 border-b-2 transition flex items-center gap-1.5 ${chargeFeeTab === "CORRECT"
                                        ? "border-amber-600 text-amber-700 font-extrabold"
                                        : "border-transparent text-muted hover:text-ink"
                                        }`}
                                >
                                    <span>{translate("Waive / Concede Fee (Fee Correction)")}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setChargeFeeTab("COLLECT")}
                                    className={`pb-2 px-3 border-b-2 transition flex items-center gap-1.5 ${chargeFeeTab === "COLLECT"
                                        ? "border-accent text-accent font-extrabold"
                                        : "border-transparent text-muted hover:text-ink"
                                        }`}
                                >
                                    <span>{translate("Collect via CASA Account")}</span>
                                </button>
                            </div>

                            {/* ── TAB 1: WAIVE / CONCEDE FEE (FEE CORRECTION) ── */}
                            {chargeFeeTab === "CORRECT" && (
                                <div className="space-y-3.5">
                                    <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                                        <div className="flex items-center justify-between">
                                            <p className="font-bold flex items-center gap-1.5 text-amber-900">
                                                <span>{translate("Fee Concession / Waiver Mode")}</span>
                                            </p>
                                            <span className="font-bold text-amber-800 font-mono text-xs">
                                                {translate("Remaining Due:")}{' '}{formatMoney(remainingFee)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-amber-800">
                                            {translate("Grant a credit fee waiver / concession on this loan. This does not require the customer to have cash in their deposit account. Once waived in full, the fee button will automatically disappear.")}</p>
                                    </div>

                                    {/* Quick Fill Preset Buttons */}
                                    {remainingFee > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-muted font-bold ">{translate("Quick Presets:")}</span>
                                            <button
                                                type="button"
                                                onClick={() => setFeeCorrectionAmount(remainingFee)}
                                                className="px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 font-bold text-[11px] rounded-lg transition"
                                            >
                                                {translate("100% Full Waiver (")}{formatMoney(remainingFee)})
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setFeeCorrectionAmount(Math.round(remainingFee / 2))}
                                                className="px-2 py-1 bg-paper-3 hover:bg-slate-200 text-ink-2 font-semibold text-[11px] rounded-lg transition"
                                            >
                                                {translate("50% Concession (")}{formatMoney(Math.round(remainingFee / 2))})
                                            </button>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label={translate("Waiver / Concession Amount")}>
                                            <Input
                                                type="number"
                                                value={feeCorrectionAmount}
                                                onChange={(e) => setFeeCorrectionAmount(Math.max(0, Number(e.target.value)))}
                                            />
                                        </Field>

                                        <Field label={translate("Correction Reason Code")}>
                                            <Select
                                                value={feeCorrectionReason}
                                                onChange={(e) => setFeeCorrectionReason(e.target.value)}
                                            >
                                                <option value="MANAGEMENT_APPROVAL">{translate("Management / Credit Committee Concession")}</option>
                                                <option value="GOODWILL_WAIVER">{translate("Client Goodwill / Loyalty Retention Waiver")}</option>
                                                <option value="FINANCIAL_HARDSHIP">{translate("Borrower Hardship / Relief Concession")}</option>
                                                <option value="OVERCHARGED_CLIENT">{translate("Fee Assessment Overcharge Correction")}</option>
                                                <option value="SYSTEM_GLITCH">{translate("System Calculation Glitch Correction")}</option>
                                            </Select>
                                        </Field>
                                    </div>

                                    <Field label={translate("Correction Justification Narrative")}>
                                        <Input
                                            value={chargeFeeForm.notes}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, notes: e.target.value })}
                                            placeholder={translate("e.g. Concession authorized per Credit Committee Minute #204")}
                                        />
                                    </Field>

                                    {/* Live Math Impact Preview */}
                                    <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-1.5 text-xs">
                                        <span className="text-[10px] font-bold  text-muted block">
                                            {translate("Correction Impact Calculation:")}</span>
                                        <div className="grid grid-cols-3 gap-2 text-center">
                                            <div className="p-2 bg-paper-2 rounded-lg border border-rule">
                                                <span className="text-[10px] text-muted block">{translate("Current Remaining")}</span>
                                                <span className="font-extrabold text-amber-700 text-xs font-mono">{formatMoney(remainingFee)}</span>
                                            </div>
                                            <div className="p-2 bg-paper-2 rounded-lg border border-rule">
                                                <span className="text-[10px] text-muted block">{translate("Waiver / Concession")}</span>
                                                <span className="font-extrabold text-rose-600 text-xs font-mono">-{formatMoney(corrAmt)}</span>
                                            </div>
                                            <div className="p-2 bg-paper-2 rounded-lg border border-rule">
                                                <span className="text-[10px] text-muted block">{translate("New Remaining After")}</span>
                                                <span className={`font-extrabold text-xs font-mono ${newRemainingAfterCorrection === 0 ? "text-emerald-700" : "text-amber-800"}`}>
                                                    {formatMoney(newRemainingAfterCorrection)}
                                                </span>
                                            </div>
                                        </div>
                                        {newRemainingAfterCorrection === 0 && corrAmt > 0 && (
                                            <p className="text-[11px] text-emerald-700 font-semibold text-center pt-1">
                                                 {translate("This 100% waiver will clear the fee in full. The Fee button will immediately disappear from this loan.")}</p>
                                        )}
                                    </div>

                                    <div className="pt-3 border-t flex justify-end gap-2.5">
                                        <Button variant="ghost" onClick={() => setShowChargeFeeModal(false)}>
                                            {translate("Cancel")}</Button>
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
                                            className={corrAmt <= 0 ? "bg-slate-300 text-muted cursor-not-allowed" : "bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"}
                                        >
                                            {correctFeeMutation.isPending ? translate("Applying Correction...") : `Confirm Fee Waiver (${formatMoney(corrAmt)} ${selectedLoan?.currency_code})`}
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
                                                <span>{translate("Direct CASA Account Debit Mode")}</span>
                                            </p>
                                            <span className="font-bold text-indigo-800 font-mono text-xs">
                                                {translate("Remaining Fee:")}{' '}{formatMoney(remainingFee)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-indigo-800">
                                             <strong>{translate("Accounting Rule:")}</strong> {translate("Fee is debited from customer CASA deposit account (decreasing deposit liability 2011) and credited to fee revenue (4120).")}</p>
                                    </div>

                                    {/* Quick Fill Button */}
                                    {remainingFee > 0 && (
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] text-muted font-bold ">{translate("Fill Exact Remaining:")}</span>
                                            <button
                                                type="button"
                                                onClick={() => setChargeFeeForm({ ...chargeFeeForm, amount: remainingFee })}
                                                className="px-2 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 font-bold text-[11px] rounded-lg transition"
                                            >
                                                {translate("Settle Full Remaining (")}{formatMoney(remainingFee)})
                                            </button>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label={translate("Fee Amount to Collect")}>
                                            <Input
                                                type="number"
                                                value={chargeFeeForm.amount}
                                                onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, amount: Number(e.target.value) })}
                                            />
                                        </Field>

                                        <Field label={translate("Fee Name / Description")}>
                                            <Input
                                                value={chargeFeeForm.fee_name}
                                                onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, fee_name: e.target.value })}
                                            />
                                        </Field>
                                    </div>

                                    <Field label={translate("Deduct from Client CASA Account")}>
                                        <Select
                                            value={chargeFeeForm.account_id}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, account_id: e.target.value })}
                                            disabled={borrowerCasaAccounts.length === 0}
                                        >
                                            {borrowerCasaAccounts.length > 0 ? (
                                                borrowerCasaAccounts.map(a => (
                                                    <option key={a.id} value={a.id}>
                                                        {a.account_number} ({a.account_type_code || "CASA"}, {a.currency_code}{translate(") • Avail:")}{' '}{formatMoney(a.balance?.available_balance)}
                                                    </option>
                                                ))
                                            ) : (
                                                <option value="">{translate("No Active CASA Account Found for Borrower")}</option>
                                            )}
                                        </Select>
                                    </Field>

                                    {!hasFunds && selectedAcc && (
                                        <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 p-2.5 rounded-lg space-y-1">
                                            <p className="font-bold flex items-center gap-1 text-rose-900">
                                                <span>{translate("Insufficient Funds in Selected Account")}</span>
                                            </p>
                                            <p className="text-[11px] text-rose-700">
                                                {translate("Account has available balance of")}{' '}<strong>{formatMoney(avail)} {selectedLoan?.currency_code}</strong>{translate(", but fee requires")}{' '}<strong>{formatMoney(feeAmt)} {selectedLoan?.currency_code}</strong>.
                                            </p>
                                            <p className="text-[11px] text-amber-800 font-semibold pt-1 border-t border-rose-200/60">
                                                 <em>{translate("Tip: Switch to the")}{' '}<strong>{translate("\"Waive / Concede Fee (Fee Correction)\"")}</strong> {translate("tab above to grant a fee waiver or concession without debiting cash!")}</em>
                                            </p>
                                        </div>
                                    )}

                                    <Field label={translate("Fee Notes")}>
                                        <Input
                                            value={chargeFeeForm.notes}
                                            onChange={(e) => setChargeFeeForm({ ...chargeFeeForm, notes: e.target.value })}
                                        />
                                    </Field>

                                    <div className="p-3 bg-slate-900 text-slate-100 rounded-xl space-y-1 font-mono text-[11px]">
                                        <span className="text-muted block text-[10px] font-sans">{translate("Double-Entry Journal Entry Preview:")}</span>
                                        <p className="text-rose-300">• <strong>{translate("Debit (2011 Customer Deposits):")}</strong> {formatMoney(feeAmt)} {selectedLoan?.currency_code}</p>
                                        <p className="text-emerald-300">• <strong>{translate("Credit (4120 Fee Income):")}</strong> {formatMoney(feeAmt)} {selectedLoan?.currency_code}</p>
                                    </div>

                                    <div className="pt-3 border-t flex justify-end gap-2.5">
                                        <Button variant="ghost" onClick={() => setShowChargeFeeModal(false)}>
                                            {translate("Cancel")}</Button>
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
                                            className={(!hasFunds || feeAmt <= 0) ? "bg-slate-300 text-muted cursor-not-allowed" : "bg-amber-600 hover:bg-amber-700 text-white font-semibold"}
                                        >
                                            {chargeFeeMutation.isPending ? translate("Posting Fee & Journal Entry...") : `Confirm & Post Fee Entry (${formatMoney(feeAmt)} ${selectedLoan?.currency_code})`}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}
            </Modal>

            <Modal
                open={showAutoRepaymentMandateModal}
                title={`Automatic Repayment Mandate — ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowAutoRepaymentMandateModal(false)}
            >
                {(() => {
                    const borrowerCurrentAccounts = accountsList.filter((account) => {
                        if (!selectedLoan) return false;
                        const belongsToClient =
                            account.client_id === selectedLoan.client_id ||
                            account.holders?.some((holder) => holder.client_id === selectedLoan.client_id);
                        const active = ["ACTIVE", "0", "APPROVED"].includes(
                            String(account.status_code || "").toUpperCase()
                        );
                        return (
                            belongsToClient &&
                            account.account_type_code === "CURRENT" &&
                            account.currency_code === selectedLoan.currency_code &&
                            active
                        );
                    });
                    const mandate = autoRepaymentMandates.find(
                        (item) => item.currency_code === selectedLoan?.currency_code
                    );

                    return (
                        <form
                            className="space-y-4"
                            onSubmit={(event) => {
                                event.preventDefault();
                                authorizeAutoRepaymentMandateMutation.mutate();
                            }}
                        >
                            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                                {translate("This records the client's signed authorization. The system will debit only the selected current account on instalment due dates and while overdue, allow partial collection, and apply funds to the oldest due instalment first.")}
                            </div>

                            {mandate?.status_code === "ACTIVE" && (
                                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                                    {translate("Active mandate reference:")} <strong>{mandate.consent_reference}</strong>
                                </div>
                            )}

                            <Field label={translate("Designated current account")}>
                                <Select
                                    value={autoRepaymentMandateForm.funding_account_id}
                                    onChange={(event) =>
                                        setAutoRepaymentMandateForm({
                                            ...autoRepaymentMandateForm,
                                            funding_account_id: event.target.value,
                                        })
                                    }
                                    required
                                >
                                    <option value="">{translate("Select current account")}</option>
                                    {borrowerCurrentAccounts.map((account) => (
                                        <option key={account.id} value={account.id}>
                                            {account.account_number} — {account.currency_code} — {formatMoney(
                                                account.balance?.available_balance ?? account.balance?.ledger_balance ?? 0
                                            )}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label={translate("Signed mandate / consent reference")}>
                                <Input
                                    value={autoRepaymentMandateForm.consent_reference}
                                    onChange={(event) =>
                                        setAutoRepaymentMandateForm({
                                            ...autoRepaymentMandateForm,
                                            consent_reference: event.target.value,
                                        })
                                    }
                                    maxLength={200}
                                    placeholder={translate("e.g. signed mandate document reference")}
                                    required
                                />
                            </Field>

                            <div className="flex items-center justify-between border-t border-rule pt-3">
                                {mandate?.status_code === "ACTIVE" ? (
                                    <Button
                                        type="button"
                                        variant="danger"
                                        disabled={revokeAutoRepaymentMandateMutation.isPending}
                                        onClick={() =>
                                            revokeAutoRepaymentMandateMutation.mutate(mandate.id)
                                        }
                                    >
                                        {translate("Revoke mandate")}
                                    </Button>
                                ) : <span />}
                                <div className="flex gap-2">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={() => setShowAutoRepaymentMandateModal(false)}
                                    >
                                        {translate("Cancel")}
                                    </Button>
                                    <Button
                                        type="submit"
                                        disabled={
                                            authorizeAutoRepaymentMandateMutation.isPending ||
                                            !autoRepaymentMandateForm.funding_account_id ||
                                            !autoRepaymentMandateForm.consent_reference.trim()
                                        }
                                    >
                                        {authorizeAutoRepaymentMandateMutation.isPending
                                            ? translate("Saving...")
                                            : translate("Authorize auto-payment")}
                                    </Button>
                                </div>
                            </div>
                        </form>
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
                title={`Post Loan Reimbursement, ${selectedLoan?.loan_number || ""}`}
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
                                <div className="p-3.5 bg-chrome text-white rounded-xl shadow-xs space-y-2 border border-indigo-800/40">
                                    <div className="flex items-center justify-between text-xs border-b border-indigo-800/50 pb-2">
                                        <div className="flex items-center gap-2">
                                            <div>
                                                <p className="font-bold text-white text-xs">
                                                    {translate("Cycle #")}{accrual.current_cycle_installment} {translate("Daily Accrual (")}{accrual.days_elapsed} {translate("of")}{' '}{accrual.days_in_cycle} {translate("Days Elapsed)")}</p>
                                                <p className="text-[10px] text-slate-300">
                                                    {translate("Period:")}{' '}{accrual.cycle_start_date} → {accrual.cycle_due_date}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <span className="text-[10px] text-indigo-300 block">{translate("Total Due Today")}</span>
                                            <span className="font-extrabold text-emerald-400 text-sm">
                                                {formatMoney(accrual.total_payable_today)} {selectedLoan?.currency_code}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-muted block">{translate("Daily Interest Rate")}</span>
                                            <span className="font-bold text-indigo-300">{formatMoney(accrual.daily_accrual_rate)}{translate("/day")}</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-muted block">{translate("Past-Days Accrued Interest")}</span>
                                            <span className="font-bold text-amber-300">{formatMoney(accrual.accrued_interest_payable_today)}</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-muted block">{translate("Full Scheduled Month")}</span>
                                            <span className="font-semibold text-slate-300">{formatMoney(accrual.expected_monthly_interest)}</span>
                                        </div>
                                        <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                            <span className="text-[10px] text-muted block">{translate("Principal Payable")}</span>
                                            <span className="font-bold text-emerald-300">{formatMoney(accrual.principal_payable_today)}</span>
                                        </div>
                                    </div>
                                    <p className="text-[10px] text-slate-300 pt-1 border-t border-indigo-900/50">
                                         <strong>{translate("Past-Days Rule:")}</strong> {translate("Client only pays interest for the")}{' '}{accrual.days_elapsed} {translate("days elapsed in this cycle. Any payment exceeding this amount immediately reduces loan principal.")}</p>
                                </div>
                            )}

                            {/* Schedule & Dues Breakdown Card */}
                            <div className="p-3.5 bg-paper-3 border border-rule rounded-xl space-y-2.5">
                                <div className="flex items-center justify-between text-xs border-b border-rule pb-2">
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-[10px] text-muted  font-semibold">
                                                {translate("Next Due: Installment #")}{nextPendingLine?.installment_number || 1}
                                            </span>
                                            {nextPendingLine?.due_date && (
                                                <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 text-ink-2 rounded font-mono">
                                                    {translate("Due:")}{' '}{nextPendingLine.due_date}
                                                </span>
                                            )}
                                        </div>
                                        <span className="font-extrabold text-ink text-base">
                                            {formatMoney(waiveInt ? princDue : (accrual ? accrual.total_payable_today : installmentTotalDue))} {selectedLoan?.currency_code}
                                        </span>
                                    </div>
                                    <div className="text-right text-[11px] space-y-0.5">
                                        <div className="text-ink-2">
                                            {translate("Principal Due:")}{' '}<strong className="text-emerald-700 font-bold">{formatMoney(princDue)}</strong>
                                        </div>
                                        <div className="text-ink-2">
                                            {translate("Interest Due:")}{' '}<strong className={waiveInt ? "text-muted line-through" : "text-accent font-bold"}>
                                                {formatMoney(accrual ? accrual.accrued_interest_payable_today : intDue)}
                                            </strong>
                                            {waiveInt && <span className="text-emerald-600 font-bold ml-1">{translate("(Waived)")}</span>}
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                                    <div className="p-2 bg-paper-2 rounded-lg border border-rule/80">
                                        <span className="text-[10px] text-muted block">{translate("Remaining Principal Balance")}</span>
                                        <span className="font-bold text-ink text-xs">{formatMoney(totalOutstandingPrincipal)} {selectedLoan?.currency_code}</span>
                                    </div>
                                    <div className="p-2 bg-paper-2 rounded-lg border border-rule/80">
                                        <span className="text-[10px] text-muted block">{translate("Total Remaining Interest")}</span>
                                        <span className={`font-bold text-xs ${waiveInt ? "text-muted line-through" : "text-accent"}`}>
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
                                            title={translate("Pay accrued dues up to today (past days elapsed)")}
                                        >
                                             {translate("Pay Today's Accrued (")}{formatMoney(accrual.total_payable_today)})
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: installmentTotalDue, waive_interest: false })}
                                        className="py-1 px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-[11px] font-semibold transition text-center"
                                        title={translate("Fill scheduled installment with full month interest")}
                                    >{translate("Full Month #")}{nextPendingLine?.installment_number || 1} ({formatMoney(installmentTotalDue)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: Math.round(princDue * 100) / 100, waive_interest: true })}
                                        className="py-1 px-2 bg-paper-3 hover:bg-slate-200 text-ink border border-rule rounded-lg text-[11px] font-bold transition text-center"
                                        title={translate("Early repayment: Pay principal only, waive interest")}
                                    >{translate("Principal Only (")}{formatMoney(princDue)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setRepayForm({ ...repayForm, amount: totalOutstandingPrincipal, waive_interest: true })}
                                        className="py-1 px-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg text-[11px] font-bold transition text-center"
                                        title={translate("Early full payoff: Pay principal balance only")}
                                    >
                                         {translate("Early Principal Payoff (")}{formatMoney(totalOutstandingPrincipal)})
                                    </button>
                                </div>
                            </div>

                            {/* Early Repayment / Waive Interest Checkbox */}
                            <div className="p-3 bg-chrome border border-emerald-200 rounded-xl flex items-start gap-3">
                                <input
                                    type="checkbox"
                                    id="waiveInterestCheckbox"
                                    checked={repayForm.waive_interest}
                                    onChange={(e) => setRepayForm({ ...repayForm, waive_interest: e.target.checked })}
                                    className="mt-0.5 h-4 w-4 text-emerald-600 rounded border-rule-2 focus:ring-emerald-500 cursor-pointer"
                                />
                                <label htmlFor="waiveInterestCheckbox" className="text-xs text-emerald-950 cursor-pointer select-none">
                                    <span className="font-bold flex items-center gap-1">
                                        <span>{translate("Early Repayment: Waive Interest")}</span>
                                        <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-1.5 py-0.2 rounded-full font-bold">{translate("100% to Principal")}</span>
                                    </span>
                                    <span className="text-[11px] text-emerald-800 block mt-0.5 leading-relaxed">
                                        {translate("If borrower is paying before the scheduled due date, check this box to waive unaccrued interest. 100% of the funds will directly amortize the principal balance.")}</span>
                                </label>
                            </div>

                            {/* Warning: No Active Deposit Account */}
                            {!hasAccount && (
                                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                        <span>{translate("Cannot Repay: No Active Deposit Account for Client")}</span>
                                    </div>
                                    <p className="text-[11px] text-rose-700">
                                        {translate("Borrower")}{' '}<strong>{selectedLoan ? clientMap.get(selectedLoan.client_id) : translate("")}</strong> {translate("does not have an active Current or Savings account to deduct repayment funds from.")}</p>
                                </div>
                            )}

                            {/* Warning: Insufficient Funds in Main Account */}
                            {hasAccount && !hasEnoughBalance && (
                                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 space-y-1">
                                    <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                        <span>{translate("Insufficient Funds in Client Main Account")}</span>
                                    </div>
                                    <p className="text-[11px] text-rose-700 leading-relaxed">
                                        {translate("Client main account")}{' '}<strong>{selectedAcc?.account_number}</strong> {translate("has an available balance of")}{' '}<strong>{formatMoney(availBalance)} {selectedLoan?.currency_code}</strong>{translate(", which is insufficient for the repayment amount of")}{' '}<strong>{formatMoney(repayAmt)} {selectedLoan?.currency_code}</strong>.
                                    </p>
                                    <p className="text-[10px] text-rose-600">
                                        {translate("Core Banking Rule:")}{' '}<em>{translate("Repayment funds must be available in the client's main deposit account to execute the deduction.")}</em>
                                    </p>
                                </div>
                            )}

                            {/* Success Preview & Waterfall Breakdown */}
                            {hasAccount && hasEnoughBalance && (
                                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-2.5">
                                    <div className="flex items-center justify-between font-bold text-emerald-800">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span>{translate("Waterfall Deduction Preview")}</span>
                                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${willFullyPayInstallment ? "bg-emerald-200 text-emerald-900" : "bg-amber-200 text-amber-900"}`}>
                                                {willFullyPayInstallment ? `Installment #${nextPendingLine?.installment_number || 1} Fully Cleared` : translate("Partial Principal Payment")}
                                            </span>
                                        </div>
                                        <span className="text-[11px] px-2 py-0.5 bg-emerald-200/80 rounded-full font-semibold">
                                            {translate("Main Bal:")}{' '}{formatMoney(availBalance)} {selectedLoan?.currency_code}
                                        </span>
                                    </div>

                                    {/* Configured Product Payment Flow Indicator */}
                                    <div className="px-2.5 py-1.5 bg-paper-2/95 rounded-lg border border-emerald-300 flex items-center justify-between text-[11px]">
                                        <span className="text-amber-800 font-bold flex items-center gap-1">
                                            <span> {translate("Configured Payment Flow:")}</span>
                                        </span>
                                        <span className="font-extrabold text-indigo-950 font-mono text-[10px] bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                                            {translate(getPaymentFlowLabel(flowCode))}
                                        </span>
                                    </div>

                                    <div className={`grid ${simPenPaid > 0 || totalOutstandingPenalties > 0 ? "grid-cols-4" : "grid-cols-3"} gap-2 text-[11px] pt-0.5`}>
                                        {(simPenPaid > 0 || totalOutstandingPenalties > 0) && (
                                            <div className="bg-paper-2/90 p-2 rounded-lg border border-amber-300">
                                                <span className="text-amber-800 font-bold block text-[10px]">{translate("1. Penalties Paid")}</span>
                                                <strong className="text-rose-700 font-bold">{formatMoney(simPenPaid)} {selectedLoan?.currency_code}</strong>
                                                <span className="text-[10px] text-muted block pt-0.5">
                                                    {translate("Rem Pen:")}{' '}{formatMoney(previewRemPenalties)}
                                                </span>
                                            </div>
                                        )}
                                        <div className="bg-paper-2/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-muted block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? translate("2. Interest Settled") : translate("1. Interest Settled")}
                                            </span>
                                            {waiveInt ? (
                                                <strong className="text-emerald-700 font-bold">0.00 {selectedLoan?.currency_code} <span className="text-[10px] text-emerald-600 font-normal">{translate("(Waived)")}</span></strong>
                                            ) : (
                                                <strong className="text-accent font-bold">{formatMoney(simIntPaid)} {selectedLoan?.currency_code}</strong>
                                            )}
                                            <span className="text-[10px] text-muted block pt-0.5">
                                                {waiveInt ? translate("Zero interest charged") : `Rem Int: ${formatMoney(previewRemInterest)}`}
                                            </span>
                                        </div>
                                        <div className="bg-paper-2/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-muted block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? translate("3. Principal Amortized") : translate("2. Principal Amortized")}
                                            </span>
                                            <strong className="text-emerald-700 font-bold">{formatMoney(simPrincPaid)} {selectedLoan?.currency_code}</strong>
                                            <span className="text-[10px] text-teal-600 font-semibold block pt-0.5">
                                                {waiveInt ? translate("100% applied to balance") : translate("Applied to principal")}
                                            </span>
                                        </div>
                                        <div className="bg-paper-2/90 p-2 rounded-lg border border-emerald-200">
                                            <span className="text-muted block text-[10px]">
                                                {simPenPaid > 0 || totalOutstandingPenalties > 0 ? translate("4. New Balance") : translate("3. New Balance")}
                                            </span>
                                            <strong className="text-ink font-extrabold">{formatMoney(previewRemPrincipal)} {selectedLoan?.currency_code}</strong>
                                            <span className="text-[10px] text-emerald-600 font-semibold block pt-0.5">
                                                {previewRemPrincipal === 0 ? translate(" Loan Fully Cleared") : translate("Active Balance")}
                                            </span>
                                        </div>
                                    </div>
                                    <p className="text-[10px] text-emerald-700 pt-0.5">
                                        <strong>{formatMoney(repayAmt)} {selectedLoan?.currency_code}</strong> {translate("will be debited from client main account")}{' '}<em>{selectedAcc?.account_number}</em> {translate("and credited to loan account")}{' '}<em>{selectedLoan?.loan_number}</em> {translate("according to the waterfall sequence.")}</p>
                                </div>
                            )}

                            <Field label={translate("Client Main Deposit Account (Deduction Source)")}>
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
                                                {a.account_number} ({a.account_type_code || "CASA"}, {a.currency_code}{translate(") • Avail:")}{' '}{formatMoney(bal)} {a.currency_code} {isLow ? translate("Insufficient") : translate("Funded")}
                                            </option>
                                        );
                                    })}
                                    {borrowerCasaAccounts.length === 0 && (
                                        <option value="">{translate("No Active CASA Account Found for Borrower")}</option>
                                    )}
                                </Select>
                            </Field>

                            <Field label={translate("Repayment Amount")}>
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={repayForm.amount}
                                    onChange={(e) => setRepayForm({ ...repayForm, amount: Number(e.target.value) })}
                                />
                            </Field>

                            <div className="grid grid-cols-2 gap-3">
                                <Field label={translate("Payment Channel")}>
                                    <Select
                                        value={repayForm.channel_code}
                                        onChange={(e) => setRepayForm({ ...repayForm, channel_code: e.target.value })}
                                    >
                                        <option value="TRANSFER">{translate("TRANSFER (Account Debit)")}</option>
                                        <option value="TELLER">{translate("TELLER (Cash Vault Deposit & Deduct)")}</option>
                                        <option value="MOBILE_MONEY">{translate("MOBILE MONEY")}</option>
                                    </Select>
                                </Field>

                                <Field label={translate("Currency")}>
                                    <Input disabled value={selectedLoan?.currency_code || "RWF"} />
                                </Field>
                            </div>

                            <Field label={translate("Transaction Reference / Notes")}>
                                <Input
                                    value={repayForm.notes}
                                    onChange={(e) => setRepayForm({ ...repayForm, notes: e.target.value })}
                                />
                            </Field>

                            <div className="pt-3 border-t flex justify-end gap-2.5">
                                <Button variant="ghost" onClick={() => setShowRepayModal(false)}>
                                    {translate("Cancel")}</Button>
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
                                    className={(!hasAccount || !hasEnoughBalance) ? "bg-slate-300 text-muted cursor-not-allowed" : "bg-accent hover:bg-accent-hover text-white font-semibold"}
                                >
                                    {repayMutation.isPending ? translate("Deducting & Liquidating Waterfall...") : translate("Confirm Repayment")}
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
                title={`Amortization Schedule, ${selectedLoan?.loan_number || ""}`}
                onClose={() => setShowScheduleModal(false)}
            >
                <div className="space-y-4">
                    {scheduleLoading ? (
                        <Spinner label={translate("Loading schedule...")} />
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
                                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-paper-3/80 border border-rule rounded-xl">
                                            <div className="flex items-center gap-2">
                                                <span className="text-xs font-semibold text-ink-2">{translate("Amortization Method:")}</span>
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
                                                    className="text-xs py-1 px-2.5 bg-paper-2 border border-rule-2 text-ink-2 hover:bg-paper-3 font-medium flex items-center gap-1.5 shadow-2xs"
                                                    title={translate("Download loan amortization schedule as branded CSV spreadsheet with institution logo")}
                                                >
                                                     {translate("Download CSV")}</Button>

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
                                                                    .meta-item strong { display: block; font-size: 9px; text-transform: ; color: #64748b; margin-bottom: 2px; }
                                                                    .kpi-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 14px; }
                                                                    .kpi-box { background: #f1f5f9; border-radius: 6px; padding: 8px 10px; text-align: center; border: 1px solid #e2e8f0; }
                                                                    .kpi-box .lbl { font-size: 9px; text-transform: ; color: #64748b; font-weight: 600; }
                                                                    .kpi-box .val { font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 3px; font-family: monospace; }
                                                                    table { width: 100%; border-collapse: collapse; font-size: 10px; }
                                                                    th { background: #f1f5f9; padding: 6px 5px; text-transform: ; font-size: 9px; border-bottom: 2px solid #cbd5e1; font-weight: 700; color: #334155; }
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
                                                                    <button onclick="window.print()">Print / Save as PDF</button>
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
                                                    className="text-xs py-1 px-2.5 bg-indigo-50 border border-indigo-200 text-accent hover:bg-indigo-100 font-medium flex items-center gap-1.5 shadow-2xs"
                                                    title={translate("Open official printable loan amortization schedule statement")}
                                                >{translate("Print / PDF Document")}</Button>

                                                <div className="flex items-center gap-1.5 bg-paper-2 p-1 rounded-lg border border-rule shadow-2xs">
                                                    <select
                                                        value={recalcMethod || selectedLoan?.interest_method_code || "DECLINING_BALANCE"}
                                                        onChange={(e) => setRecalcMethod(e.target.value)}
                                                        className="text-xs py-1 px-2 border-0 bg-transparent text-ink-2 font-semibold focus:ring-0 cursor-pointer"
                                                        title={translate("Select interest calculation method to recalculate schedule")}
                                                    >
                                                        {LOAN_INTEREST_METHOD_OPTIONS.map((m) => (
                                                            <option key={m.code} value={m.code}>{translate(m.label)}</option>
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
                                                        className="text-xs py-1 px-2.5 bg-accent hover:bg-accent-hover text-white font-medium flex items-center gap-1 shadow-xs"
                                                    >{translate("Recalculate Schedule")}</Button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Active Cycle Daily Accrual Banner */}
                                        {scheduleData.accrual_summary && (
                                            <div className="p-3.5 bg-chrome text-white rounded-xl shadow-xs space-y-2 border border-indigo-800/40">
                                                <div className="flex items-center justify-between text-xs border-b border-indigo-800/50 pb-2">
                                                    <div className="flex items-center gap-2">
                                                        <div>
                                                            <p className="font-bold text-white text-xs">
                                                                {translate("Active Cycle #")}{scheduleData.accrual_summary.current_cycle_installment} {translate("Daily Linear Accrual")}</p>
                                                            <p className="text-[10px] text-slate-300">
                                                                {scheduleData.accrual_summary.days_elapsed} {translate("of")}{' '}{scheduleData.accrual_summary.days_in_cycle} {translate("days elapsed (")}{scheduleData.accrual_summary.cycle_start_date} → {scheduleData.accrual_summary.cycle_due_date})
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-[10px] text-indigo-300 block">{translate("Payable Dues If Settled Today")}</span>
                                                        <span className="font-extrabold text-emerald-400 text-sm">
                                                            {formatMoney(scheduleData.accrual_summary.total_payable_today)} {selectedLoan?.currency_code}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1">
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-muted block">{translate("Daily Accrual Increment")}</span>
                                                        <span className="font-bold text-indigo-300">{formatMoney(scheduleData.accrual_summary.daily_accrual_rate)}{translate("/day")}</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-muted block">{translate("Accrued Interest (Past")}{' '}{scheduleData.accrual_summary.days_elapsed} {translate("Days)")}</span>
                                                        <span className="font-bold text-amber-300">{formatMoney(scheduleData.accrual_summary.accrued_interest_to_date)}</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-muted block">{translate("Full Month Scheduled Interest")}</span>
                                                        <span className="font-semibold text-slate-300">{formatMoney(scheduleData.accrual_summary.expected_monthly_interest)}</span>
                                                    </div>
                                                    <div className="p-2 bg-slate-800/60 rounded-lg border border-slate-700/60">
                                                        <span className="text-[10px] text-muted block">{translate("Remaining Principal Due")}</span>
                                                        <span className="font-bold text-emerald-300">{formatMoney(scheduleData.accrual_summary.principal_payable_today)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs bg-paper-3 p-3 rounded-xl border border-rule">
                                            <div>
                                                <span className="text-[10px] text-muted block  font-semibold">{translate("Tenor")}</span>
                                                <span className="font-bold text-ink">{scheduleData.total_installments} {translate("Months")}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-muted block  font-semibold">{translate("Principal Sum")}</span>
                                                <span className="font-bold text-emerald-700">{formatMoney(selectedLoan?.principal_amount)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-muted block  font-semibold">{translate("Total Interest (")}{formatRate(selectedLoan?.interest_rate)})</span>
                                                <span className="font-bold text-accent">{formatMoney(totalExpectedInterest)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-muted block  font-semibold">{translate("Total Penalties")}</span>
                                                <span className="font-bold text-rose-700">{formatMoney(totalExpectedPenalties)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-muted block  font-semibold">{translate("Total Repayable")}</span>
                                                <span className="font-extrabold text-ink">{formatMoney(totalRepayable)} {selectedLoan?.currency_code}</span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-emerald-50/60 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/80">
                                            <div>
                                                <span className="text-[10px] text-emerald-800 dark:text-emerald-300 block font-semibold">{translate("Principal Recovered")}</span>
                                                <span className="font-bold text-emerald-700 dark:text-emerald-300">{formatMoney(totalPrincPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-indigo-800 dark:text-indigo-300 block font-semibold">{translate("Interest Collected")}</span>
                                                <span className="font-bold text-accent">{formatMoney(totalIntPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-rose-800 dark:text-rose-300 block font-semibold">{translate("Penalties Paid")}</span>
                                                <span className="font-bold text-rose-700 dark:text-rose-300">{formatMoney(totalPenPaid)} {selectedLoan?.currency_code}</span>
                                            </div>
                                            <div>
                                                <span className="text-[10px] text-ink-2 block font-semibold">{translate("Outstanding Principal")}</span>
                                                <span className="font-extrabold text-ink">{formatMoney(selectedLoan?.outstanding_principal ?? (totalScheduledPrincipal - totalPrincPaid))} {selectedLoan?.currency_code}</span>
                                            </div>
                                        </div>

                                        <div className="overflow-x-auto border border-rule rounded-xl">
                                            <table className="w-full min-w-max text-left text-xs">
                                                <thead className="bg-paper-3 text-ink-2 font-semibold border-b">
                                                    <tr>
                                                        <th className="p-2.5 text-center whitespace-nowrap">#</th>
                                                        <th className="p-2.5 whitespace-nowrap">{translate("Due Date")}</th>
                                                        <th className="p-2.5 text-center text-rose-700 dark:text-rose-400 whitespace-nowrap">{translate("Days Overdue")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Principal Balance")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Principal Due")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Interest Due")}</th>
                                                        <th className="p-2.5 text-right text-rose-700 dark:text-rose-400 whitespace-nowrap">{translate("Penalties")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Total Due")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Principal Paid")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Interest Paid")}</th>
                                                        <th className="p-2.5 text-right text-rose-700 dark:text-rose-400 whitespace-nowrap">{translate("Penalty Paid")}</th>
                                                        <th className="p-2.5 text-right whitespace-nowrap">{translate("Total Paid")}</th>
                                                        <th className="p-2.5 text-center whitespace-nowrap">{translate("Status")}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-rule">
                                                    {enrichedLines.map((line) => {
                                                        const dpd = Number(line.days_past_due || 0);
                                                        const pDue = Number(line.penalty_due || 0);
                                                        const pPaid = Number(line.penalty_paid || 0);
                                                        const totalDue = Number(line.principal_due) + Number(line.interest_due) + Number(line.fees_due || 0) + pDue;
                                                        const totalPaid = Number(line.principal_paid) + Number(line.interest_paid) + Number(line.fees_paid || 0) + pPaid;
                                                        const isLineOverdue = dpd > 0 && line.status_code !== "PAID";
                                                        return (
                                                            <React.Fragment key={line.id}>
                                                                <tr className={`hover:bg-paper-3/80 ${isLineOverdue ? "bg-rose-50/30 dark:bg-rose-950/20" : ""}`}>
                                                                    <td className="p-2.5 text-center font-bold text-ink-2">
                                                                        <button
                                                                            type="button"
                                                                            className="inline-flex items-center gap-1 hover:text-accent"
                                                                            aria-label={`${translate("Toggle payment details for installment")} ${line.installment_number}`}
                                                                            aria-expanded={expandedScheduleLineId === line.id}
                                                                            onClick={() => setExpandedScheduleLineId(
                                                                                expandedScheduleLineId === line.id ? null : line.id
                                                                            )}
                                                                        >
                                                                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expandedScheduleLineId === line.id ? "rotate-180" : ""}`} />
                                                                            {line.installment_number}
                                                                        </button>
                                                                    </td>
                                                                    <td className="p-2.5 font-medium text-ink whitespace-nowrap">{line.due_date}</td>
                                                                    <td className="p-2.5 text-center">
                                                                        {isLineOverdue ? (
                                                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 shadow-2xs">
                                                                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                                                                {dpd}{translate("d overdue")}</span>
                                                                        ) : (
                                                                            <span className="text-muted font-mono text-[11px]">—</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="p-2.5 text-right font-mono text-ink-2">{formatMoney(line.balBefore)}</td>
                                                                    <td className="p-2.5 text-right font-semibold text-ink">{formatMoney(line.principal_due)}</td>
                                                                    <td className="p-2.5 text-right text-accent font-medium">{formatMoney(line.interest_due)}</td>
                                                                    <td className="p-2.5 text-right font-semibold text-rose-600 dark:text-rose-400">
                                                                        {pDue > 0 ? (
                                                                            <span className="inline-flex items-center gap-1 font-bold text-rose-700 dark:text-rose-400">
                                                                                {formatMoney(pDue)}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-muted">0.00</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="p-2.5 text-right font-extrabold text-ink">{formatMoney(totalDue)}</td>
                                                                    <td className="p-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">{formatMoney(line.principal_paid)}</td>
                                                                    <td className="p-2.5 text-right font-medium text-accent">{formatMoney(line.interest_paid)}</td>
                                                                    <td className="p-2.5 text-right font-medium text-rose-600 dark:text-rose-400">{formatMoney(pPaid)}</td>
                                                                    <td className="p-2.5 text-right font-bold text-blue-700 dark:text-blue-400">{formatMoney(totalPaid)}</td>
                                                                    <td className="p-2.5 text-center whitespace-nowrap">
                                                                        <Badge color={isLineOverdue ? "red" : getStatusColor(line.status_code)}>
                                                                            {isLineOverdue ? translate("OVERDUE") : line.status_code}
                                                                        </Badge>
                                                                    </td>
                                                                </tr>
                                                                {expandedScheduleLineId === line.id && (
                                                                    <tr className="bg-paper-3/60">
                                                                        <td colSpan={13} className="p-3">
                                                                            {line.payments?.length ? (
                                                                                <div className="space-y-2">
                                                                                    {line.payments.map((payment, paymentIndex) => (
                                                                                        <div key={payment.repayment_id} className="rounded-lg border border-rule bg-paper-2 p-3 space-y-2">
                                                                                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                                                                <strong className="text-ink">
                                                                                                    {translate("Payment")} {paymentIndex + 1}
                                                                                                </strong>
                                                                                                <span className="text-ink-2">
                                                                                                    {translate("Payment total:")} {formatMoney(payment.payment_amount)} {payment.currency_code}
                                                                                                    {" · "}
                                                                                                    {translate("Applied to installment:")} {formatMoney(payment.applied_amount)} {payment.currency_code}
                                                                                                </span>
                                                                                            </div>
                                                                                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted">
                                                                                                <span>{translate("Value date:")} {payment.value_date}</span>
                                                                                                {payment.paid_at && <span>{translate("Paid at:")} {new Date(payment.paid_at).toLocaleString()}</span>}
                                                                                                {payment.channel_code && <span>{translate("Channel:")} {payment.channel_code}</span>}
                                                                                                <span title={payment.repayment_id}>{translate("Repayment ID:")} {payment.repayment_id.slice(0, 12)}</span>
                                                                                            </div>
                                                                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                                                                                <span>{translate("Principal:")} <strong className="text-emerald-700 dark:text-emerald-400">{formatMoney(payment.principal_paid)}</strong></span>
                                                                                                <span>{translate("Interest:")} <strong className="text-accent">{formatMoney(payment.interest_paid)}</strong></span>
                                                                                                <span>{translate("Fees:")} <strong className="text-ink">{formatMoney(payment.fees_paid)}</strong></span>
                                                                                                <span>{translate("Penalty:")} <strong className="text-rose-700 dark:text-rose-400">{formatMoney(payment.penalty_paid)}</strong></span>
                                                                                            </div>
                                                                                            {payment.notes && (
                                                                                                <p className="text-[11px] text-muted">{payment.notes}</p>
                                                                                            )}
                                                                                            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[10px] font-mono text-muted">
                                                                                                <span title={payment.source_debit_transaction_id || undefined}>
                                                                                                    {translate("Account debit:")} {payment.source_debit_reference || payment.source_debit_transaction_id?.slice(0, 12) || translate("Not linked")}
                                                                                                    {payment.source_debit_status ? ` · ${payment.source_debit_status}` : ""}
                                                                                                </span>
                                                                                                <span title={payment.loan_credit_transaction_id || undefined}>
                                                                                                    {translate("Loan credit:")} {payment.loan_credit_reference || payment.loan_credit_transaction_id?.slice(0, 12) || translate("Not linked")}
                                                                                                    {payment.loan_credit_status ? ` · ${payment.loan_credit_status}` : ""}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            ) : (
                                                                                <p className="text-xs text-muted">{translate("No repayment allocation records are linked to this installment.")}</p>
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                )}
                                                            </React.Fragment>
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
            {showRepaymentCorrectionsModal && selectedLoan && (
                <LoanRepaymentCorrectionsModal
                    loan={selectedLoan}
                    canRequest={canRequestRepaymentCorrection}
                    canApprove={canApproveRepaymentCorrection}
                    onClose={() => setShowRepaymentCorrectionsModal(false)}
                />
            )}
        </div>
    );
};
