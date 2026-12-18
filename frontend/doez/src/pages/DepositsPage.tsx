import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { SavingsAPI } from "../api/savings";
import { AccountAPI } from "../api/accounts";
import { TellerAPI } from "../api/teller";
import { ClientAPI } from "../api/clients";
import { GLAPI } from "../api/gl";
import { InstitutionAPI } from "../api/institution";
import { CurrencyAPI } from "../api/currencies";
import { formatErrorMessage } from "../api/client";
import { useAuth, useBalancePrivacy } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import {
    DEPOSIT_PRODUCT_TYPE_OPTIONS,
    FIXED_DEPOSIT_STATUS_OPTIONS,
    MATURITY_INSTRUCTION_OPTIONS,
    INTEREST_COMPOUNDING_FREQUENCY_OPTIONS,
    INTEREST_METHOD_OPTIONS,
    getDepositProductTypeLabel,
    getFixedDepositStatusLabel,
    getMaturityInstructionLabel,
} from "../constants/cbsLookups";
import type {
    FixedDeposit,
    DepositProduct,
    ChartOfAccount,
    FixedDepositBookingPayload,
    FixedDepositWithdrawPayload,
    FixedDepositRolloverPayload,
    AccountProduct,
    AccountOpenPayload,
} from "../api/type";
import { useLanguage } from "../context";

