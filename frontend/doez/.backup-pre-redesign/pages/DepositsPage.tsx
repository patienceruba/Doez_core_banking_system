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

export const DepositsPage: React.FC = () => {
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
            alert(`✅ Savings Account opened successfully!\nAccount Number: ${newAcc.account_number}`);
        },
        onError: (e: any) => setFormError(formatErrorMessage(e)),
    });

    const handleOpenSavingsModal = () => {
        if (!canOpenSavings) {
            alert("Permission Denied: Staff account lacks permission to open savings accounts (requires ACCOUNT_SAVINGS_CREATE or ACCOUNT_SAVINGS_OPEN).");
            return;
        }
        if (savingsProductList.length === 0) {
            alert("Cannot open savings account: No savings products configured. Please create an account/savings product first.");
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
            alert("Cannot book deposit contract: No deposit/savings products configured. Please create a deposit product first.");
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
                return <Badge color="green">Active</Badge>;
            case "MATURED":
                return <Badge color="yellow">Matured</Badge>;
            case "PENDING_RENEWAL":
                return <Badge color="yellow">Pending Renewal</Badge>;
            case "ROLLED_OVER":
                return <Badge color="indigo">Rolled Over</Badge>;
            case "PREMATURE_CLOSED":
                return <Badge color="red">Premature Closed</Badge>;
            case "CLOSED":
                return <Badge color="gray">Liquidated & Closed</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header Hero */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/90 shadow-sm">
                <div>
                    <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-700 text-white flex items-center justify-center text-xl shadow-md shadow-emerald-600/20 font-bold">
                            🏦
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                                Savings & Fixed Deposits
                            </h1>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Term deposit certificates, interest accrual calculations, maturity liquidation & rollovers
                            </p>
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
                            + New Deposit Product
                        </Button>
                    )}

                    {canOpenSavings && (
                        <Button
                            onClick={handleOpenSavingsModal}
                            disabled={savingsProductList.length === 0}
                            title={savingsProductList.length === 0 ? "Cannot open savings account: No savings products exist. Please create an account/savings product first." : ""}
                            className={`flex items-center gap-2 text-xs py-2 px-4 font-semibold ${
                                savingsProductList.length === 0
                                    ? "opacity-50 cursor-not-allowed bg-slate-300 text-slate-500 shadow-none"
                                    : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25"
                            }`}
                        >
                            <span>➕</span>
                            <span>Open Savings Account</span>
                        </Button>
                    )}

                    {canBookDeposit && (
                        <Button
                            onClick={handleOpenBookModal}
                            disabled={products.length === 0}
                            title={products.length === 0 ? "Cannot book deposit: No deposit products exist. Please create a deposit product first." : ""}
                            className={`text-xs py-2 px-3.5 border-slate-200 flex items-center gap-1.5 font-medium ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-slate-50 text-slate-400" : "text-slate-700 hover:bg-slate-100"}`}
                            variant="ghost"
                        >
                            <span>📜</span>
                            <span>Book Fixed Deposit</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* No Products Available Warning Banner */}
            {savingsProductList.length === 0 && !productsLoading && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2.5">
                        <span className="text-xl">⚠️</span>
                        <div>
                            <p className="font-bold text-sm text-amber-950">No Deposit / Savings Products Configured</p>
                            <p className="text-amber-800 mt-0.5">
                                You cannot open savings accounts or book fixed deposits until at least one savings or deposit product is configured for this institution.
                            </p>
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
                            + Create Deposit Product
                        </Button>
                    )}
                </div>
            )}

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="booking fixed deposit contracts or opening savings passbook accounts" />

            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <Card className="p-4 bg-white border border-slate-200/80 shadow-sm">
                    <p className="text-xs font-medium text-emerald-600 uppercase tracking-wider">Total Savings Portfolio</p>
                    <p className="text-2xl font-bold font-mono text-emerald-700 mt-1">
                        {formatBalance(kpiTotalSavingsPrincipal, "RWF")}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Held across {savingsAccounts.length} savings accounts</p>
                </Card>

                <Card className="p-4 bg-white border border-slate-200/80 shadow-sm">
                    <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">Fixed Deposits Principal</p>
                    <p className="text-2xl font-bold font-mono text-slate-900 mt-1">
                        {formatBalance(kpiTotalPrincipal, "RWF")}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">Held across {kpiActive} active certificates</p>
                </Card>

                <Card className="p-4 bg-white border border-slate-200/80 shadow-sm">
                    <p className="text-xs font-medium text-blue-600 uppercase tracking-wider">Total Accrued Interest</p>
                    <p className="text-2xl font-bold font-mono text-blue-700 mt-1">
                        {formatBalance(kpiTotalAccrued, "RWF")}
                    </p>
                    <p className="text-[11px] text-blue-600/80 mt-1">Payable upon contract maturity</p>
                </Card>

                <Card className="p-4 bg-white border border-slate-200/80 shadow-sm">
                    <p className="text-xs font-medium text-amber-600 uppercase tracking-wider">Matured Term Deposits</p>
                    <p className="text-2xl font-bold text-amber-700 mt-1">{kpiMatured}</p>
                    <p className="text-[11px] text-amber-600/80 mt-1">Ready for payout or rollover</p>
                </Card>
            </div>

            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 gap-2">
                <button
                    type="button"
                    onClick={() => setActiveTab("savings")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "savings"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                >
                    <span>🏦</span>
                    <span>Savings Accounts ({savingsAccounts.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("contracts")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "contracts"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                >
                    <span>📜</span>
                    <span>Fixed Deposit Contracts ({fixedDeposits.length})</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab("products")}
                    className={`pb-3 px-4 text-sm font-semibold border-b-2 transition flex items-center gap-2 ${
                        activeTab === "products"
                            ? "border-emerald-600 text-emerald-700"
                            : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                >
                    <span>⚙️</span>
                    <span>Deposit & Savings Products ({products.length + accountProducts.length})</span>
                </button>
            </div>

            {/* TAB 0: SAVINGS ACCOUNTS (CASA) */}
            {activeTab === "savings" && (
                <div className="space-y-4">
                    {/* Toolbar */}
                    <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Status Filter</label>
                                <Select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                >
                                    <option value="">All Statuses</option>
                                    <option value="ACTIVE">Active (0)</option>
                                    <option value="0">Active (0)</option>
                                    <option value="PENDING_APPROVAL">Pending Approval</option>
                                    <option value="DORMANT">Dormant</option>
                                    <option value="FROZEN">Frozen / Blocked</option>
                                    <option value="CLOSED">Closed</option>
                                </Select>
                            </div>

                            <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-slate-600 mb-1">Search Savings Account or Client</label>
                                <Input
                                    placeholder="Search account #, client name, or currency..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                        </div>
                    </Card>

                    {/* Table */}
                    <Card className="overflow-hidden border border-slate-200 bg-white shadow-sm">
                        {filteredSavingsAccounts.length === 0 ? (
                            <Empty
                                title="No savings accounts found"
                                description="No active savings passbook accounts matching your query. Click below to open a client savings account."
                                action={
                                    canOpenSavings ? (
                                        <Button onClick={handleOpenSavingsModal} variant="primary">
                                            ➕ Open Savings Account
                                        </Button>
                                    ) : undefined
                                }
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                        <tr>
                                            <th className="px-4 py-3.5">Account # / Passbook</th>
                                            <th className="px-4 py-3.5">Primary Client</th>
                                            <th className="px-4 py-3.5">Product Template</th>
                                            <th className="px-4 py-3.5 text-center">Interest (APY)</th>
                                            <th className="px-4 py-3.5 text-right">Available Balance</th>
                                            <th className="px-4 py-3.5 text-right">Ledger Balance</th>
                                            <th className="px-4 py-3.5 text-center">Status</th>
                                            <th className="px-4 py-3.5 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                        {filteredSavingsAccounts.map((acc) => {
                                            const holderClientId = acc.holders?.[0]?.client_id || (acc as any).primary_client_id;
                                            const client = clients.find((c) => c.id === holderClientId);
                                            const clientName = client
                                                ? (client.client_type_code === "CORP" ? client.f_name : `${client.f_name} ${client.l_name || ""}`.trim())
                                                : (clientMap.get(holderClientId) || "Client");
                                            const prod = accountProducts.find((p) => p.id === acc.account_product_id) || products.find((p) => p.id === acc.account_product_id);
                                            const rate = prod?.interest_rate || "0.0";

                                            return (
                                                <tr key={acc.id} className="hover:bg-slate-50/80 transition">
                                                    <td className="px-4 py-3 font-mono font-bold text-slate-900">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-emerald-600">📖</span>
                                                            <Link
                                                                to={`/accounts/${acc.id}`}
                                                                className="hover:text-emerald-700 hover:underline"
                                                            >
                                                                {acc.account_number}
                                                            </Link>
                                                        </div>
                                                        <span className="text-[10px] text-slate-400 font-sans block mt-0.5">
                                                            Opened: {acc.opened_date || "Active"}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="font-semibold text-slate-900">{clientName}</div>
                                                        <div className="text-xs text-slate-400 flex items-center gap-1">
                                                            <span>{client?.client_number || "Client"}</span>
                                                            {client?.kyc_status_code && (
                                                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 text-slate-600">
                                                                    KYC: {client.kyc_status_code}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <span className="font-medium text-slate-800 text-xs">
                                                            {prod?.name || "Standard Savings Account"}
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 block font-mono">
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
                                                    <td className="px-4 py-3 text-right font-mono text-slate-800">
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
                                                                360° View
                                                            </Link>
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
                    <Card className="p-4 bg-white border border-slate-200 shadow-sm">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">Status Filter</label>
                                <Select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                >
                                    <option value="">All Statuses</option>
                                    {FIXED_DEPOSIT_STATUS_OPTIONS.map((s) => (
                                        <option key={s.code} value={s.code}>
                                            {s.label}
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div className="md:col-span-2">
                                <label className="block text-xs font-medium text-slate-600 mb-1">Search Certificate or Client</label>
                                <Input
                                    placeholder="Search certificate # or client name..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                        </div>
                    </Card>

                    {/* Table */}
                    <Card className="overflow-hidden border border-slate-200 bg-white shadow-sm">
                        {contractsLoading ? (
                            <div className="p-12 flex justify-center"><Spinner /></div>
                        ) : filteredContracts.length === 0 ? (
                            <Empty
                                title="No fixed deposit contracts"
                                description="No certificates found matching criteria. Click below to book a term deposit."
                                action={
                                    <Button onClick={handleOpenBookModal} variant="primary">
                                        Book Fixed Deposit
                                    </Button>
                                }
                            />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                    <thead className="bg-slate-50 text-xs uppercase font-semibold text-slate-600">
                                        <tr>
                                            <th className="px-4 py-3.5">Certificate #</th>
                                            <th className="px-4 py-3.5">Client</th>
                                            <th className="px-4 py-3.5 text-right">Principal Amount</th>
                                            <th className="px-4 py-3.5 text-center">Rate (% p.a.)</th>
                                            <th className="px-4 py-3.5 text-center">Tenure</th>
                                            <th className="px-4 py-3.5">Maturity Date</th>
                                            <th className="px-4 py-3.5 text-right">Accrued Interest</th>
                                            <th className="px-4 py-3.5 text-center">Status</th>
                                            <th className="px-4 py-3.5 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                        {filteredContracts.map((fd) => {
                                            const client = clients.find((c) => c.id === fd.client_id);
                                            const isMatured = new Date(fd.maturity_date) <= new Date();

                                            return (
                                                <tr key={fd.id} className="hover:bg-slate-50/80 transition">
                                                    <td className="px-4 py-3.5 font-mono font-bold text-emerald-800">
                                                        <span>{fd.certificate_number}</span>
                                                        <span className="block text-[10px] text-slate-400 font-normal">
                                                            Start: {fd.start_date}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3.5">
                                                        <Link
                                                            to={`/clients/${fd.client_id}`}
                                                            className="font-medium text-slate-900 hover:text-emerald-700 transition block"
                                                        >
                                                            {client ? `${client.f_name} ${client.l_name || ""}` : fd.client_id.slice(0, 8)}
                                                        </Link>
                                                        <span className="text-[11px] text-slate-400">
                                                            {client?.client_number || ""}
                                                        </span>
                                                    </td>

                                                    <td className="px-4 py-3.5 text-right font-mono font-bold text-slate-900">
                                                        {formatBalance(fd.principal_amount, fd.currency_code)}
                                                    </td>

                                                    <td className="px-4 py-3.5 text-center font-semibold text-emerald-700">
                                                        {fd.interest_rate}%
                                                    </td>

                                                    <td className="px-4 py-3.5 text-center font-medium text-slate-700">
                                                        {fd.term_months} mos
                                                    </td>

                                                    <td className="px-4 py-3.5 text-xs text-slate-700">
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
                                                                    title="Calculate daily interest accrual"
                                                                >
                                                                    Accrue
                                                                </button>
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
                                                                        title="Liquidate / Payout"
                                                                    >
                                                                        Liquidate
                                                                    </button>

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
                                                                        className="px-2 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded transition"
                                                                        title="Rollover into new term"
                                                                    >
                                                                        Rollover
                                                                    </button>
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
                            <h2 className="text-lg font-bold text-slate-900">Savings & Deposit Product Packages</h2>
                            <p className="text-xs text-slate-500">Tiered interest pricing, term brackets & early liquidation penalty policies</p>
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
                            + Create Deposit Product
                        </Button>
                    </div>

                    {productsLoading ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : products.length === 0 ? (
                        <Empty
                            title="No deposit products configured"
                            description="Create product offerings for savings accounts and term certificates."
                        />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {products.map((p) => (
                                <Card key={p.id} className="p-5 bg-white border border-slate-200 shadow-sm flex flex-col justify-between">
                                    <div>
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                    {p.code}
                                                </span>
                                                <h3 className="text-base font-bold text-slate-900 mt-1">{p.name}</h3>
                                            </div>
                                            <Badge color={p.is_active ? "green" : "gray"}>
                                                {p.is_active ? "Active" : "Disabled"}
                                            </Badge>
                                        </div>

                                        <p className="text-xs text-slate-500 mt-2 line-clamp-2">
                                            {p.description || "Deposit and savings package rules."}
                                        </p>

                                        <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs">
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Category:</span>
                                                <strong className="text-slate-800">{getDepositProductTypeLabel(p.product_type_code)}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Base Interest:</span>
                                                <strong className="text-emerald-700">{p.interest_rate}% p.a. ({p.interest_method_code})</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Compounding:</span>
                                                <strong className="text-slate-800">{p.compounding_frequency_code}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Min Opening:</span>
                                                <strong className="font-mono text-slate-900">{Number(p.minimum_opening_amount).toLocaleString()} {p.currency_code}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Default Tenure:</span>
                                                <strong className="text-slate-800">{p.default_term_months ? `${p.default_term_months} Months` : "Call / Demand"}</strong>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-500">Early Exit Penalty:</span>
                                                <strong className="text-rose-600">{p.early_withdrawal_penalty_rate ? `${p.early_withdrawal_penalty_rate}%` : "None"}</strong>
                                            </div>
                                            <div className="flex justify-between items-center">
                                                <span className="text-slate-500">Respective GL:</span>
                                                {p.gl_liability_account_id && glAccounts.find((g) => g.id === p.gl_liability_account_id) ? (
                                                    <span className="font-mono text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                        {glAccounts.find((g) => g.id === p.gl_liability_account_id)?.code} - {glAccounts.find((g) => g.id === p.gl_liability_account_id)?.name}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 italic">Auto GL Linked</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                                        <span className="text-[11px] text-slate-400">
                                            {p.currency_code} Deposit Package
                                        </span>
                                        {canEditProduct && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                onClick={() => handleOpenEditProduct(p)}
                                                className="text-xs text-indigo-700 hover:text-indigo-900 hover:bg-indigo-50 flex items-center gap-1 font-semibold py-1 px-2.5 rounded-lg border border-indigo-200 shadow-2xs"
                                            >
                                                <span>✏️</span>
                                                <span>Edit Product</span>
                                            </Button>
                                        )}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}

                    {/* CASA Savings Account Products Section */}
                    <div className="mt-8 pt-6 border-t border-slate-200">
                        <div className="flex justify-between items-center mb-4">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span>🏦</span>
                                    <span>Core Savings Passbook Products (CASA)</span>
                                </h3>
                                <p className="text-xs text-slate-500">
                                    Standard demand savings accounts with interest bearing and daily passbook ledger tracking
                                </p>
                            </div>
                        </div>

                        {accountProducts.filter((ap) => (ap.account_type_code || "").toUpperCase() === "SAVINGS").length === 0 ? (
                            <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-slate-500 text-xs text-center">
                                No CASA savings products defined yet. You can configure CASA products under the Accounts page.
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                {accountProducts
                                    .filter((ap) => (ap.account_type_code || "").toUpperCase() === "SAVINGS")
                                    .map((ap) => (
                                        <Card key={ap.id} className="p-5 bg-white border border-slate-200 shadow-sm flex flex-col justify-between hover:border-indigo-300 transition">
                                            <div>
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                            {ap.code}
                                                        </span>
                                                        <h4 className="text-base font-bold text-slate-900 mt-1">{ap.name}</h4>
                                                    </div>
                                                    <Badge color={ap.is_active ? "green" : "gray"}>
                                                        {ap.is_active ? "Active" : "Disabled"}
                                                    </Badge>
                                                </div>

                                                <p className="text-xs text-slate-500 mt-2 line-clamp-2">
                                                    {ap.description || "Core banking passbook savings account product."}
                                                </p>

                                                <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Account Type:</span>
                                                        <strong className="text-slate-800">SAVINGS (CASA)</strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Base APY Rate:</span>
                                                        <strong className="text-emerald-700">{ap.interest_rate}% p.a.</strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Min Balance:</span>
                                                        <strong className="font-mono text-slate-900">
                                                            {Number(ap.minimum_balance).toLocaleString()} {ap.currency_code || "RWF"}
                                                        </strong>
                                                    </div>
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-slate-500">Respective GL:</span>
                                                        {ap.gl_account_id && glAccounts.find((g) => g.id === ap.gl_account_id) ? (
                                                            <span className="font-mono text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                                {glAccounts.find((g) => g.id === ap.gl_account_id)?.code} - {glAccounts.find((g) => g.id === ap.gl_account_id)?.name}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400 italic">2020 Auto GL</span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                                                <span className="text-[11px] text-slate-400">CASA Template</span>
                                                {canEditProduct && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        onClick={() => handleOpenEditAccountProduct(ap)}
                                                        className="text-xs text-indigo-700 hover:text-indigo-900 hover:bg-indigo-50 flex items-center gap-1 font-semibold py-1 px-2.5 rounded-lg border border-indigo-200 shadow-2xs"
                                                    >
                                                        <span>✏️</span>
                                                        <span>Edit Product</span>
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
            <Modal open={openBookModal} title="Book Fixed Deposit Certificate" onClose={() => setOpenBookModal(false)}>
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
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded text-rose-700 text-xs font-medium">
                            ⚠️ No deposit products configured. You must configure a deposit product package before booking a contract.
                        </div>
                    )}
                    {formError && <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-xs">{formError}</div>}

                    {/* Customer Picker */}
                    <Field label="Client / Customer *">
                        <Select
                            value={bookForm.client_id}
                            onChange={(e) => handleClientChangeInBooking(e.target.value)}
                            required
                        >
                            <option value="">-- Select Customer --</option>
                            {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.f_name} {c.l_name || ""} ({c.client_number})
                                </option>
                            ))}
                        </Select>
                    </Field>

                    {/* Deposit Product */}
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Deposit Product *">
                            <Select
                                value={bookForm.deposit_product_id}
                                onChange={(e) => handleProductChangeInBooking(e.target.value)}
                                required
                            >
                                <option value="">-- Select Product --</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.interest_rate}% p.a.)
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Source Debit Account (Optional)">
                            <Select
                                value={bookForm.source_account_id || ""}
                                onChange={(e) => setBookForm({ ...bookForm, source_account_id: e.target.value })}
                            >
                                <option value="">Direct Cash / External Settlement</option>
                                {allAccounts
                                    .filter((a) => !bookForm.client_id || a.holders?.some((h) => h.client_id === bookForm.client_id))
                                    .map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.currency_code} - Bal: {Number(a.balance?.available_balance || 0).toLocaleString()})
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    </div>

                    {/* Principal Amount & Rate */}
                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Principal Amount *">
                            <Input
                                type="number"
                                step="any"
                                min="1000"
                                value={bookForm.principal_amount}
                                onChange={(e) => setBookForm({ ...bookForm, principal_amount: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label="Tenure (Months) *">
                            <Input
                                type="number"
                                min="1"
                                value={bookForm.term_months}
                                onChange={(e) => setBookForm({ ...bookForm, term_months: parseInt(e.target.value) || 12 })}
                                required
                            />
                        </Field>

                        <Field label="Interest Rate (% p.a.) *">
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
                        <Field label="Contract Start Date *">
                            <Input
                                type="date"
                                value={bookForm.start_date}
                                onChange={(e) => setBookForm({ ...bookForm, start_date: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label="Maturity Instruction">
                            <Select
                                value={bookForm.maturity_instruction_code}
                                onChange={(e) => setBookForm({ ...bookForm, maturity_instruction_code: e.target.value })}
                            >
                                {MATURITY_INSTRUCTION_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {m.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={bookForm.auto_renew || false}
                                onChange={(e) => setBookForm({ ...bookForm, auto_renew: e.target.checked })}
                                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span>Enable Automatic Rollover on Maturity</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenBookModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={bookMut.isPending || products.length === 0}>
                            {bookMut.isPending ? "Booking Certificate..." : "Confirm & Book Contract"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 2: CREATE DEPOSIT PRODUCT */}
            <Modal open={openProductModal} title="Create Deposit Product Package" onClose={() => setOpenProductModal(false)}>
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
                        <Field label="Product Code *">
                            <Input
                                placeholder="e.g. FD-12M, SAV-PLUS"
                                value={productForm.code || ""}
                                onChange={(e) => setProductForm({ ...productForm, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label="Category Type *">
                            <Select
                                value={productForm.product_type_code}
                                onChange={(e) => setProductForm({ ...productForm, product_type_code: e.target.value })}
                                required
                            >
                                {DEPOSIT_PRODUCT_TYPE_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>
                                        {d.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label="Product Name *">
                        <Input
                            placeholder="e.g. High Yield Fixed Deposit 12M"
                            value={productForm.name || ""}
                            onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label="General Ledger (GL) Control Account">
                        <Select
                            value={productForm.gl_liability_account_id || ""}
                            onChange={(e) => setProductForm({ ...productForm, gl_liability_account_id: e.target.value || undefined })}
                        >
                            <option value="">Auto-Assigned by Deposit Category (e.g. 2020 Savings / 2030 Fixed Deposits)</option>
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
                        <Field label="Base Rate (% p.a.) *">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={productForm.interest_rate || "0"}
                                onChange={(e) => setProductForm({ ...productForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label="Interest Method">
                            <Select
                                value={productForm.interest_method_code}
                                onChange={(e) => setProductForm({ ...productForm, interest_method_code: e.target.value })}
                            >
                                {INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {m.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Compounding">
                            <Select
                                value={productForm.compounding_frequency_code}
                                onChange={(e) => setProductForm({ ...productForm, compounding_frequency_code: e.target.value })}
                            >
                                {INTEREST_COMPOUNDING_FREQUENCY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Min Opening Amount">
                            <Input
                                type="number"
                                min="0"
                                value={productForm.minimum_opening_amount || "0"}
                                onChange={(e) => setProductForm({ ...productForm, minimum_opening_amount: e.target.value })}
                            />
                        </Field>

                        <Field label="Default Tenure (Months)">
                            <Input
                                type="number"
                                min="1"
                                value={productForm.default_term_months || "12"}
                                onChange={(e) => setProductForm({ ...productForm, default_term_months: parseInt(e.target.value) || 12 })}
                            />
                        </Field>

                        <Field label="Early Exit Penalty (%)">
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
                        <Button type="button" variant="ghost" onClick={() => setOpenProductModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={createProductMut.isPending}>Save Product</Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT DEPOSIT PRODUCT PACKAGE */}
            <Modal
                open={openEditProductModal}
                title={`Edit Deposit Product — ${editingProduct?.name || editingProduct?.code}`}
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
                        <Field label="Product Code">
                            <Input
                                value={editingProduct?.code || ""}
                                disabled
                                className="bg-slate-100 font-mono text-slate-500 cursor-not-allowed font-bold"
                            />
                        </Field>

                        <Field label="Category Type *">
                            <Select
                                value={editProductForm.product_type_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, product_type_code: e.target.value })}
                                required
                            >
                                {DEPOSIT_PRODUCT_TYPE_OPTIONS.map((d) => (
                                    <option key={d.code} value={d.code}>
                                        {d.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label="Product Name *">
                        <Input
                            placeholder="e.g. High Yield Fixed Deposit 12M"
                            value={editProductForm.name || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label="Description">
                        <Input
                            placeholder="Product notes, features, and target customer segment"
                            value={editProductForm.description || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                        />
                    </Field>

                    <Field label="General Ledger (GL) Control Account">
                        <Select
                            value={editProductForm.gl_liability_account_id || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, gl_liability_account_id: e.target.value || undefined })}
                        >
                            <option value="">Auto-Assigned by Category (e.g. 2020 Savings / 2030 Fixed Deposits)</option>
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
                        <Field label="Base Rate (% p.a.) *">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editProductForm.interest_rate || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label="Interest Method">
                            <Select
                                value={editProductForm.interest_method_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_method_code: e.target.value })}
                            >
                                {INTEREST_METHOD_OPTIONS.map((m) => (
                                    <option key={m.code} value={m.code}>
                                        {m.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Compounding">
                            <Select
                                value={editProductForm.compounding_frequency_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, compounding_frequency_code: e.target.value })}
                            >
                                {INTEREST_COMPOUNDING_FREQUENCY_OPTIONS.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                        <Field label="Min Opening Amount">
                            <Input
                                type="number"
                                min="0"
                                value={editProductForm.minimum_opening_amount || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, minimum_opening_amount: e.target.value })}
                            />
                        </Field>

                        <Field label="Min Balance">
                            <Input
                                type="number"
                                min="0"
                                value={editProductForm.minimum_balance || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, minimum_balance: e.target.value })}
                            />
                        </Field>

                        <Field label="Default Tenure (Mos)">
                            <Input
                                type="number"
                                min="1"
                                value={editProductForm.default_term_months || "12"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, default_term_months: parseInt(e.target.value) || 12 })}
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Early Exit Penalty (%)">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editProductForm.early_withdrawal_penalty_rate || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, early_withdrawal_penalty_rate: e.target.value })}
                            />
                        </Field>

                        <Field label="Currency">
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

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                        <div>
                            <span className="text-xs font-semibold text-slate-800 block">Product Active Status</span>
                            <span className="text-[11px] text-slate-500">Enable or disable new contracts and savings accounts under this product</span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                            <input
                                type="checkbox"
                                checked={editProductForm.is_active ?? true}
                                onChange={(e) => setEditProductForm({ ...editProductForm, is_active: e.target.checked })}
                                className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span className={editProductForm.is_active ? "text-emerald-700 font-bold" : "text-slate-500"}>
                                {editProductForm.is_active ? "Active" : "Disabled"}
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
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={updateProductMut.isPending}>
                            {updateProductMut.isPending ? "Updating Product..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT CASA SAVINGS ACCOUNT PRODUCT TEMPLATE */}
            <Modal
                open={openEditAccountProductModal}
                title={`Edit Savings Template — ${editingAccountProduct?.name || editingAccountProduct?.code}`}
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
                        <Field label="Product Code">
                            <Input
                                value={editingAccountProduct?.code || ""}
                                disabled
                                className="bg-slate-100 font-mono text-slate-500 cursor-not-allowed font-bold"
                            />
                        </Field>

                        <Field label="Account Type">
                            <Input
                                value={editingAccountProduct?.account_type_code || "SAVINGS"}
                                disabled
                                className="bg-slate-100 text-slate-500 cursor-not-allowed font-medium"
                            />
                        </Field>
                    </div>

                    <Field label="Product Name *">
                        <Input
                            placeholder="e.g. Standard Passbook Savings"
                            value={editAccountProductForm.name || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label="Description">
                        <Input
                            placeholder="Description and features"
                            value={editAccountProductForm.description || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, description: e.target.value })}
                        />
                    </Field>

                    <Field label="General Ledger (GL) Control Account">
                        <Select
                            value={editAccountProductForm.gl_account_id || ""}
                            onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, gl_account_id: e.target.value || undefined })}
                        >
                            <option value="">Auto-Assigned (2020 Customer Savings Deposits)</option>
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
                        <Field label="Interest Rate (% p.a.) *">
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editAccountProductForm.interest_rate || "0"}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label="Minimum Balance *">
                            <Input
                                type="number"
                                min="0"
                                value={editAccountProductForm.minimum_balance || "0"}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, minimum_balance: e.target.value })}
                                required
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                        <div>
                            <span className="text-xs font-semibold text-slate-800 block">Product Active Status</span>
                            <span className="text-[11px] text-slate-500">Enable or disable new accounts under this template</span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                            <input
                                type="checkbox"
                                checked={editAccountProductForm.is_active ?? true}
                                onChange={(e) => setEditAccountProductForm({ ...editAccountProductForm, is_active: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className={editAccountProductForm.is_active ? "text-indigo-700 font-bold" : "text-slate-500"}>
                                {editAccountProductForm.is_active ? "Active" : "Disabled"}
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
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={updateAccountProductMut.isPending}>
                            {updateAccountProductMut.isPending ? "Updating Template..." : "Save Changes"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 3: LIQUIDATE FIXED DEPOSIT */}
            <Modal
                open={openLiquidateModal}
                title={`Liquidate Fixed Deposit — ${selectedContract?.certificate_number}`}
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
                        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                            <div className="flex justify-between">
                                <span className="text-slate-500">Principal Deposit:</span>
                                <strong className="font-mono text-slate-900">{Number(selectedContract.principal_amount).toLocaleString()} {selectedContract.currency_code}</strong>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-slate-500">Accrued Interest:</span>
                                <strong className="font-mono text-emerald-700">+{Number(selectedContract.accrued_interest).toLocaleString(undefined, { minimumFractionDigits: 2 })} {selectedContract.currency_code}</strong>
                            </div>
                            <div className="flex justify-between border-t pt-1 font-semibold">
                                <span className="text-slate-700">Estimated Gross Payout:</span>
                                <span className="font-mono text-emerald-800">
                                    {(Number(selectedContract.principal_amount) + Number(selectedContract.accrued_interest)).toLocaleString(undefined, { minimumFractionDigits: 2 })} {selectedContract.currency_code}
                                </span>
                            </div>
                        </div>
                    )}

                    <Field label="Credit Payout Account *">
                        <Select
                            value={liquidateForm.payout_account_id}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, payout_account_id: e.target.value })}
                            required
                        >
                            <option value="">-- Select Customer Account --</option>
                            {allAccounts
                                .filter((a) => !selectedContract?.client_id || a.holders?.some((h) => h.client_id === selectedContract.client_id) || a.institution_id === selectedContract?.institution_id)
                                .map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.account_number} ({a.currency_code} - Current Bal: {Number(a.balance?.available_balance || 0).toLocaleString()})
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <Field label="Penalty Rate Override (%) (Leave blank for default)">
                        <Input
                            type="number"
                            step="0.01"
                            placeholder="e.g. 0.00 for no penalty waiver"
                            value={liquidateForm.penalty_rate_override ?? ""}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, penalty_rate_override: e.target.value ? Number(e.target.value) : undefined })}
                        />
                    </Field>

                    <Field label="Liquidation Remarks">
                        <Input
                            placeholder="e.g. Customer maturity payout"
                            value={liquidateForm.notes || ""}
                            onChange={(e) => setLiquidateForm({ ...liquidateForm, notes: e.target.value })}
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenLiquidateModal(false)}>Cancel</Button>
                        <Button type="submit" variant="danger" disabled={liquidateMut.isPending}>
                            {liquidateMut.isPending ? "Liquidating..." : "Authorize Liquidation"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 4: ROLLOVER FIXED DEPOSIT */}
            <Modal
                open={openRolloverModal}
                title={`Rollover Contract — ${selectedContract?.certificate_number}`}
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
                        <Field label="New Tenure (Months) *">
                            <Input
                                type="number"
                                min="1"
                                value={rolloverForm.new_term_months || "12"}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, new_term_months: parseInt(e.target.value) || 12 })}
                                required
                            />
                        </Field>

                        <Field label="New Interest Rate (% p.a.)">
                            <Input
                                type="number"
                                step="0.01"
                                placeholder={String(selectedContract?.interest_rate || "8.5")}
                                value={rolloverForm.new_interest_rate ?? ""}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, new_interest_rate: e.target.value ? Number(e.target.value) : undefined })}
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={rolloverForm.add_accrued_interest ?? true}
                                onChange={(e) => setRolloverForm({ ...rolloverForm, add_accrued_interest: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Capitalize Accrued Interest (Roll Principal + Accrued Interest)</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenRolloverModal(false)}>Cancel</Button>
                        <Button type="submit" variant="primary" disabled={rolloverMut.isPending}>
                            {rolloverMut.isPending ? "Rolling Over..." : "Confirm Rollover"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* ============================================================ */}
            {/* MODAL: OPEN SAVINGS ACCOUNT DIRECTLY (LOAN PATTERN)          */}
            {/* ============================================================ */}
            <Modal
                open={openSavingsModal}
                title="Open Savings Account & Issue Passbook"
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

                    <div className="p-3 bg-gradient-to-r from-emerald-50 via-teal-50/50 to-slate-50 border border-emerald-200/80 rounded-xl text-xs space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                            <span>🏛️</span>
                            <span>Core Banking Savings Passbook Onboarding</span>
                        </div>
                        <p className="text-emerald-700">
                            Savings accounts earn interest on daily cleared balances, are automatically mapped to General Ledger (2020 Customer Savings Deposits), and support instant funding via cash or CASA transfer.
                        </p>
                    </div>

                    {/* Step 1: Client Selection */}
                    <Field label="Account Holder / Primary Client *">
                        <Select
                            required
                            value={savingsForm.primary_client_id}
                            onChange={(e) => handleClientChangeInSavings(e.target.value)}
                        >
                            <option value="">Select Client...</option>
                            {clients.map((c) => {
                                const displayName = c.client_type_code === "CORP"
                                    ? c.f_name
                                    : `${c.f_name} ${c.l_name || ""}`.trim();
                                return (
                                    <option key={c.id} value={c.id}>
                                        {displayName} — {c.client_number} ({c.kyc_status_code || "ACTIVE"})
                                    </option>
                                );
                            })}
                        </Select>
                    </Field>

                    {/* Step 2: Savings Product Template Selection */}
                    <Field label="Savings Product Template *">
                        <Select
                            required
                            value={savingsForm.account_product_id}
                            onChange={(e) => handleSavingsProductChange(e.target.value)}
                        >
                            <option value="">Select Savings Product...</option>
                            {savingsProductList.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name} ({p.code}) — {p.interest_rate}% APY
                                </option>
                            ))}
                        </Select>
                    </Field>

                    {/* Live Dynamic Calculation & Terms Preview Card (Modeled after LoansPage preview) */}
                    {savingsForm.account_product_id && (() => {
                        const prod = savingsProductList.find((p) => p.id === savingsForm.account_product_id);
                        if (!prod) return null;
                        return (
                            <div className="p-3.5 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-slate-50 border border-emerald-200/90 rounded-xl text-xs space-y-2.5 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                                        <span>✨</span> Live Terms & Specifications
                                    </span>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        {prod.code}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-slate-700">
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Interest Rate (APY)</span>
                                        <span className="font-extrabold text-emerald-700 text-xs">
                                            {prod.interest_rate}% p.a.
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Compounding</span>
                                        <span className="font-bold text-slate-800 text-xs">
                                            {prod.compounding_frequency_code || "MONTHLY"}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Min Balance</span>
                                        <span className="font-bold text-slate-800 text-xs">
                                            {formatBalance(Number(prod.minimum_balance || 0), savingsForm.currency_code)}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">GL Control</span>
                                        <span className="font-bold text-indigo-700 text-xs">
                                            2020 (Savings Deposits)
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* Step 3: Financial Parameters & Funding Method */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label="Initial Opening Deposit *">
                            <Input
                                type="number"
                                min="0"
                                step="any"
                                required
                                value={savingsForm.initial_deposit}
                                onChange={(e) => setSavingsForm({ ...savingsForm, initial_deposit: e.target.value })}
                            />
                        </Field>

                        <Field label="Funding Method">
                            <Select
                                value={savingsForm.funding_method}
                                onChange={(e) => setSavingsForm({ ...savingsForm, funding_method: e.target.value as any, source_account_id: "" })}
                            >
                                <option value="CASH">💵 Cash Counter Deposit (Teller Window)</option>
                                {canInternalTransfer && (
                                    <option value="TRANSFER">🔄 Debit from Existing Client Account</option>
                                )}
                            </Select>
                        </Field>
                    </div>

                    {/* Teller Till Cash Destination Notice */}
                    {savingsForm.funding_method === "CASH" && (
                        <div className="p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs space-y-1">
                            <div className="flex items-center justify-between font-bold text-amber-900">
                                <div className="flex items-center gap-1.5">
                                    <span>🏦</span>
                                    <span>Teller Cash Drawer Destination</span>
                                </div>
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${myTill?.has_active_session ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                    {myTill?.has_active_session ? "● Shift Session Active" : "Till Shift Ready"}
                                </span>
                            </div>
                            <p className="text-amber-800">
                                Cash initial deposit will be credited immediately to operating teller till{" "}
                                <strong>{myTill?.drawer_code ? `Till ${myTill.drawer_code}` : "Active Counter Drawer"}</strong>{" "}
                                {myTill?.drawer_name ? `(${myTill.drawer_name})` : ""}. Live till drawer balance and cash-in totals update automatically upon confirmation.
                            </p>
                            {myTill?.has_till && (
                                <div className="text-[11px] text-amber-900 font-mono pt-0.5 flex items-center justify-between">
                                    <span>Current Drawer Balance:</span>
                                    <strong>{formatBalance(myTill.balance)} {myTill.currency_code || "RWF"}</strong>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Source Account if TRANSFER is selected */}
                    {savingsForm.funding_method === "TRANSFER" && (
                        <Field label="Source Debit Account *">
                            <Select
                                required
                                value={savingsForm.source_account_id}
                                onChange={(e) => setSavingsForm({ ...savingsForm, source_account_id: e.target.value })}
                            >
                                <option value="">Select funding CASA account...</option>
                                {allAccounts
                                    .filter((a) => {
                                        if (!savingsForm.primary_client_id) return true;
                                        const matchesHolder = a.holders?.some((h) => h.client_id === savingsForm.primary_client_id);
                                        const matchesProp = (a as any).primary_client_id === savingsForm.primary_client_id || (a as any).client_id === savingsForm.primary_client_id;
                                        return matchesHolder || matchesProp;
                                    })
                                    .map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}) • Avail: {formatBalance(Number(a.balance?.available_balance || 0), a.currency_code)}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    )}

                    {/* Step 4: Operating Branch & Account Number */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label="Operating Branch">
                            <Select
                                value={savingsForm.branch_id}
                                onChange={(e) => setSavingsForm({ ...savingsForm, branch_id: e.target.value })}
                            >
                                <option value="">Head Office / Main Branch</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name} ({b.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Account Number (Leave blank to auto-generate)">
                            <Input
                                placeholder="Auto-generated core banking number"
                                value={savingsForm.account_number}
                                onChange={(e) => setSavingsForm({ ...savingsForm, account_number: e.target.value })}
                            />
                        </Field>
                    </div>

                    <Field label="Passbook / Account Opening Notes">
                        <Input
                            placeholder="e.g. Regular monthly target savings opened at branch counter"
                            value={savingsForm.notes}
                            onChange={(e) => setSavingsForm({ ...savingsForm, notes: e.target.value })}
                        />
                    </Field>

                    <div className="flex justify-end gap-2.5 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenSavingsModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={openSavingsMut.isPending || savingsProductList.length === 0}
                            className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-semibold"
                        >
                            {openSavingsMut.isPending ? "Opening Savings Account..." : "Confirm & Open Savings Account"}
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