export const DepositsPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const qc = useQueryClient();
    const { user } = useAuth();
    const { formatBalance } = useBalancePrivacy();
    const { hasPermission, isAdmin, checkFinancialOperationAllowed, canOpenSavingsAccount, canInternalTransfer } = usePermissions();

    const canCreateProduct = isAdmin || hasPermission("DEPOSIT_PRODUCT_CREATE") || hasPermission("ACCOUNT_ACCOUNTPRODUCT_CREATE");
    const canEditProduct = isAdmin || hasPermission("DEPOSIT_PRODUCT_UPDATE") || hasPermission("DEPOSIT_PRODUCT_CREATE") || hasPermission("ACCOUNT_ACCOUNTPRODUCT_UPDATE") || hasPermission("ACCOUNT_ACCOUNTPRODUCT_CREATE");
    const canBookDeposit = isAdmin || hasPermission("DEPOSIT_CONTRACT_CREATE") || hasPermission("ACCOUNT_ACCOUNT_CREATE");
    const canOpenSavings = canOpenSavingsAccount;
    const canManageDeposit = isAdmin || hasPermission("DEPOSIT_CONTRACT_UPDATE") || hasPermission("DEPOSIT_CONTRACT_CLOSE");

    const [activeTab, setActiveTab] = useState<"savings" | "contracts" | "products">("savings");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Fetch operating branches
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", selectedInstId],
        queryFn: () => InstitutionAPI.listBranches(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch clients
    const { data: clients = [] } = useQuery({
        queryKey: ["clients", selectedInstId],
        queryFn: () => ClientAPI.list({ institution_id: selectedInstId, limit: 500 }),
        enabled: !!selectedInstId,
    });

    // Fetch currencies
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: CurrencyAPI.list,
    });

    // Fetch accounts (for savings listing, source accounts, and payout accounts)
    const { data: allAccounts = [] } = useQuery({
        queryKey: ["accounts", selectedInstId],
        queryFn: () => AccountAPI.list({ institution_id: selectedInstId, limit: 500 }),
        enabled: !!selectedInstId,
    });

    // Fetch live teller till balance
    const { data: myTill } = useQuery({
        queryKey: ["my-till", user?.id],
        queryFn: () => TellerAPI.getMyTill(),
        enabled: !!user?.id,
    });

    // Fetch deposit products catalogue
    const { data: products = [], isLoading: productsLoading } = useQuery({
        queryKey: ["deposit-products", selectedInstId],
        queryFn: () => SavingsAPI.listProducts({ institution_id: selectedInstId }),
        enabled: !!selectedInstId,
    });

    // Fetch account products templates
    const { data: accountProducts = [] } = useQuery({
        queryKey: ["account-products", selectedInstId],
        queryFn: () => AccountAPI.listProducts(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch GL Accounts (for control account mapping)
    const { data: glAccounts = [] } = useQuery({
        queryKey: ["gl-accounts", selectedInstId],
        queryFn: () => GLAPI.listAccounts({ institution_id: selectedInstId, is_active: true }),
        enabled: !!selectedInstId,
    });

    // Filter states
    const [selectedStatus, setSelectedStatus] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Fetch Fixed Deposits
    const { data: fixedDeposits = [], isLoading: contractsLoading } = useQuery({
        queryKey: ["fixed-deposits", selectedInstId, selectedStatus],
        queryFn: () =>
            SavingsAPI.listFixedDeposits({
                institution_id: selectedInstId,
                status_code: selectedStatus || undefined,
            }),
        enabled: !!selectedInstId,
    });

    // Lookup Maps
    const clientMap = useMemo(() => {
        const map = new Map<string, string>();
        clients.forEach((c) => {
            const name = c.client_type_code === "CORP"
                ? c.f_name
                : `${c.f_name} ${c.l_name || ""}`.trim();
            map.set(c.id, `${name} (${c.client_number})`);
        });
        return map;
    }, [clients]);

    const productMap = useMemo(() => {
        const map = new Map<string, DepositProduct>();
        products.forEach((p) => map.set(p.id, p));
        return map;
    }, [products]);

    // Unified savings product list for opening savings accounts
    const savingsProductList = useMemo(() => {
        const list: Array<{
            id: string;
            code: string;
            name: string;
            interest_rate: number | string;
            minimum_balance: number | string;
            compounding_frequency_code?: string;
            currency_code?: string;
            source: "account" | "deposit";
        }> = [];

        // 1. Account products configured for SAVINGS
        accountProducts
            .filter((p) => p.account_type_code === "SAVINGS" || p.is_active)
            .forEach((p) => {
                list.push({
                    id: p.id,
                    code: p.code,
                    name: p.name,
                    interest_rate: p.interest_rate || "0",
                    minimum_balance: p.minimum_balance || "0",
                    compounding_frequency_code: "MONTHLY",
                    currency_code: p.currency_code || undefined,
                    source: "account",
                });
            });

        // 2. Deposit products from savings catalogue
        products.forEach((p) => {
            if (!list.some((existing) => existing.code === p.code)) {
                list.push({
                    id: p.id,
                    code: p.code,
                    name: p.name,
                    interest_rate: p.interest_rate,
                    minimum_balance: p.minimum_balance || "0",
                    compounding_frequency_code: p.compounding_frequency_code || "MONTHLY",
                    currency_code: p.currency_code,
                    source: "deposit",
                });
            }
        });

        return list;
    }, [accountProducts, products]);

    // Savings accounts filtered from all accounts
    const savingsAccounts = useMemo(() => {
        return allAccounts.filter((a) => (a.account_type_code || "").toUpperCase() === "SAVINGS");
    }, [allAccounts]);

    const filteredSavingsAccounts = useMemo(() => {
        return savingsAccounts.filter((acc) => {
            if (selectedStatus && acc.status_code !== selectedStatus) return false;
            if (!searchQuery.trim()) return true;
            const q = searchQuery.toLowerCase();
            const num = acc.account_number.toLowerCase();
            const holderClientId = acc.holders?.[0]?.client_id || (acc as any).primary_client_id;
            const clientName = (clientMap.get(holderClientId) || "").toLowerCase();
            return num.includes(q) || clientName.includes(q);
        });
    }, [savingsAccounts, selectedStatus, searchQuery, clientMap]);

    const kpiTotalSavingsPrincipal = useMemo(() => {
        return savingsAccounts.reduce((sum, a) => sum + Number(a.balance?.ledger_balance || 0), 0);
    }, [savingsAccounts]);

    // Filter contracts
    const filteredContracts = useMemo(() => {
        if (!searchQuery.trim()) return fixedDeposits;
        const q = searchQuery.toLowerCase();
        return fixedDeposits.filter((fd) => {
            const cert = fd.certificate_number.toLowerCase();
            const clientName = (clientMap.get(fd.client_id) || "").toLowerCase();
            return cert.includes(q) || clientName.includes(q);
        });
    }, [fixedDeposits, searchQuery, clientMap]);

    // Metrics
    const kpiTotal = fixedDeposits.length;
    const kpiActive = fixedDeposits.filter((f) => f.status_code === "ACTIVE").length;
    const kpiMatured = fixedDeposits.filter((f) => f.status_code === "MATURED" || f.status_code === "PENDING_RENEWAL").length;
    const kpiTotalPrincipal = fixedDeposits
        .filter((f) => f.status_code === "ACTIVE" || f.status_code === "MATURED")
        .reduce((sum, f) => sum + Number(f.principal_amount || 0), 0);
    const kpiTotalAccrued = fixedDeposits
        .filter((f) => f.status_code === "ACTIVE" || f.status_code === "MATURED")
        .reduce((sum, f) => sum + Number(f.accrued_interest || 0), 0);

    // --- Modal States ---
    const [openSavingsModal, setOpenSavingsModal] = useState(false);
    const [openBookModal, setOpenBookModal] = useState(false);
    const [openProductModal, setOpenProductModal] = useState(false);
    const [openLiquidateModal, setOpenLiquidateModal] = useState(false);
    const [openRolloverModal, setOpenRolloverModal] = useState(false);
    const [selectedContract, setSelectedContract] = useState<FixedDeposit | null>(null);

    const [formError, setFormError] = useState<string | null>(null);

    // Savings Account Form State (Modeled after Loan Booking form)
    const [savingsForm, setSavingsForm] = useState<{
        institution_id: string;
        primary_client_id: string;
        account_product_id: string;
        currency_code: string;
        branch_id: string;
        account_number: string;
        initial_deposit: string;
        funding_method: "CASH" | "TRANSFER";
        drawer_id: string;
        source_account_id: string;
        notes: string;
    }>({
        institution_id: selectedInstId,
        primary_client_id: "",
        account_product_id: "",
        currency_code: "RWF",
        branch_id: "",
        account_number: "",
        initial_deposit: "50000",
        funding_method: "CASH",
        drawer_id: "",
        source_account_id: "",
        notes: "Savings Account opened via Core Onboarding",
    });

    // Booking Form
    const [bookForm, setBookForm] = useState<FixedDepositBookingPayload>({
        institution_id: selectedInstId,
        client_id: "",
        source_account_id: "",
        deposit_product_id: "",
        principal_amount: "100000",
        term_months: 12,
        interest_rate: "8.5",
        start_date: new Date().toISOString().split("T")[0],
        maturity_instruction_code: "CREDIT_TO_ACCOUNT",
        auto_renew: false,
    });

    // Product Form
    const [productForm, setProductForm] = useState<Partial<DepositProduct>>({
        institution_id: selectedInstId,
        code: "",
        name: "",
        description: "",
        product_type_code: "FIXED_DEPOSIT",
        currency_code: "RWF",
        interest_rate: "8.0",
        interest_method_code: "SIMPLE",
        compounding_frequency_code: "MONTHLY",
        minimum_balance: "10000",
        minimum_opening_amount: "50000",
        default_term_months: 12,
        early_withdrawal_allowed: true,
        early_withdrawal_penalty_rate: "2.0",
        auto_renew: false,
        is_active: true,
    });

    // Liquidation Form
    const [liquidateForm, setLiquidateForm] = useState<FixedDepositWithdrawPayload>({
        payout_account_id: "",
        penalty_rate_override: undefined,
        notes: "",
    });

    // Rollover Form
    const [rolloverForm, setRolloverForm] = useState<FixedDepositRolloverPayload>({
        new_term_months: 12,
        new_interest_rate: undefined,
        add_accrued_interest: true,
        auto_renew: false,
    });

    // --- Mutations ---
    const bookMut = useMutation({
        mutationFn: (payload: FixedDepositBookingPayload) => {
            const check = checkFinancialOperationAllowed("book fixed deposit contracts");
            if (!check.allowed) {
                setFormError(check.message);
                throw new Error(check.message);
            }
            if (!payload.deposit_product_id || products.length === 0) {
                const msg = "Cannot book deposit contract: No deposit product selected or configured. Please create a deposit product first.";
                setFormError(msg);
                throw new Error(msg);
            }
            return SavingsAPI.openFixedDeposit(payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["fixed-deposits"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenBookModal(false);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const createProductMut = useMutation({
        mutationFn: (payload: Partial<DepositProduct>) => SavingsAPI.createProduct(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["deposit-products"] });
            setOpenProductModal(false);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    // --- Edit Product State & Mutations ---
    const [editingProduct, setEditingProduct] = useState<DepositProduct | null>(null);
    const [openEditProductModal, setOpenEditProductModal] = useState(false);
    const [editProductForm, setEditProductForm] = useState<Partial<DepositProduct>>({});

    const [editingAccountProduct, setEditingAccountProduct] = useState<AccountProduct | null>(null);
    const [openEditAccountProductModal, setOpenEditAccountProductModal] = useState(false);
    const [editAccountProductForm, setEditAccountProductForm] = useState<Partial<AccountProduct>>({});

    const updateProductMut = useMutation({
        mutationFn: ({ productId, payload }: { productId: string; payload: Partial<DepositProduct> }) =>
            SavingsAPI.updateProduct(productId, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["deposit-products"] });
            setOpenEditProductModal(false);
            setEditingProduct(null);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const updateAccountProductMut = useMutation({
        mutationFn: ({ productId, payload }: { productId: string; payload: Partial<AccountProduct> }) =>
            AccountAPI.updateProduct(productId, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account-products"] });
            setOpenEditAccountProductModal(false);
            setEditingAccountProduct(null);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const handleOpenEditProduct = (prod: DepositProduct) => {
        setEditingProduct(prod);
        setEditProductForm({
            name: prod.name,
            description: prod.description || "",
            product_type_code: prod.product_type_code,
            currency_code: prod.currency_code,
            interest_rate: String(prod.interest_rate),
            interest_method_code: prod.interest_method_code || "SIMPLE",
            compounding_frequency_code: prod.compounding_frequency_code || "MONTHLY",
            minimum_balance: String(prod.minimum_balance || 0),
            minimum_opening_amount: String(prod.minimum_opening_amount || 0),
            default_term_months: prod.default_term_months || 12,
            early_withdrawal_allowed: prod.early_withdrawal_allowed ?? true,
            early_withdrawal_penalty_rate: prod.early_withdrawal_penalty_rate ? String(prod.early_withdrawal_penalty_rate) : "0",
            auto_renew: prod.auto_renew ?? false,
            gl_liability_account_id: prod.gl_liability_account_id || "",
            is_active: prod.is_active ?? true,
        });
        setFormError(null);
        setOpenEditProductModal(true);
    };

    const handleOpenEditAccountProduct = (prod: AccountProduct) => {
        setEditingAccountProduct(prod);
        setEditAccountProductForm({
            name: prod.name,
            description: prod.description || "",
            gl_account_id: prod.gl_account_id || "",
            currency_code: prod.currency_code || "RWF",
            interest_rate: String(prod.interest_rate || 0),
            minimum_balance: String(prod.minimum_balance || 0),
            overdraft_allowed: prod.overdraft_allowed ?? false,
            overdraft_limit: String(prod.overdraft_limit || 0),
            is_active: prod.is_active ?? true,
        });
        setFormError(null);
        setOpenEditAccountProductModal(true);
    };

    const accrueMut = useMutation({
        mutationFn: (fdId: string) => SavingsAPI.accrueInterest(fdId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["fixed-deposits"] });
        },
        onError: (e: any) => alert(formatErrorMessage(e)),
    });

    const liquidateMut = useMutation({
        mutationFn: ({ fdId, payload }: { fdId: string; payload: FixedDepositWithdrawPayload }) => {
            const check = checkFinancialOperationAllowed("liquidate fixed deposit contracts");
            if (!check.allowed) {
                setFormError(check.message);
                throw new Error(check.message);
            }
            return SavingsAPI.withdrawOrLiquidate(fdId, payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["fixed-deposits"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenLiquidateModal(false);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const rolloverMut = useMutation({
        mutationFn: ({ fdId, payload }: { fdId: string; payload: FixedDepositRolloverPayload }) => {
            const check = checkFinancialOperationAllowed("rollover fixed deposit contracts");
            if (!check.allowed) {
                setFormError(check.message);
                throw new Error(check.message);
            }
            return SavingsAPI.rollover(fdId, payload);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["fixed-deposits"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            setOpenRolloverModal(false);
            setFormError(null);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const openSavingsMut = useMutation({
        mutationFn: (payload: AccountOpenPayload) => {
            if (!canOpenSavings) {
                const msg = "Permission Denied: Staff account lacks permission to open savings accounts (requires ACCOUNT_SAVINGS_CREATE or ACCOUNT_SAVINGS_OPEN).";
                setFormError(msg);
                throw new Error(msg);
            }
            const check = checkFinancialOperationAllowed("open savings accounts");
            if (!check.allowed) {
                setFormError(check.message);
                throw new Error(check.message);
            }
            if (!payload.account_product_id) {
                const msg = "Cannot open savings account: No savings product selected. Please configure or select a savings product first.";
                setFormError(msg);
                throw new Error(msg);
            }
            return AccountAPI.open(payload);
        },
        onSuccess: (newAcc) => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            qc.invalidateQueries({ queryKey: ["my-till"] });
            qc.invalidateQueries({ queryKey: ["tellerDrawers"] });
            qc.invalidateQueries({ queryKey: ["tellerSessions"] });
            qc.invalidateQueries({ queryKey: ["tellerTransactions"] });
            qc.invalidateQueries({ queryKey: ["drawers"] });
            qc.invalidateQueries({ queryKey: ["sessions"] });
            qc.invalidateQueries({ queryKey: ["teller-transactions"] });
            setOpenSavingsModal(false);
            setFormError(null);
            alert(`Savings Account opened successfully!\nAccount Number: ${newAcc.account_number}`);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const handleOpenSavingsModal = () => {
        if (!canOpenSavings) {
            alert(translate("Permission Denied: Staff account lacks permission to open savings accounts (requires ACCOUNT_SAVINGS_CREATE or ACCOUNT_SAVINGS_OPEN)."));
            return;
        }
        if (savingsProductList.length === 0) {
            alert(translate("Cannot open savings account: No savings products configured. Please create an account/savings product first."));
            return;
        }
        const defaultProd = savingsProductList[0];
        setSavingsForm({
            institution_id: selectedInstId,
            primary_client_id: clients[0]?.id || "",
            account_product_id: defaultProd?.id || "",
            currency_code: defaultProd?.currency_code || institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
            branch_id: branches[0]?.id || "",
            account_number: "",
            initial_deposit: String(defaultProd?.minimum_balance && Number(defaultProd.minimum_balance) > 0 ? defaultProd.minimum_balance : "50000"),
            funding_method: "CASH",
            drawer_id: myTill?.drawer_id || "",
            source_account_id: "",
            notes: "Savings Account opened via CBS Passbook Onboarding",
        });
        setFormError(null);
        setOpenSavingsModal(true);
    };

    const handleSavingsProductChange = (prodId: string) => {
        const prod = savingsProductList.find((p) => p.id === prodId);
        if (prod) {
            setSavingsForm((prev) => ({
                ...prev,
                account_product_id: prod.id,
                currency_code: prod.currency_code || prev.currency_code,
                initial_deposit: Number(prev.initial_deposit) < Number(prod.minimum_balance || 0)
                    ? String(prod.minimum_balance)
                    : prev.initial_deposit,
            }));
        }
    };

    const handleClientChangeInSavings = (clientId: string) => {
        const clientAccs = allAccounts.filter((a) => {
            const matchesHolder = a.holders?.some((h) => h.client_id === clientId);
            const matchesProp = (a as any).primary_client_id === clientId || (a as any).client_id === clientId;
            return matchesHolder || matchesProp;
        });
        setSavingsForm((prev) => ({
            ...prev,
            primary_client_id: clientId,
            source_account_id: clientAccs[0]?.id || "",
        }));
    };

    const handleOpenBookModal = () => {
        if (products.length === 0) {
            alert(translate("Cannot book deposit contract: No deposit/savings products configured. Please create a deposit product first."));
            return;
        }
        const defaultProd = products.find((p) => p.product_type_code === "FIXED_DEPOSIT") || products[0];
        setBookForm({
            institution_id: selectedInstId,
            client_id: clients[0]?.id || "",
            source_account_id: "",
            deposit_product_id: defaultProd?.id || "",
            principal_amount: "500000",
            term_months: defaultProd?.default_term_months || 12,
            interest_rate: String(defaultProd?.interest_rate || "8.5"),
            start_date: new Date().toISOString().split("T")[0],
            maturity_instruction_code: "CREDIT_TO_ACCOUNT",
            auto_renew: false,
        });
        setFormError(null);
        setOpenBookModal(true);
    };

    const handleClientChangeInBooking = (clientId: string) => {
        const clientAccs = allAccounts.filter((a) => a.holders?.some((h) => h.client_id === clientId) || a.account_number.startsWith(clientId));
        setBookForm((prev) => ({
            ...prev,
            client_id: clientId,
            source_account_id: clientAccs[0]?.id || "",
        }));
    };

    const handleProductChangeInBooking = (prodId: string) => {
        const prod = productMap.get(prodId);
        if (prod) {
            setBookForm((prev) => ({
                ...prev,
                deposit_product_id: prod.id,
                interest_rate: String(prod.interest_rate),
                term_months: prod.default_term_months || prev.term_months,
            }));
        }
    };

    const renderStatusBadge = (status: string) => {
        switch (status) {
            case "ACTIVE":
                return <Badge color="green">{translate("Active")}</Badge>;
            case "MATURED":
                return <Badge color="yellow">{translate("Matured")}</Badge>;
            case "PENDING_RENEWAL":
                return <Badge color="yellow">{translate("Pending Renewal")}</Badge>;
            case "ROLLED_OVER":
                return <Badge color="indigo">{translate("Rolled Over")}</Badge>;
            case "PREMATURE_CLOSED":
                return <Badge color="red">{translate("Premature Closed")}</Badge>;
            case "CLOSED":
                return <Badge color="gray">{translate("Liquidated & Closed")}</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-paper-2 p-6 rounded-2xl border border-rule/90 shadow-sm">
                <div>
                    <div className="flex items-center gap-3">
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight text-ink">
                                {translate("Savings & Fixed Deposits")}</h1>
                            <p className="text-xs text-muted mt-0.5">
                                {translate("Term deposit certificates, interest accrual calculations, maturity liquidation & rollovers")}</p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {institutions.length > 1 && (
                        <div className="min-w-[200px]">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name} ({i.code || "INST"})
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    {canCreateProduct && (
                        <Button
                            onClick={() => {
                                setProductForm({
                                    institution_id: selectedInstId,
                                    code: "",
                                    name: "",
                                    description: "",
                                    product_type_code: "FIXED_DEPOSIT",
                                    currency_code: institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
                                    interest_rate: "8.0",
                                    interest_method_code: "SIMPLE",
                                    compounding_frequency_code: "MONTHLY",
                                    minimum_balance: "10000",
                                    minimum_opening_amount: "50000",
                                    default_term_months: 12,
                                    early_withdrawal_allowed: true,
                                    early_withdrawal_penalty_rate: "2.0",
                                    auto_renew: false,
                                    is_active: true,
                                });
                                setFormError(null);
                                setOpenProductModal(true);
                            }}
                            variant="ghost"
                        >
                            {translate("+ New Deposit Product")}</Button>
                    )}

                    {canOpenSavings && (
                        <Button
                            onClick={handleOpenSavingsModal}
                            disabled={savingsProductList.length === 0}
                            title={savingsProductList.length === 0 ? translate("Cannot open savings account: No savings products exist. Please create an account/savings product first.") : translate("")}
                            className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold ${
                                savingsProductList.length === 0
                                    ? "opacity-50 cursor-not-allowed bg-slate-300 text-muted shadow-none"
                                    : "bg-chrome hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25"
                            }`}
                        >
                            <span>{translate("Open Savings Account")}</span>
                        </Button>
                    )}

                    {canBookDeposit && (
                        <Button
                            onClick={handleOpenBookModal}
                            disabled={products.length === 0}
                            title={products.length === 0 ? translate("Cannot book deposit: No deposit products exist. Please create a deposit product first.") : translate("")}
                            className={`text-xs py-2 px-3.5 border-rule flex items-center gap-1.5 font-medium ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-paper-3 text-muted" : "text-ink-2 hover:bg-paper-3"}`}
                            variant="ghost"
                        >
                            <span>{translate("Book Fixed Deposit")}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* No Products Available Warning Banner */}
            {savingsProductList.length === 0 && !productsLoading && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2.5">
                        <div>
                            <p className="font-bold text-sm text-amber-950">{translate("No Deposit / Savings Products Configured")}</p>
                            <p className="text-amber-800 mt-0.5">
                                {translate("You cannot open savings accounts or book fixed deposits until at least one savings or deposit product is configured for this institution.")}</p>
                        </div>
                    </div>
                    {canCreateProduct && (
                        <Button
                            onClick={() => {
                                setProductForm({
                                    institution_id: selectedInstId,
                                    code: "",
                                    name: "",
                                    description: "",
                                    product_type_code: "FIXED_DEPOSIT",
                                    currency_code: institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
                                    interest_rate: "8.0",
                                    interest_method_code: "SIMPLE",
                                    compounding_frequency_code: "MONTHLY",
                                    minimum_balance: "10000",
                                    minimum_opening_amount: "50000",
                                    default_term_months: 12,
                                    early_withdrawal_allowed: true,
                                    early_withdrawal_penalty_rate: "2.0",
                                    auto_renew: false,
                                    is_active: true,
                                });
                                setFormError(null);
                                setOpenProductModal(true);
                            }}
                            className="bg-amber-600 hover:bg-amber-700 text-white text-xs py-1.5 px-3 font-semibold whitespace-nowrap shadow-sm"
                        >
                            {translate("+ Create Deposit Product")}</Button>
                    )}
                </div>
            )}

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="booking fixed deposit contracts or opening savings passbook accounts" />

            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 bg-paper-2 border border-rule/80 shadow-sm">
                    <p className="text-xs font-medium text-emerald-600 ">{translate("Total Savings Portfolio")}</p>
                    <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
                        {formatBalance(kpiTotalSavingsPrincipal, "RWF")}
                    </p>
                    <p className="text-[11px] text-muted mt-1">{translate("Held across")}{' '}{savingsAccounts.length} {translate("savings accounts")}</p>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule/80 shadow-sm">
                    <p className="text-xs font-medium text-muted ">{translate("Fixed Deposits Principal")}</p>
                    <p className="text-2xl font-bold font-mono text-ink mt-1">
                        {formatBalance(kpiTotalPrincipal, "RWF")}
                    </p>
                    <p className="text-[11px] text-muted mt-1">{translate("Held across")}{' '}{kpiActive} {translate("active certificates")}</p>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule/80 shadow-sm">
                    <p className="text-xs font-medium text-blue-600 ">{translate("Total Accrued Interest")}</p>
                    <p className="text-2xl font-bold font-mono text-blue-700 mt-1">
                        {formatBalance(kpiTotalAccrued, "RWF")}
                    </p>
                    <p className="text-[11px] text-blue-600/80 mt-1">{translate("Payable upon contract maturity")}</p>
                </Card>

                <Card className="p-4 bg-paper-2 border border-rule/80 shadow-sm">
                    <p className="text-xs font-medium text-amber-600 ">{translate("Matured Term Deposits")}</p>
                    <p className="text-2xl font-bold text-amber-700 mt-1">{kpiMatured}</p>
                    <p className="text-[11px] text-amber-600/80 mt-1">{translate("Ready for payout or rollover")}</p>
                </Card>
            </div>

            {/* Navigation Tabs */}
            <div className="flex border-b border-rule gap-2">
                <button
                    type="button"
                    onClick={() => setActiveTab("savings")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "savings"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-muted hover:text-ink"
                    }`}
                >
                    <span>{translate("Savings Accounts (")}{savingsAccounts.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("contracts")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "contracts"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-muted hover:text-ink"
                    }`}
                >
                    <span>{translate("Fixed Deposit Contracts (")}{fixedDeposits.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("products")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "products"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-muted hover:text-ink"
                    }`}
                >
                    <span>{translate("Deposit & Savings Products (")}{products.length + accountProducts.length})</span>
                </button>
            </div>

            {/* TAB 0: SAVINGS ACCOUNTS (CASA) */}
            {activeTab === "savings" && (
                <div className="space-y-4">
                    {/* Toolbar */}
                    <Card className="p-4 bg-paper-2 border border-rule shadow-sm">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Status Filter")}</label>
                                <Select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                >
                                    <option value="">{translate("All Statuses")}</option>
                                    <option value="ACTIVE">{translate("Active (0)")}</option>
                                    <option value="0">{translate("Active (0)")}</option>
                                    <option value="PENDING_APPROVAL">{translate("Pending Approval")}</option>
                                    <option value="DORMANT">{translate("Dormant")}</option>
                                    <option value="FROZEN">{translate("Frozen / Blocked")}</option>
                                    <option value="CLOSED">{translate("Closed")}</option>
                                </Select>
                            </div>

                            <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Search Savings Account or Client")}</label>
                                <Input
                                    placeholder={translate("Search account #, client name, or currency...")}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                        </div>
                    </Card>

                    {/* Table */}
                    <Card className="overflow-hidden border border-rule bg-paper-2 shadow-sm">
                        {filteredSavingsAccounts.length === 0 ? (
                            <Empty
                                title={translate("No savings accounts found")}
                                description="No active savings passbook accounts matching your query. Click below to open a client savings account."
                                action={
                                    canOpenSavings ? (
                                        <Button onClick={handleOpenSavingsModal} variant="primary">{"Open Savings Account"}</Button>
                                    ) : undefined
                                }
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-rule text-left text-sm">
                                    <thead className="bg-paper-3 text-xs  font-semibold text-ink-2">
                                        <tr>
                                            <th className="px-4 py-3.5">{translate("Account # / Passbook")}</th>
                                            <th className="px-4 py-3.5">{translate("Primary Client")}</th>
                                            <th className="px-4 py-3.5">{translate("Product Template")}</th>
                                            <th className="px-4 py-3.5 text-center">{translate("Interest (APY)")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Available Balance")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Ledger Balance")}</th>
                                            <th className="px-4 py-3.5 text-center">{translate("Status")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule font-normal text-ink-2">
                                        {filteredSavingsAccounts.map((acc) => {
                                            const holderClientId = acc.holders?.[0]?.client_id || (acc as any).primary_client_id;
                                            const client = clients.find((c) => c.id === holderClientId);
                                            const clientName = client
                                                ? (client.client_type_code === "CORP" ? client.f_name : `${client.f_name} ${client.l_name || ""}`.trim())
                                                : (clientMap.get(holderClientId) || "Client");
                                            const prod = accountProducts.find((p) => p.id === acc.account_product_id) || products.find((p) => p.id === acc.account_product_id);
                                            const rate = prod?.interest_rate || "0.0";

                                            return (
                                                <tr key={acc.id} className="hover:bg-paper-3/80 transition">
                                                    <td className="px-4 py-3 font-mono font-bold text-ink">
                                                        <div className="flex items-center gap-1.5">
                                                            <Link
                                                                to={`/accounts/${acc.id}`}
                                                                className="hover:text-emerald-700 hover:underline"
                                                            >
                                                                {acc.account_number}
                                                            </Link>
                                                        </div>
                                                        <span className="text-[10px] text-muted font-sans block mt-0.5">
                                                            {translate("Opened:")}{' '}{acc.opened_date || "Active"}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="font-semibold text-ink">{clientName}</div>
                                                        <div className="text-xs text-muted flex items-center gap-1">
                                                            <span>{client?.client_number || "Client"}</span>
                                                            {client?.kyc_status_code && (
                                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-paper-3 text-ink-2">
                                                                    {translate("KYC:")}{' '}{client.kyc_status_code}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <span className="font-medium text-ink text-xs">
                                                            {prod?.name || "Standard Savings Account"}
                                                        </span>
                                                        <span className="text-[10px] text-muted block font-mono">
                                                            {prod?.code || "SAV-01"}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full text-xs border border-emerald-200">
                                                            {rate}%
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">
                                                        {formatBalance(Number(acc.balance?.available_balance || 0), acc.currency_code)}
                                                    </td>
                                                    <td className="px-4 py-3 text-right font-mono text-ink">
                                                        {formatBalance(Number(acc.balance?.ledger_balance || 0), acc.currency_code)}
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        {renderStatusBadge(acc.status_code)}
                                                    </td>
                                                    <td className="px-4 py-3 text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <Link
                                                                to={`/accounts/${acc.id}`}
                                                                className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                                                            >
                                                                {translate("360° View")}</Link>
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
                </div>
            )}

            {/* TAB 1: CONTRACTS */}
            {activeTab === "contracts" && (
                <div className="space-y-4">
                    {/* Toolbar */}
                    <Card className="p-4 bg-paper-2 border border-rule shadow-sm">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Status Filter")}</label>
                                <Select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                >
                                    <option value="">{translate("All Statuses")}</option>
                                    {FIXED_DEPOSIT_STATUS_OPTIONS.map((s) => (
                                        <option key={s.code} value={s.code}>
                                            {translate(s.label)}
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-ink-2 mb-1">{translate("Search Certificate or Client")}</label>
                                <Input
                                    placeholder={translate("Search certificate # or client name...")}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                        </div>
                    </Card>

                    {/* Table */}
                    <Card className="overflow-hidden border border-rule bg-paper-2 shadow-sm">
                        {contractsLoading ? (
                            <div className="p-12 flex justify-center"><Spinner /></div>
                        ) : filteredContracts.length === 0 ? (
                            <Empty
                                title={translate("No fixed deposit contracts")}
                                description="No certificates found matching criteria. Click below to book a term deposit."
                                action={
                                    <Button onClick={handleOpenBookModal} variant="primary">
                                        {"Book Fixed Deposit"}</Button>
                                }
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-rule text-left text-sm">
                                    <thead className="bg-paper-3 text-xs  font-semibold text-ink-2">
                                        <tr>
                                            <th className="px-4 py-3.5">{translate("Certificate #")}</th>
                                            <th className="px-4 py-3.5">{translate("Client")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Principal Amount")}</th>
                                            <th className="px-4 py-3.5 text-center">{translate("Rate (% p.a.)")}</th>
                                            <th className="px-4 py-3.5 text-center">{translate("Tenure")}</th>
                                            <th className="px-4 py-3.5">{translate("Maturity Date")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Accrued Interest")}</th>
                                            <th className="px-4 py-3.5 text-center">{translate("Status")}</th>
                                            <th className="px-4 py-3.5 text-right">{translate("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule font-normal text-ink-2">
                                        {filteredContracts.map((fd) => {
                                            const client = clients.find((c) => c.id === fd.client_id);
                                            const isMatured = new Date(fd.maturity_date) <= new Date();

                                            return (
                                                <tr key={fd.id} className="hover:bg-paper-3/80 transition">
                                                    <td className="px-4 py-3.5 font-mono font-bold text-emerald-800">
                                                        <span>{fd.certificate_number}</span>
                                                        <span className="block text-[10px] text-muted font-normal">
                                                            {translate("Start:")}{' '}{fd.start_date}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3.5">
                                                        <Link
                                                            to={`/clients/${fd.client_id}`}
                                                            className="font-medium text-ink hover:text-emerald-700 transition block"
                                                        >
                                                            {client ? `${client.f_name} ${client.l_name || ""}` : fd.client_id.slice(0, 8)}
                                                        </Link>
                                                        <span className="text-[11px] text-muted">
                                                            {client?.client_number || ""}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3.5 text-right font-mono font-bold text-ink">
                                                        {formatBalance(fd.principal_amount, fd.currency_code)}
                                                    </td>

                                                    <td className="px-4 py-3.5 text-center font-semibold text-emerald-700">
                                                        {fd.interest_rate}%
                                                    </td>

                                                    <td className="px-4 py-3.5 text-center font-medium text-ink-2">
                                                        {fd.term_months} {translate("mos")}</td>

                                                    <td className="px-4 py-3.5 text-xs text-ink-2">
                                                        <span className={isMatured && fd.status_code === "ACTIVE" ? "text-amber-700 font-bold" : ""}>
                                                             {fd.maturity_date}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-emerald-700">
                                                        +{formatBalance(fd.accrued_interest, fd.currency_code)}
                                                    </td>

                                                    <td className="px-4 py-3.5 text-center">
                                                        {renderStatusBadge(fd.status_code)}
                                                    </td>

                                                    <td className="px-4 py-3.5 text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            {fd.status_code === "ACTIVE" && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => accrueMut.mutate(fd.id)}
                                                                    className="px-2 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded transition"
                                                                    title={translate("Calculate daily interest accrual")}
                                                                >
                                                                    {translate("Accrue")}</button>
                                                            )}

                                                            {(fd.status_code === "ACTIVE" || fd.status_code === "MATURED" || fd.status_code === "PENDING_RENEWAL") && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setSelectedContract(fd);
                                                                            const userAccs = allAccounts.filter((a) => a.holders?.some((h) => h.client_id === fd.client_id) || a.institution_id === fd.institution_id);
                                                                            setLiquidateForm({
                                                                                payout_account_id: fd.source_account_id || userAccs[0]?.id || "",
                                                                                penalty_rate_override: undefined,
                                                                                notes: "",
                                                                            });
                                                                            setFormError(null);
                                                                            setOpenLiquidateModal(true);
                                                                        }}
                                                                        className="px-2 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded transition"
                                                                        title={translate("Liquidate / Payout")}
                                                                    >
                                                                        {translate("Liquidate")}</button>

                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setSelectedContract(fd);
                                                                            setRolloverForm({
                                                                                new_term_months: fd.term_months,
                                                                                new_interest_rate: fd.interest_rate,
                                                                                add_accrued_interest: true,
                                                                                auto_renew: fd.auto_renew,
                                                                            });
                                                                            setFormError(null);
                                                                            setOpenRolloverModal(true);
                                                                        }}
                                                                        className="px-2 py-1 text-xs font-medium text-accent bg-indigo-50 hover:bg-indigo-100 rounded transition"
                                                                        title={translate("Rollover into new term")}
                                                                    >
                                                                        {translate("Rollover")}</button>
                                                                </>
                                                            )}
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
                </div>
            )}

            {/* TAB 2: PRODUCT CATALOGUE */}
            {activeTab === "products" && (
                <div className="space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-lg font-bold text-ink">{translate("Savings & Deposit Product Packages")}</h2>
                            <p className="text-xs text-muted">{translate("Tiered interest pricing, term brackets & early liquidation penalty policies")}</p>
                        </div>
                        <Button
                            onClick={() => {
                                setProductForm({
                                    institution_id: selectedInstId,
                                    code: "",
                                    name: "",
                                    description: "",
                                    product_type_code: "FIXED_DEPOSIT",
                                    currency_code: institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
                                    interest_rate: "8.0",
                                    interest_method_code: "SIMPLE",
                                    compounding_frequency_code: "MONTHLY",
                                    minimum_balance: "10000",
                                    minimum_opening_amount: "50000",
                                    default_term_months: 12,
                                    early_withdrawal_allowed: true,
                                    early_withdrawal_penalty_rate: "2.0",
                                    auto_renew: false,
                                    is_active: true,
                                });
                                setFormError(null);
                                setOpenProductModal(true);
                            }}
                            variant="primary"
                        >
                            {translate("+ Create Deposit Product")}</Button>
                    </div>

                    {productsLoading ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : products.length === 0 ? (
                        <Empty
                            title={translate("No deposit products configured")}
                            description="Create product offerings for savings accounts and term certificates."
                        />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {products.map((p) => (
                                <Card key={p.id} className="p-5 bg-paper-2 border border-rule shadow-sm flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    {p.code}
                                                </span>
                                                <h3 className="text-base font-bold text-ink mt-1">{p.name}</h3>
                                            </div>
                                            <Badge color={p.is_active ? "green" : "gray"}>
                                                {p.is_active ? translate("Active") : translate("Disabled")}
                                            </Badge>
                                        </div>

                                        <p className="text-xs text-muted mt-2 line-clamp-2">
                                            {p.description || "Deposit and savings package rules."}
                                        </p>

                                        <div className="mt-4 pt-3 border-t border-rule space-y-2 text-xs">
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Category:")}</span>
                                                <strong className="text-ink">{translate(getDepositProductTypeLabel(p.product_type_code))}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Base Interest:")}</span>
                                                <strong className="text-emerald-700">{p.interest_rate}{translate("% p.a. (")}{p.interest_method_code})</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Compounding:")}</span>
                                                <strong className="text-ink">{p.compounding_frequency_code}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Min Opening:")}</span>
                                                <strong className="font-mono text-ink">{Number(p.minimum_opening_amount).toLocaleString()} {p.currency_code}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Default Tenure:")}</span>
                                                <strong className="text-ink">{p.default_term_months ? `${p.default_term_months} Months` : translate("Call / Demand")}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted">{translate("Early Exit Penalty:")}</span>
                                                <strong className="text-rose-600">{p.early_withdrawal_penalty_rate ? `${p.early_withdrawal_penalty_rate}%` : translate("None")}</strong>
                                            </div>
                                            <div className="flex justify-between items-center">
                                                <span className="text-muted">{translate("Respective GL:")}</span>
                                                {p.gl_liability_account_id && glAccounts.find((g) => g.id === p.gl_liability_account_id) ? (
                                                    <span className="font-mono text-accent font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                        {glAccounts.find((g) => g.id === p.gl_liability_account_id)?.code} - {glAccounts.find((g) => g.id === p.gl_liability_account_id)?.name}
                                                    </span>
                                                ) : (
                                                    <span className="text-muted italic">{translate("Auto GL Linked")}</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-rule flex items-center justify-between">
                                        <span className="text-[11px] text-muted">
                                            {p.currency_code} {translate("Deposit Package")}</span>
                                        {canEditProduct && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                onClick={() => handleOpenEditProduct(p)}
                                                className="text-xs text-accent hover:text-indigo-900 hover:bg-indigo-50 flex items-center gap-1 font-semibold py-1 px-2.5 rounded-lg border border-indigo-200 shadow-2xs"
                                            >
                                                <span>{translate("Edit Product")}</span>
                                            </Button>
                                        )}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {/* CASA Savings Account Products Section */}
                    <div className="mt-8 pt-6 border-t border-rule">
                        <div className="flex justify-between items-center mb-4">
                            <div>
                                <h3 className="text-base font-bold text-ink flex items-center gap-2">
                                    <span>{translate("Core Savings Passbook Products (CASA)")}</span>
                                </h3>
                                <p className="text-xs text-muted">
                                    {translate("Standard demand savings accounts with interest bearing and daily passbook ledger tracking")}</p>
                            </div>
                        </div>

                        {accountProducts.filter((ap) => (ap.account_type_code || "").toUpperCase() === "SAVINGS").length === 0 ? (
                            <div className="p-4 rounded-xl border border-dashed border-rule bg-paper-3 text-muted text-xs text-center">
                                {translate("No CASA savings products defined yet. You can configure CASA products under the Accounts page.")}</div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {accountProducts
                                    .filter((ap) => (ap.account_type_code || "").toUpperCase() === "SAVINGS")
                                    .map((ap) => (
                                        <Card key={ap.id} className="p-5 bg-paper-2 border border-rule shadow-sm flex flex-col justify-between hover:border-indigo-300 transition">
                                            <div>
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 text-accent border border-indigo-200">
                                                            {ap.code}
                                                        </span>
                                                        <h4 className="text-base font-bold text-ink mt-1">{ap.name}</h4>
                                                    </div>
                                                    <Badge color={ap.is_active ? "green" : "gray"}>
                                                        {ap.is_active ? translate("Active") : translate("Disabled")}
                                                    </Badge>
                                                </div>

                                                <p className="text-xs text-muted mt-2 line-clamp-2">
                                                    {ap.description || "Core banking passbook savings account product."}
                                                </p>

                                                <div className="mt-4 pt-3 border-t border-rule space-y-2 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Account Type:")}</span>
                                                        <strong className="text-ink">{translate("SAVINGS (CASA)")}</strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Base APY Rate:")}</span>
                                                        <strong className="text-emerald-700">{ap.interest_rate}{translate("% p.a.")}</strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Min Balance:")}</span>
                                                        <strong className="font-mono text-ink">
                                                            {Number(ap.minimum_balance).toLocaleString()} {ap.currency_code || "RWF"}
                                                        </strong>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-muted">{translate("Respective GL:")}</span>
                                                        {ap.gl_account_id && glAccounts.find((g) => g.id === ap.gl_account_id) ? (
                                                            <span className="font-mono text-accent font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                                {glAccounts.find((g) => g.id === ap.gl_account_id)?.code} - {glAccounts.find((g) => g.id === ap.gl_account_id)?.name}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted italic">{translate("2020 Auto GL")}</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="mt-4 pt-3 border-t border-rule flex items-center justify-between">
                                                <span className="text-[11px] text-muted">{translate("CASA Template")}</span>
                                                {canEditProduct && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        onClick={() => handleOpenEditAccountProduct(ap)}
                                                        className="text-xs text-accent hover:text-indigo-900 hover:bg-indigo-50 flex items-center gap-1 font-semibold py-1 px-2.5 rounded-lg border border-indigo-200 shadow-2xs"
                                                    >
                                                        <span>{translate("Edit Product")}</span>
                                                    </Button>
                                                )}
                                            </div>
                                        </Card>
                                    ))}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* MODAL 1: BOOK FIXED DEPOSIT */}
            <Modal open={openBookModal} title={translate("Book Fixed Deposit Certificate")} onClose={() => setOpenBookModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!bookForm.deposit_product_id || products.length === 0) {
                            setFormError("Cannot book deposit contract: No deposit product selected or configured. Please create a deposit product first.");
                            return;
                        }
                        bookMut.mutate({
                            ...bookForm,
                            source_account_id: bookForm.source_account_id || undefined,
                        });
                    }}
                    className="space-y-4"
                >
                    {products.length === 0 && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded text-rose-700 text-xs font-medium">{translate("No deposit products configured. You must configure a deposit product package before booking a contract.")}</div>
                    )}
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    {/* Customer Picker */}
                    <Field label={translate("Client / Customer *")}>
                        <Select
                            value={bookForm.client_id}
                            onChange={(e) => handleClientChangeInBooking(e.target.value)}
                            required
                        >
                            <option value="">{translate("-- Select Customer --")}</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.f_name} {c.l_name || ""} ({c.client_number})
                                </option>
                            ))}
                        </Select>
                    </Field>

                    {/* Deposit Product */}
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Deposit Product *")}>
                            <Select
                                value={bookForm.deposit_product_id}
                                onChange={(e) => handleProductChangeInBooking(e.target.value)}
                                required
                            >
                                <option value="">{translate("-- Select Product --")}</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.interest_rate}{translate("% p.a.)")}</option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Source Debit Account (Optional)")}>
                            <Select
                                value={bookForm.source_account_id || ""}
                                onChange={(e) => setBookForm({ ...bookForm, source_account_id: e.target.value })}
                            >
                                <option value="">{translate("Direct Cash / External Settlement")}</option>
                                {allAccounts
                                    .filter((a) => !bookForm.client_id || a.holders?.some((h) => h.client_id === bookForm.client_id))
                                    .map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.currency_code} {translate("- Bal:")}{' '}{Number(a.balance?.available_balance || 0).toLocaleString()})
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    </div>

                    {/* Principal Amount & Rate */}
                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Principal Amount *")}>
                            <Input
                                type="number"
                                step="any"
                                min="1000"
                                value={bookForm.principal_amount}
                                onChange={(e) => setBookForm({ ...bookForm, principal_amount: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Tenure (Months) *")}>
                            <Input
                                type="number"
                                min="1"
                                value={bookForm.term_months}
                                onChange={(e) => setBookForm({ ...bookForm, term_months: parseInt(e.target.value) || 12 })}
                                required
                            />
                        </Field>

                        <Field label={translate("Interest Rate (% p.a.) *")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={bookForm.interest_rate || ""}
                                onChange={(e) => setBookForm({ ...bookForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>
                    </div>

                    {/* Start Date & Maturity Instruction */}
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Contract Start Date *")}>
                            <Input
                                type="date"
                                value={bookForm.start_date}
                                onChange={(e) => setBookForm({ ...bookForm, start_date: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Maturity Instruction")}>
                            <Select
                                value={bookForm.maturity_instruction_code}
                                onChange={(e) => setBookForm({ ...bookForm, maturity_instruction_code: e.target.value })}
                            >
                                {MATURITY_INSTRUCTION_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {translate(m.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="p-3 bg-paper-3 border border-rule rounded-lg">
                        <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                            <input
                                type="checkbox"
                                checked={bookForm.auto_renew || false}
                                onChange={(e) => setBookForm({ ...bookForm, auto_renew: e.target.checked })}
                                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span>{translate("Enable Automatic Rollover on Maturity")}</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenBookModal(false)}>{translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={bookMut.isPending || products.length === 0}>
                            {bookMut.isPending ? translate("Booking Certificate...") : translate("Confirm & Book Contract")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 2: CREATE DEPOSIT PRODUCT */}
            <Modal open={openProductModal} title={translate("Create Deposit Product Package")} onClose={() => setOpenProductModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createProductMut.mutate({
                            ...productForm,
                            code: productForm.code?.trim().toUpperCase(),
                            name: productForm.name?.trim(),
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Product Code *")}>
                            <Input
                                placeholder={translate("e.g. FD-12M, SAV-PLUS")}
                                value={productForm.code || ""}
                                onChange={(e) => setProductForm({ ...productForm, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label={translate("Category Type *")}>
                            <Select
                                value={productForm.product_type_code}
                                onChange={(e) => setProductForm({ ...productForm, product_type_code: e.target.value })}
                                required
                            >
                                {DEPOSIT_PRODUCT_TYPE_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>
                                        {translate(d.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Product Name *")}>
                        <Input
                            placeholder={translate("e.g. High Yield Fixed Deposit 12M")}
                            value={productForm.name || ""}
                            onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("General Ledger (GL) Control Account")}>
                        <Select
                            value={productForm.gl_liability_account_id || ""}
                            onChange={(e) => setProductForm({ ...productForm, gl_liability_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned by Deposit Category (e.g. 2020 Savings / 2030 Fixed Deposits)")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Base Rate (% p.a.) *")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={productForm.interest_rate || "0"}
                                onChange={(e) => setProductForm({ ...productForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Interest Method")}>
                            <Select
                                value={productForm.interest_method_code}
                                onChange={(e) => setProductForm({ ...productForm, interest_method_code: e.target.value })}
                            >
                                {INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {translate(m.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Compounding")}>
                            <Select
                                value={productForm.compounding_frequency_code}
                                onChange={(e) => setProductForm({ ...productForm, compounding_frequency_code: e.target.value })}
                            >
                                {INTEREST_COMPOUNDING_FREQUENCY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {translate(c.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Min Opening Amount")}>
                            <Input
                                type="number"
                                min="0"
                                value={productForm.minimum_opening_amount || "0"}
                                onChange={(e) => setProductForm({ ...productForm, minimum_opening_amount: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Default Tenure (Months)")}>
                            <Input
                                type="number"
                                min="1"
                                value={productForm.default_term_months || "12"}
                                onChange={(e) => setProductForm({ ...productForm, default_term_months: parseInt(e.target.value) || 12 })}
                            />
                        </Field>

                        <Field label={translate("Early Exit Penalty (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={productForm.early_withdrawal_penalty_rate || "0"}
                                onChange={(e) => setProductForm({ ...productForm, early_withdrawal_penalty_rate: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenProductModal(false)}>{translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={createProductMut.isPending}>{translate("Save Product")}</Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT DEPOSIT PRODUCT PACKAGE */}
            <Modal
                open={openEditProductModal}
                title={`Edit Deposit Product, ${editingProduct?.name || editingProduct?.code}`}
                onClose={() => {
                    setOpenEditProductModal(false);
                    setEditingProduct(null);
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!editingProduct) return;
                        updateProductMut.mutate({
                            productId: editingProduct.id,
                            payload: {
                                name: editProductForm.name?.trim(),
                                description: editProductForm.description?.trim() || null,
                                product_type_code: editProductForm.product_type_code,
                                currency_code: editProductForm.currency_code,
                                interest_rate: editProductForm.interest_rate,
                                interest_method_code: editProductForm.interest_method_code,
                                compounding_frequency_code: editProductForm.compounding_frequency_code,
                                minimum_balance: editProductForm.minimum_balance,
                                minimum_opening_amount: editProductForm.minimum_opening_amount,
                                default_term_months: editProductForm.default_term_months ? Number(editProductForm.default_term_months) : null,
                                early_withdrawal_allowed: editProductForm.early_withdrawal_allowed,
                                early_withdrawal_penalty_rate: editProductForm.early_withdrawal_penalty_rate,
                                auto_renew: editProductForm.auto_renew,
                                gl_liability_account_id: editProductForm.gl_liability_account_id || null,
                                is_active: editProductForm.is_active,
                            },
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Product Code")}>
                            <Input
                                value={editingProduct?.code || ""}
                                disabled
                                className="bg-paper-3 font-mono text-muted cursor-not-allowed font-bold"
                            />
                        </Field>

                        <Field label={translate("Category Type *")}>
                            <Select
                                value={editProductForm.product_type_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, product_type_code: e.target.value })}
                                required
                            >
                                {DEPOSIT_PRODUCT_TYPE_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>
                                        {translate(d.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Product Name *")}>
                        <Input
                            placeholder={translate("e.g. High Yield Fixed Deposit 12M")}
                            value={editProductForm.name || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("Description")}>
                        <Input
                            placeholder={translate("Product notes, features, and target customer segment")}
                            value={editProductForm.description || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                        />
                    </Field>

                    <Field label={translate("General Ledger (GL) Control Account")}>
                        <Select
                            value={editProductForm.gl_liability_account_id || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, gl_liability_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned by Category (e.g. 2020 Savings / 2030 Fixed Deposits)")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Base Rate (% p.a.) *")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editProductForm.interest_rate || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Interest Method")}>
                            <Select
                                value={editProductForm.interest_method_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_method_code: e.target.value })}
                            >
                                {INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {translate(m.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Compounding")}>
                            <Select
                                value={editProductForm.compounding_frequency_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, compounding_frequency_code: e.target.value })}
                            >
                                {INTEREST_COMPOUNDING_FREQUENCY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {translate(c.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label={translate("Min Opening Amount")}>
                            <Input
                                type="number"
                                min="0"
                                value={editProductForm.minimum_opening_amount || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, minimum_opening_amount: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Min Balance")}>
                            <Input
                                type="number"
                                min="0"
                                value={editProductForm.minimum_balance || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, minimum_balance: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Default Tenure (Mos)")}>
                            <Input
                                type="number"
                                min="1"
                                value={editProductForm.default_term_months || "12"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, default_term_months: parseInt(e.target.value) || 12 })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Early Exit Penalty (%)")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editProductForm.early_withdrawal_penalty_rate || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, early_withdrawal_penalty_rate: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Currency")}>
                            <Select
                                value={editProductForm.currency_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code} ({c.name})
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="p-3 bg-paper-3 border border-rule rounded-lg flex items-center justify-between">
                        <div>
                            <span className="text-xs font-semibold text-ink block">{translate("Product Active Status")}</span>
                            <span className="text-[11px] text-muted">{translate("Enable or disable new contracts and savings accounts under this product")}</span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                            <input
                                type="checkbox"
                                checked={editProductForm.is_active ?? true}
                                onChange={(e) => setEditProductForm({ ...editProductForm, is_active: e.target.checked })}
                                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className={editProductForm.is_active ? "text-emerald-700 font-bold" : "text-muted"}>
                                {editProductForm.is_active ? translate("Active") : translate("Disabled")}
                            </span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setOpenEditProductModal(false);
                                setEditingProduct(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={updateProductMut.isPending}>
                            {updateProductMut.isPending ? translate("Updating Product...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT CASA SAVINGS ACCOUNT PRODUCT TEMPLATE */}
            <Modal
                open={openEditAccountProductModal}
                title={`Edit Savings Template, ${editingAccountProduct?.name || editingAccountProduct?.code}`}
                onClose={() => {
                    setOpenEditAccountProductModal(false);
                    setEditingAccountProduct(null);
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!editingAccountProduct) return;
                        updateAccountProductMut.mutate({
                            productId: editingAccountProduct.id,
                            payload: {
                                name: editAccountProductForm.name?.trim(),
                                description: editAccountProductForm.description?.trim() || null,
                                gl_account_id: editAccountProductForm.gl_account_id || null,
                                currency_code: editAccountProductForm.currency_code,
                                interest_rate: editAccountProductForm.interest_rate,
                                minimum_balance: editAccountProductForm.minimum_balance,
                                overdraft_allowed: editAccountProductForm.overdraft_allowed,
                                overdraft_limit: editAccountProductForm.overdraft_limit,
                                is_active: editAccountProductForm.is_active,
                            },
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Product Code")}>
                            <Input
                                value={editingAccountProduct?.code || ""}
                                disabled
                                className="bg-paper-3 font-mono text-muted cursor-not-allowed font-bold"
                            />
                        </Field>

                        <Field label={translate("Account Type")}>
                            <Input
                                value={editingAccountProduct?.account_type_code || "SAVINGS"}
                                disabled
                                className="bg-paper-3 text-muted cursor-not-allowed font-medium"
                            />
                        </Field>
                    </div>

                    <Field label={translate("Product Name *")}>
                        <Input
                            placeholder={translate("e.g. Standard Passbook Savings")}
                            value={editAccountProductForm.name || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("Description")}>
                        <Input
                            placeholder={translate("Description and features")}
                            value={editAccountProductForm.description || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, description: e.target.value })}
                        />
                    </Field>

                    <Field label={translate("General Ledger (GL) Control Account")}>
                        <Select
                            value={editAccountProductForm.gl_account_id || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, gl_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned (2020 Customer Savings Deposits)")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Interest Rate (% p.a.) *")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editAccountProductForm.interest_rate || "0"}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Minimum Balance *")}>
                            <Input
                                type="number"
                                min="0"
                                value={editAccountProductForm.minimum_balance || "0"}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, minimum_balance: e.target.value })}
                                required
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-paper-3 border border-rule rounded-lg flex items-center justify-between">
                        <div>
                            <span className="text-xs font-semibold text-ink block">{translate("Product Active Status")}</span>
                            <span className="text-[11px] text-muted">{translate("Enable or disable new accounts under this template")}</span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                            <input
                                type="checkbox"
                                checked={editAccountProductForm.is_active ?? true}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, is_active: e.target.checked })}
                                className="w-4 h-4 rounded text-accent focus:ring-accent"
                            />
                            <span className={editAccountProductForm.is_active ? "text-accent font-bold" : "text-muted"}>
                                {editAccountProductForm.is_active ? translate("Active") : translate("Disabled")}
                            </span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setOpenEditAccountProductModal(false);
                                setEditingAccountProduct(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={updateAccountProductMut.isPending}>
                            {updateAccountProductMut.isPending ? translate("Updating Template...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 3: LIQUIDATE FIXED DEPOSIT */}
            <Modal
                open={openLiquidateModal}
                title={`Liquidate Fixed Deposit, ${selectedContract?.certificate_number}`}
                onClose={() => setOpenLiquidateModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (selectedContract) {
                            liquidateMut.mutate({
                                fdId: selectedContract.id,
                                payload: liquidateForm,
                            });
                        }
                    }}
                    className="space-y-4"
                >
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    {selectedContract && (
                        <div className="p-3.5 bg-paper-3 border border-rule rounded-xl space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className="text-muted">{translate("Principal Deposit:")}</span>
                                <strong className="font-mono text-ink">{Number(selectedContract.principal_amount).toLocaleString()} {selectedContract.currency_code}</strong>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted">{translate("Accrued Interest:")}</span>
                                <strong className="font-mono text-emerald-700">+{Number(selectedContract.accrued_interest).toLocaleString(undefined, { minimumFractionDigits: 2 })} {selectedContract.currency_code}</strong>
                            </div>
                            <div className="flex justify-between border-t pt-1 font-semibold">
                                <span className="text-ink-2">{translate("Estimated Gross Payout:")}</span>
                                <span className="font-mono text-emerald-800">
                                    {(Number(selectedContract.principal_amount) + Number(selectedContract.accrued_interest)).toLocaleString(undefined, { minimumFractionDigits: 2 })} {selectedContract.currency_code}
                                </span>
                            </div>
                        </div>
                    )}

                    <Field label={translate("Credit Payout Account *")}>
                        <Select
                            value={liquidateForm.payout_account_id}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, payout_account_id: e.target.value })}
                            required
                        >
                            <option value="">{translate("-- Select Customer Account --")}</option>
                            {allAccounts
                                .filter((a) => !selectedContract?.client_id || a.holders?.some((h) => h.client_id === selectedContract.client_id) || a.institution_id === selectedContract?.institution_id)
                                .map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number} ({a.currency_code} {translate("- Current Bal:")}{' '}{Number(a.balance?.available_balance || 0).toLocaleString()})
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <Field label={translate("Penalty Rate Override (%) (Leave blank for default)")}>
                        <Input
                            type="number"
                            step="0.01"
                            placeholder={translate("e.g. 0.00 for no penalty waiver")}
                            value={liquidateForm.penalty_rate_override ?? ""}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, penalty_rate_override: e.target.value ? Number(e.target.value) : undefined })}
                        />
                    </Field>

                    <Field label={translate("Liquidation Remarks")}>
                        <Input
                            placeholder={translate("e.g. Customer maturity payout")}
                            value={liquidateForm.notes || ""}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, notes: e.target.value })}
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenLiquidateModal(false)}>{translate("Cancel")}</Button>
                        <Button type="submit" variant="danger" disabled={liquidateMut.isPending}>
                            {liquidateMut.isPending ? translate("Liquidating...") : translate("Authorize Liquidation")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 4: ROLLOVER FIXED DEPOSIT */}
            <Modal
                open={openRolloverModal}
                title={`Rollover Contract, ${selectedContract?.certificate_number}`}
                onClose={() => setOpenRolloverModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (selectedContract) {
                            rolloverMut.mutate({
                                fdId: selectedContract.id,
                                payload: rolloverForm,
                            });
                        }
                    }}
                    className="space-y-4"
                >
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("New Tenure (Months) *")}>
                            <Input
                                type="number"
                                min="1"
                                value={rolloverForm.new_term_months || "12"}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, new_term_months: parseInt(e.target.value) || 12 })}
                                required
                            />
                        </Field>

                        <Field label={translate("New Interest Rate (% p.a.)")}>
                            <Input
                                type="number"
                                step="0.01"
                                placeholder={String(selectedContract?.interest_rate || "8.5")}
                                value={rolloverForm.new_interest_rate ?? ""}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, new_interest_rate: e.target.value ? Number(e.target.value) : undefined })}
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-paper-3 border border-rule rounded-lg space-y-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                            <input
                                type="checkbox"
                                checked={rolloverForm.add_accrued_interest ?? true}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, add_accrued_interest: e.target.checked })}
                                className="w-4 h-4 rounded text-accent focus:ring-accent"
                            />
                            <span>{translate("Capitalize Accrued Interest (Roll Principal + Accrued Interest)")}</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenRolloverModal(false)}>{translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={rolloverMut.isPending}>
                            {rolloverMut.isPending ? translate("Rolling Over...") : translate("Confirm Rollover")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: OPEN SAVINGS ACCOUNT DIRECTLY (LOAN PATTERN)          */}
            {/* ============================================================ */}
            <Modal
                open={openSavingsModal}
                title={translate("Open Savings Account & Issue Passbook")}
                onClose={() => setOpenSavingsModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!savingsForm.account_product_id) {
                            alert("Cannot open savings account: No savings product selected. Please select a savings product template.");
                            return;
                        }
                        if (!savingsForm.primary_client_id) {
                            alert("Please select a client for this savings account.");
                            return;
                        }
                        openSavingsMut.mutate({
                            institution_id: selectedInstId,
                            branch_id: savingsForm.branch_id || null,
                            account_type_code: "SAVINGS",
                            account_product_id: savingsForm.account_product_id,
                            currency_code: savingsForm.currency_code,
                            primary_client_id: savingsForm.primary_client_id,
                            account_number: savingsForm.account_number.trim() || undefined,
                            initial_deposit: Number(savingsForm.initial_deposit) || 0,
                            funding_method: savingsForm.funding_method,
                            drawer_id: savingsForm.funding_method === "CASH" ? (savingsForm.drawer_id || myTill?.drawer_id || undefined) : undefined,
                            source_account_id: savingsForm.funding_method === "TRANSFER" ? (savingsForm.source_account_id || null) : null,
                            notes: savingsForm.notes,
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-medium">
                            {formError}
                        </div>
                    )}

                    <div className="p-3 bg-chrome border border-emerald-200/80 rounded-xl text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                            <span>{translate("Core Banking Savings Passbook Onboarding")}</span>
                        </div>
                        <p className="text-emerald-700">
                            {translate("Savings accounts earn interest on daily cleared balances, are automatically mapped to General Ledger (2020 Customer Savings Deposits), and support instant funding via cash or CASA transfer.")}</p>
                    </div>

                    {/* Step 1: Client Selection */}
                    <Field label={translate("Account Holder / Primary Client *")}>
                        <Select
                            required
                            value={savingsForm.primary_client_id}
                            onChange={(e) => handleClientChangeInSavings(e.target.value)}
                        >
                            <option value="">{translate("Select Client...")}</option>
                            {clients.map((c) => {
                                const displayName = c.client_type_code === "CORP"
                                    ? c.f_name
                                    : `${c.f_name} ${c.l_name || ""}`.trim();
                                return (
                                    <option key={c.id} value={c.id}>
                                        {displayName}, {c.client_number} ({c.kyc_status_code || "ACTIVE"})
                                    </option>
                                );
                            })}
                        </Select>
                    </Field>

                    {/* Step 2: Savings Product Template Selection */}
                    <Field label={translate("Savings Product Template *")}>
                        <Select
                            required
                            value={savingsForm.account_product_id}
                            onChange={(e) => handleSavingsProductChange(e.target.value)}
                        >
                            <option value="">{translate("Select Savings Product...")}</option>
                            {savingsProductList.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name} ({p.code}), {p.interest_rate}{translate("% APY")}</option>
                            ))}
                        </Select>
                    </Field>

                    {/* Live Dynamic Calculation & Terms Preview Card (Modeled after LoansPage preview) */}
                    {savingsForm.account_product_id && (() => {
                        const prod = savingsProductList.find((p) => p.id === savingsForm.account_product_id);
                        if (!prod) return null;
                        return (
                            <div className="p-3.5 bg-chrome border border-emerald-200/90 rounded-xl text-xs space-y-2.5 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold  text-emerald-800 flex items-center gap-1.5">
 {translate("Live Terms & Specifications")}</span>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        {prod.code}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-ink-2">
                                    <div>
                                        <span className="text-[10px]  font-bold text-muted block">{translate("Interest Rate (APY)")}</span>
                                        <span className="font-extrabold text-emerald-700 text-xs">
                                            {prod.interest_rate}{translate("% p.a.")}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px]  font-bold text-muted block">{translate("Compounding")}</span>
                                        <span className="font-bold text-ink text-xs">
                                            {prod.compounding_frequency_code || "MONTHLY"}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px]  font-bold text-muted block">{translate("Min Balance")}</span>
                                        <span className="font-bold text-ink text-xs">
                                            {formatBalance(Number(prod.minimum_balance || 0), savingsForm.currency_code)}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px]  font-bold text-muted block">{translate("GL Control")}</span>
                                        <span className="font-bold text-accent text-xs">
                                            {translate("2020 (Savings Deposits)")}</span>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* Step 3: Financial Parameters & Funding Method */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Initial Opening Deposit *")}>
                            <Input
                                type="number"
                                min="0"
                                step="any"
                                required
                                value={savingsForm.initial_deposit}
                                onChange={(e) => setSavingsForm({ ...savingsForm, initial_deposit: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Funding Method")}>
                            <Select
                                value={savingsForm.funding_method}
                                onChange={(e) => setSavingsForm({ ...savingsForm, funding_method: e.target.value as any, source_account_id: "" })}
                            >
                                <option value="CASH"> {translate("Cash Counter Deposit (Teller Window)")}</option>
                                {canInternalTransfer && (
                                    <option value="TRANSFER">{translate("Debit from Existing Client Account")}</option>
                                )}
                            </Select>
                        </Field>
                    </div>

                    {/* Teller Till Cash Destination Notice */}
                    {savingsForm.funding_method === "CASH" && (
                        <div className="p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs space-y-1">
                            <div className="flex items-center justify-between font-bold text-amber-900">
                                <div className="flex items-center gap-1.5">
                                    <span>{translate("Teller Cash Drawer Destination")}</span>
                                </div>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${myTill?.has_active_session ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                    {myTill?.has_active_session ? translate("● Shift Session Active") : translate("Till Shift Ready")}
                                </span>
                            </div>
                            <p className="text-amber-800">
                                {translate("Cash initial deposit will be credited immediately to operating teller till")}{translate(" ")}
                                <strong>{myTill?.drawer_code ? `Till ${myTill.drawer_code}` : translate("Active Counter Drawer")}</strong>{translate(" ")}
                                {myTill?.drawer_name ? `(${myTill.drawer_name})` : translate("")}{translate(". Live till drawer balance and cash-in totals update automatically upon confirmation.")}</p>
                            {myTill?.has_till && (
                                <div className="text-[11px] text-amber-900 font-mono pt-0.5 flex items-center justify-between">
                                    <span>{translate("Current Drawer Balance:")}</span>
                                    <strong>{formatBalance(myTill.balance)} {myTill.currency_code || "RWF"}</strong>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Source Account if TRANSFER is selected */}
                    {savingsForm.funding_method === "TRANSFER" && (
                        <Field label={translate("Source Debit Account *")}>
                            <Select
                                required
                                value={savingsForm.source_account_id}
                                onChange={(e) => setSavingsForm({ ...savingsForm, source_account_id: e.target.value })}
                            >
                                <option value="">{translate("Select funding CASA account...")}</option>
                                {allAccounts
                                    .filter((a) => {
                                        if (!savingsForm.primary_client_id) return true;
                                        const matchesHolder = a.holders?.some((h) => h.client_id === savingsForm.primary_client_id);
                                        const matchesProp = (a as any).primary_client_id === savingsForm.primary_client_id || (a as any).client_id === savingsForm.primary_client_id;
                                        return matchesHolder || matchesProp;
                                    })
                                    .map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code || "CASA"}, {a.currency_code}{translate(") • Avail:")}{' '}{formatBalance(Number(a.balance?.available_balance || 0), a.currency_code)}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    )}

                    {/* Step 4: Operating Branch & Account Number */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Operating Branch")}>
                            <Select
                                value={savingsForm.branch_id}
                                onChange={(e) => setSavingsForm({ ...savingsForm, branch_id: e.target.value })}
                            >
                                <option value="">{translate("Head Office / Main Branch")}</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name} ({b.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Account Number (Leave blank to auto-generate)")}>
                            <Input
                                placeholder={translate("Auto-generated core banking number")}
                                value={savingsForm.account_number}
                                onChange={(e) => setSavingsForm({ ...savingsForm, account_number: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label={translate("Passbook / Account Opening Notes")}>
                        <Input
                            placeholder={translate("e.g. Regular monthly target savings opened at branch counter")}
                            value={savingsForm.notes}
                            onChange={(e) => setSavingsForm({ ...savingsForm, notes: e.target.value })}
                        />
                    </Field>

                    <div className="flex justify-end gap-2.5 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenSavingsModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={openSavingsMut.isPending || savingsProductList.length === 0}
                            className="bg-chrome hover:from-emerald-700 hover:to-teal-700 text-white font-semibold"
                        >
                            {openSavingsMut.isPending ? translate("Opening Savings Account...") : translate("Confirm & Open Savings Account")}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
