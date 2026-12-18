import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AccountAPI } from "../api/accounts";
import { TellerAPI } from "../api/teller";
import { InstitutionAPI } from "../api/institution";
import { ClientAPI } from "../api/clients";
import { CurrencyAPI } from "../api/currencies";
import { GLAPI } from "../api/gl";
import { PaymentsAPI } from "../api/payments";
import { feesApi } from "../api/fees";
import { formatErrorMessage } from "../api/client";
import { useAuth, useToast, toast } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import { AccountSearchInput } from "../components/AccountSearchInput";
import { TransferReceiptModal, type TransferReceiptData } from "../components/TransferReceiptModal";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, MotionCard, StaggerContainer, StaggerItem } from "../components/ui";
import { motion, AnimatePresence } from "motion/react";
import {
    ACCOUNT_TYPE_OPTIONS,
    ACCOUNT_STATUS_OPTIONS_MAP,
    getAccountTypeLabel,
} from "../constants/cbsLookups";
import type { Account, AccountProduct, AccountOpenPayload, ChartOfAccount } from "../api/type";
import { useLanguage } from "../context";

export const AccountsPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
    const qc = useQueryClient();
    const { user } = useAuth();
    const { hasPermission, isAdmin, checkFinancialOperationAllowed, canOpenSavingsAccount, canInternalTransfer } = usePermissions();
    const canCreateAccount = isAdmin || hasPermission("ACCOUNT_ACCOUNT_CREATE") || canOpenSavingsAccount;
    const canCreateProduct = isAdmin || hasPermission("ACCOUNT_ACCOUNTPRODUCT_CREATE");
    const canEditProduct = isAdmin || hasPermission("ACCOUNT_ACCOUNTPRODUCT_UPDATE") || hasPermission("ACCOUNT_ACCOUNTPRODUCT_CREATE");
    const canBlockAccount = isAdmin || hasPermission("ACCOUNT_ACCOUNT_BLOCK") || hasPermission("ACCOUNT_ACCOUNT_UNBLOCK") || hasPermission("ACCOUNT_ACCOUNTLIMIT_CREATE");
    const canApproveAccount =
        isAdmin ||
        hasPermission("ACCOUNT_ACCOUNT_APPROVE") ||
        hasPermission("ACCOUNT_ACCOUNT_ACTIVATE");

    const [activeTab, setActiveTab] = useState<"accounts" | "products">("accounts");

    // Fetch institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );

    // Sync selected institution when loaded
    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            setSelectedInstId(institutions[0].id);
        }
    }, [institutions, selectedInstId]);

    // Fetch branches for selected institution
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", selectedInstId],
        queryFn: () => InstitutionAPI.listBranches(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch clients for dropdown / name resolution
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

    // Fetch account products
    const { data: products = [], isLoading: productsLoading } = useQuery({
        queryKey: ["account-products", selectedInstId],
        queryFn: () => AccountAPI.listProducts(selectedInstId),
        enabled: !!selectedInstId,
    });

    // Fetch Chart of Accounts for GL linking
    const { data: glAccounts = [] } = useQuery({
        queryKey: ["gl-accounts", selectedInstId],
        queryFn: () => GLAPI.listAccounts({ institution_id: selectedInstId, is_active: true }),
        enabled: !!selectedInstId,
    });

    // Fetch live teller till balance
    const { data: myTill } = useQuery({
        queryKey: ["my-till", user?.id],
        queryFn: () => TellerAPI.getMyTill(),
        enabled: !!user?.id,
    });


    // Filter states for accounts
    const [selectedBranchId, setSelectedBranchId] = useState<string>("");
    const [selectedType, setSelectedType] = useState<string>("");
    const [selectedStatus, setSelectedStatus] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Fetch accounts
    const { data: accounts = [], isLoading: accountsLoading } = useQuery({
        queryKey: [
            "accounts",
            selectedInstId,
            selectedBranchId,
            selectedType,
            selectedStatus,
        ],
        queryFn: () =>
            AccountAPI.list({
                institution_id: selectedInstId,
                branch_id: selectedBranchId || undefined,
                account_type: selectedType || undefined,
                status: selectedStatus || undefined,
                limit: 500,
            }),
        enabled: !!selectedInstId,
    });

    // Map clients for quick lookup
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

    // Map branches for quick lookup
    const branchMap = useMemo(() => {
        const map = new Map<string, string>();
        branches.forEach((b) => map.set(b.id, `${b.name} (${b.code})`));
        return map;
    }, [branches]);

    // Map products for quick lookup
    const productMap = useMemo(() => {
        const map = new Map<string, AccountProduct>();
        products.forEach((p) => map.set(p.id, p));
        return map;
    }, [products]);

    // Map GL accounts for quick lookup
    const glAccountMap = useMemo(() => {
        const map = new Map<string, ChartOfAccount>();
        glAccounts.forEach((g) => map.set(g.id, g));
        return map;
    }, [glAccounts]);

    // Filtered accounts by search (account #, client name/number, product, branch, GL, currency, type, ID)
    const filteredAccounts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return accounts;
        return accounts.filter((acc) => {
            const num = acc.account_number.toLowerCase();
            const curr = acc.currency_code.toLowerCase();
            const type = acc.account_type_code.toLowerCase();
            const typeLabel = getAccountTypeLabel(acc.account_type_code).toLowerCase();
            const clientInfo = acc.client_id ? (clientMap.get(acc.client_id) || "").toLowerCase() : "";
            const holders = (acc as { holders?: Array<{ client_id: string }> }).holders;
            const holderMatch = holders?.some((h) =>
                (clientMap.get(h.client_id) || "").toLowerCase().includes(q)
            );
            const product = acc.account_product_id ? productMap.get(acc.account_product_id) : undefined;
            const productText = product ? `${product.name} ${product.code}`.toLowerCase() : "";
            const branchText = acc.branch_id ? (branchMap.get(acc.branch_id) || "").toLowerCase() : "head office";
            const gl = acc.gl_account_id ? glAccountMap.get(acc.gl_account_id) : acc.gl_account;
            const glText = gl ? `${gl.code} ${gl.name}`.toLowerCase() : "";

            return (
                num.includes(q) ||
                curr.includes(q) ||
                type.includes(q) ||
                typeLabel.includes(q) ||
                clientInfo.includes(q) ||
                Boolean(holderMatch) ||
                productText.includes(q) ||
                branchText.includes(q) ||
                glText.includes(q) ||
                acc.id.toLowerCase().includes(q)
            );
        });
    }, [accounts, searchQuery, clientMap, productMap, branchMap, glAccountMap]);

    // Computed KPIs
    const kpiTotal = accounts.length;
    const kpiActive = accounts.filter((a) => a.status_code === "0" || a.status_code === "ACTIVE").length;
    const kpiFrozen = accounts.filter((a) => a.status_code === "FROZEN" || a.status_code === "BLOCKED").length;
    const kpiDormant = accounts.filter((a) => a.status_code === "3" || a.status_code === "1" || a.status_code === "DORMANT" || a.status_code === "INACTIVE").length;

    // --- Modal States ---
    const [openOpenModal, setOpenOpenModal] = useState(false);
    const [openProductModal, setOpenProductModal] = useState(false);
    const [openFreezeModal, setOpenFreezeModal] = useState(false);
    const [openBlockModal, setOpenBlockModal] = useState(false);
    const [openTransferModal, setOpenTransferModal] = useState(false);
    const [selectedAccountForAction, setSelectedAccountForAction] = useState<Account | null>(null);

    // Quick Transfer States
    const [transferSourceAccount, setTransferSourceAccount] = useState<Account | null>(null);
    const [sourceAccountNumberInput, setSourceAccountNumberInput] = useState<string>("");
    const [destAccountNumberInput, setDestAccountNumberInput] = useState<string>("");
    const [transferAmount, setTransferAmount] = useState<number | "">("");
    const [transferNotes, setTransferNotes] = useState<string>("");
    const [transferError, setTransferError] = useState<string | null>(null);
    const [showTransferReceiptModal, setShowTransferReceiptModal] = useState<boolean>(false);
    const [transferReceiptData, setTransferReceiptData] = useState<TransferReceiptData | null>(null);

    const resolvedSourceAccount = useMemo(() => {
        if (transferSourceAccount) return transferSourceAccount;
        const q = sourceAccountNumberInput.trim().toLowerCase();
        if (!q) return null;
        return accounts.find((a) => a.account_number.toLowerCase() === q || a.id.toLowerCase() === q) || null;
    }, [accounts, transferSourceAccount, sourceAccountNumberInput]);

    const resolvedDestAccount = useMemo(() => {
        const q = destAccountNumberInput.trim().toLowerCase();
        if (!q) return null;
        return accounts.find((a) => a.account_number.toLowerCase() === q || a.id.toLowerCase() === q) || null;
    }, [accounts, destAccountNumberInput]);

    const [formError, setFormError] = useState<string | null>(null);
    const [actionReason, setActionReason] = useState("");
    const [blockAmountInput, setBlockAmountInput] = useState("");

    // Open Account Form State
    const [openForm, setOpenForm] = useState<AccountOpenPayload>({
        institution_id: selectedInstId,
        branch_id: "",
        account_type_code: "SAVINGS",
        account_product_id: "",
        gl_account_id: "",
        currency_code: "RWF",
        primary_client_id: "",
        account_number: "",
        initial_deposit: "0",
        notes: "",
    });
    const [fundingMethod, setFundingMethod] = useState<"CASH" | "TRANSFER">("CASH");
    const [sourceAccountId, setSourceAccountId] = useState<string>("");

    // Create Product Form State
    const [productForm, setProductForm] = useState<Partial<AccountProduct>>({
        institution_id: selectedInstId,
        account_type_code: "SAVINGS",
        gl_account_id: "",
        code: "",
        name: "",
        description: "",
        currency_code: "RWF",
        interest_rate: "0",
        minimum_balance: "0",
        overdraft_allowed: false,
        overdraft_limit: "0",
        is_active: true,
    });

    // Open Account Mutation
    const openAccountMut = useMutation({
        mutationFn: (payload: AccountOpenPayload) => {
            if (!payload.account_product_id || products.length === 0) {
                const msg = "Cannot open bank account: An account product is required. Please create an account product first.";
                setFormError(msg);
                throw new Error(msg);
            }
            return AccountAPI.open(payload);
        },
        onSuccess: (newAcc: any) => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            qc.invalidateQueries({ queryKey: ["my-till"] });
            qc.invalidateQueries({ queryKey: ["tellerDrawers"] });
            qc.invalidateQueries({ queryKey: ["tellerSessions"] });
            qc.invalidateQueries({ queryKey: ["tellerTransactions"] });
            qc.invalidateQueries({ queryKey: ["drawers"] });
            qc.invalidateQueries({ queryKey: ["sessions"] });
            qc.invalidateQueries({ queryKey: ["teller-transactions"] });
            toast.success(translate("Account Provisioned"), `Account #${newAcc?.account_number || ""} has been opened successfully.`);
            setOpenOpenModal(false);
            setFormError(null);
            setFundingMethod("CASH");
            setSourceAccountId("");
            setOpenForm({
                institution_id: selectedInstId,
                branch_id: "",
                account_type_code: "SAVINGS",
                account_product_id: "",
                gl_account_id: "",
                currency_code: "RWF",
                primary_client_id: "",
                account_number: "",
                initial_deposit: "0",
                notes: "",
            });
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Failed to Open Account"), msg);
        },
    });

    // Create Product Mutation
    const createProductMut = useMutation({
        mutationFn: (payload: Partial<AccountProduct>) => AccountAPI.createProduct(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account-products"] });
            toast.success(translate("Product Created"), translate("New account product definition saved to catalogue."));
            setOpenProductModal(false);
            setFormError(null);
            setProductForm({
                institution_id: selectedInstId,
                account_type_code: "SAVINGS",
                gl_account_id: "",
                code: "",
                name: "",
                description: "",
                currency_code: "RWF",
                interest_rate: "0",
                minimum_balance: "0",
                overdraft_allowed: false,
                overdraft_limit: "0",
                is_active: true,
            });
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Product Creation Error"), msg);
        },
    });

    // Edit Product State & Mutation
    const [editingProduct, setEditingProduct] = useState<AccountProduct | null>(null);
    const [openEditProductModal, setOpenEditProductModal] = useState(false);
    const [editProductForm, setEditProductForm] = useState<Partial<AccountProduct>>({});

    const updateProductMut = useMutation({
        mutationFn: ({ productId, payload }: { productId: string; payload: Partial<AccountProduct> }) =>
            AccountAPI.updateProduct(productId, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["account-products"] });
            toast.success(translate("Product Updated"), translate("Product parameters and GL link have been updated."));
            setOpenEditProductModal(false);
            setEditingProduct(null);
            setFormError(null);
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Product Update Failed"), msg);
        },
    });

    const handleOpenEditProduct = (prod: AccountProduct) => {
        setEditingProduct(prod);
        setEditProductForm({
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
        setOpenEditProductModal(true);
    };

    // Freeze Mutation
    const freezeMut = useMutation({
        mutationFn: ({ id, reason }: { id: string; reason: string }) => AccountAPI.freeze(id, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.warning(translate("Account Frozen"), translate("Account has been placed under freeze. Operations are restricted."));
            setOpenFreezeModal(false);
            setActionReason("");
            setFormError(null);
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Freeze Operation Failed"), msg);
        },
    });

    // Unfreeze Mutation
    const unfreezeMut = useMutation({
        mutationFn: (id: string) => AccountAPI.unfreeze(id),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.success(translate("Account Unfrozen"), translate("Account has been returned to ACTIVE status."));
            setFormError(null);
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Unfreeze Failed"), msg);
        },
    });

    // Block Amount Mutation
    const blockMut = useMutation({
        mutationFn: ({ id, amount, reason }: { id: string; amount: string; reason: string }) =>
            AccountAPI.blockAmount(id, { amount, reason }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.warning(translate("Hold Lien Applied"), translate("Hold lien placed on account funds."));
            setOpenBlockModal(false);
            setBlockAmountInput("");
            setActionReason("");
            setFormError(null);
        },
        onError: (e: any) => {
            const msg = formatErrorMessage(e);
            setFormError(msg);
            toast.error(translate("Hold Placement Failed"), msg);
        },
    });

    const approveAccountMut = useMutation({
        mutationFn: (accountId: string) => AccountAPI.approve(accountId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.success(translate("Account Approved"), translate("Account opening approved! Status is now ACTIVE."));
        },
        onError: (e: any) => {
            toast.error(translate("Approval Failed"), formatErrorMessage(e));
        },
    });

    const rejectAccountMut = useMutation({
        mutationFn: ({ accountId, reason }: { accountId: string; reason: string }) =>
            AccountAPI.reject(accountId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.info(translate("Application Rejected"), translate("Account application has been marked as REJECTED."));
        },
        onError: (e: any) => {
            toast.error(translate("Rejection Error"), formatErrorMessage(e));
        },
    });

    // Fee Definitions & Dynamic Tariff Calculations for Quick Transfer
    const { data: feeDefinitions = [] } = useQuery({
        queryKey: ["fees", "definitions", selectedInstId],
        queryFn: () => feesApi.getDefinitions({ is_active: true }),
        enabled: !!selectedInstId,
    });

    const quickTransferFeeDef = useMemo(() => {
        if (!resolvedSourceAccount) return null;
        const curr = (resolvedSourceAccount.currency_code || "RWF").toUpperCase();
        return (
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && f.code.includes("INTERNAL_TRANSFER")
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && f.code.includes("INTERNAL_TRANSFER")
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && f.category_code === "TRANSACTION" && f.code.includes("TRANSFER")
            ) ||
            null
        );
    }, [feeDefinitions, resolvedSourceAccount]);

    const { data: calculatedTransferFee, isLoading: isCalculatingFee } = useQuery({
        queryKey: ["fees", "calculate-quick-transfer", quickTransferFeeDef?.id, transferAmount, resolvedSourceAccount?.currency_code],
        queryFn: async () => {
            if (!transferAmount || Number(transferAmount) <= 0) return null;
            return feesApi.calculate({
                fee_definition_id: quickTransferFeeDef?.id,
                fee_definition_code: quickTransferFeeDef?.code || "INTERNAL_TRANSFER_FEE",
                amount: Number(transferAmount),
                currency_code: resolvedSourceAccount?.currency_code || "RWF",
                category_code: quickTransferFeeDef?.category_code || "TRANSACTION",
            });
        },
        enabled: !!transferAmount && Number(transferAmount) > 0,
    });

    const quickTransferMut = useMutation({
        mutationFn: async () => {
            const check = checkFinancialOperationAllowed("execute fund transfers");
            if (!check.allowed) {
                toast.error(translate("Operation Prohibited"), check.message);
                throw new Error(check.message);
            }
            if (!resolvedSourceAccount) throw new Error("Please enter a valid source account number");
            if (!resolvedDestAccount) throw new Error("Please enter a valid destination account number");
            if (resolvedSourceAccount.id === resolvedDestAccount.id) {
                throw new Error("Source and destination accounts must be different");
            }
            if (!transferAmount || Number(transferAmount) <= 0) {
                throw new Error("Transfer amount must be greater than zero");
            }

            return PaymentsAPI.createTransfer({
                institution_id: selectedInstId,
                from_account_id: resolvedSourceAccount.id,
                to_account_id: resolvedDestAccount.id,
                amount: Number(transferAmount),
                fee_amount: calculatedTransferFee?.total_fee !== undefined ? Number(calculatedTransferFee.total_fee) : undefined,
                currency_code: resolvedSourceAccount.currency_code,
                transfer_type_code: "INTERNAL",
                external_reference: transferNotes ? `TRF: ${transferNotes}` : undefined,
                created_by: user?.id,
                internal_details: {
                    same_institution: true,
                    same_branch: false,
                    notes: transferNotes || `Internal transfer from ${resolvedSourceAccount.account_number} to ${resolvedDestAccount.account_number}`,
                },
            });
        },
        onSuccess: (res: any) => {
            qc.invalidateQueries({ queryKey: ["accounts"] });
            qc.invalidateQueries({ queryKey: ["transfers"] });
            qc.invalidateQueries({ queryKey: ["gl-transactions"] });
            const amountFormatted = Number(transferAmount).toLocaleString();
            const curr = resolvedSourceAccount?.currency_code || "RWF";
            const feeAmt = Number(calculatedTransferFee?.total_fee ?? res?.fee_amount ?? 0);
            const refNumber = res?.external_reference || res?.reference_number || (res?.id ? `TRF-${String(res.id).slice(0, 8).toUpperCase()}` : `TRF-${Date.now()}`);

            toast.info(
                translate("Transfer Submitted for Approval"),
                `Transfer of ${amountFormatted} ${curr} from #${resolvedSourceAccount?.account_number} to #${resolvedDestAccount?.account_number} is awaiting supervisor approval. Reference: ${refNumber}`
            );
            setOpenTransferModal(false);

            // Populate and launch transfer receipt modal
            setTransferReceiptData({
                referenceNumber: refNumber,
                transferId: res?.id,
                transactionId: res?.transaction_id,
                date: res?.created_at || new Date().toISOString(),
                transferType: "INTERNAL",
                sourceAccountNumber: resolvedSourceAccount?.account_number || sourceAccountNumberInput,
                sourceAccountType: resolvedSourceAccount?.account_type_code,
                sourceClientName: resolvedSourceAccount?.client_id ? clientMap.get(resolvedSourceAccount.client_id) : undefined,
                destAccountNumber: resolvedDestAccount?.account_number || destAccountNumberInput,
                destAccountType: resolvedDestAccount?.account_type_code,
                destClientName: resolvedDestAccount?.client_id ? clientMap.get(resolvedDestAccount.client_id) : undefined,
                amount: Number(transferAmount),
                fee: feeAmt,
                currency: curr,
                narration: transferNotes || `Internal transfer from ${resolvedSourceAccount?.account_number} to ${resolvedDestAccount?.account_number}`,
                status: res?.status_code || "COMPLETED",
                operatorName: user?.username || "Authorized Officer",
                institutionName: institutions.find((i) => i.id === selectedInstId)?.name || "DOEZ CORE BANKING",
                institutionLogo: user?.institution_logo || institutions.find((i) => i.id === selectedInstId)?.logo,
            });
            setShowTransferReceiptModal(true);

            setTransferSourceAccount(null);
            setSourceAccountNumberInput("");
            setDestAccountNumberInput("");
            setTransferAmount("");
            setTransferNotes("");
            setTransferError(null);
        },
        onError: (err: any) => {
            const msg = formatErrorMessage(err);
            setTransferError(msg);
            toast.error(translate("Transfer Failed"), msg);
        },
    });

    const handleOpenModalOpen = () => {
        if (products.length === 0) {
            toast.warning(translate("Cannot Open Account"), translate("No account products configured. Please create an account product (e.g. Current, Savings) first."));
            return;
        }
        setOpenForm({
            institution_id: selectedInstId,
            branch_id: branches[0]?.id || "",
            account_type_code: "SAVINGS",
            account_product_id: products[0]?.id || "",
            currency_code: institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
            primary_client_id: clients[0]?.id || "",
            account_number: "",
            initial_deposit: "0",
            notes: "",
        });
        setFormError(null);
        setOpenOpenModal(true);
    };

    const handleOpenProductModal = () => {
        setProductForm({
            institution_id: selectedInstId,
            account_type_code: "SAVINGS",
            code: "",
            name: "",
            description: "",
            currency_code: institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
            interest_rate: "0",
            minimum_balance: "0",
            overdraft_allowed: false,
            overdraft_limit: "0",
            is_active: true,
        });
        setFormError(null);
        setOpenProductModal(true);
    };

    const handleProductSelectChange = (prodId: string) => {
        const prod = productMap.get(prodId);
        if (prod) {
            setOpenForm((prev) => ({
                ...prev,
                account_product_id: prod.id,
                account_type_code: prod.account_type_code,
                currency_code: prod.currency_code || prev.currency_code,
            }));
        } else {
            setOpenForm((prev) => ({ ...prev, account_product_id: "" }));
        }
    };

    const renderStatusBadge = (status: string) => {
        switch (status) {
            case "0":
            case "ACTIVE":
                return <Badge color="green">{translate("0 - Active")}</Badge>;
            case "1":
            case "INACTIVE":
                return <Badge color="yellow">{translate("1 - Inactive")}</Badge>;
            case "2":
            case "CLOSED":
                return <Badge color="gray">{translate("2 - Closed")}</Badge>;
            case "3":
            case "DORMANT":
                return <Badge color="amber">{translate("3 - Dormant")}</Badge>;
            case "4":
            case "EXPIRED":
                return <Badge color="red">{translate("4 - Expired")}</Badge>;
            case "5":
            case "MATURED":
                return <Badge color="blue">{translate("5 - Matured")}</Badge>;
            case "9":
            case "DELETED":
                return <Badge color="red">{translate("9 - Deleted")}</Badge>;
            case "PENDING":
            case "PENDING_APPROVAL":
                return <Badge color="yellow">{translate("Pending Approval")}</Badge>;
            case "REJECTED":
                return <Badge color="red">{translate("Rejected")}</Badge>;
            case "FROZEN":
                return <Badge color="red">{translate("Frozen")}</Badge>;
            case "BLOCKED":
                return <Badge color="red">{translate("Blocked")}</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="accounts-page p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header Hero */}
            <div className="accounts-surface-no-dark-border flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200/90 shadow-sm">
                <div>
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-800 text-white flex items-center justify-center text-lg sm:text-xl shadow-md shadow-indigo-600/20 font-bold shrink-0">
                            💳
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                                {translate("Accounts & Deposit Management")}</h1>
                            <p className="text-xs text-slate-500 mt-0.5">
                                {translate("Current, savings, fixed deposits, credit limits & account lifecycle operations")}</p>
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-full sm:w-auto sm:min-w-[190px]">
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

                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                        {canCreateProduct && (
                            <Button
                                onClick={handleOpenProductModal}
                                variant="ghost"
                                className="flex-1 sm:flex-none justify-center text-xs"
                            >
                                {translate("+ New Product")}</Button>
                        )}

                        {canCreateAccount && (
                            <Button
                                onClick={() => {
                                    const savingsProd = products.find((p) => p.account_type_code === "SAVINGS") || products[0];
                                    setOpenForm({
                                        institution_id: selectedInstId,
                                        branch_id: branches[0]?.id || "",
                                        account_type_code: "SAVINGS",
                                        account_product_id: savingsProd?.id || "",
                                        gl_account_id: savingsProd?.gl_account_id || "",
                                        currency_code: savingsProd?.currency_code || institutions.find((i) => i.id === selectedInstId)?.currency_code || "RWF",
                                        primary_client_id: clients[0]?.id || "",
                                        account_number: "",
                                        initial_deposit: String(savingsProd?.minimum_balance && Number(savingsProd.minimum_balance) > 0 ? savingsProd.minimum_balance : "50000"),
                                        notes: "Savings Account opened via Customer Onboarding",
                                    });
                                    setFundingMethod("CASH");
                                    setSourceAccountId("");
                                    setFormError(null);
                                    setOpenOpenModal(true);
                                }}
                                disabled={products.length === 0}
                                title={products.length === 0 ? translate("Cannot open savings account: No account products configured. Please create an account product first.") : translate("")}
                                className={`flex-1 sm:flex-none justify-center flex items-center gap-2 text-xs py-2 px-3 sm:px-4 font-semibold ${products.length === 0
                                    ? "opacity-50 cursor-not-allowed bg-slate-300 text-slate-500 shadow-none"
                                    : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/25"
                                    }`}
                            >
                                <span>➕</span>
                                <span>{translate("Open Savings")}</span>
                            </Button>
                        )}

                        {canInternalTransfer && (
                            <Button
                                variant="secondary"
                                onClick={() => {
                                    setTransferSourceAccount(null);
                                    setSourceAccountNumberInput("");
                                    setDestAccountNumberInput("");
                                    setTransferAmount("");
                                    setTransferNotes("");
                                    setTransferError(null);
                                    setOpenTransferModal(true);
                                }}
                                className="flex-1 sm:flex-none justify-center text-xs flex items-center gap-1.5 border-emerald-300 text-emerald-800 bg-emerald-50 hover:bg-emerald-100 font-semibold"
                            >
                                <span>⚡</span>
                                <span>{translate("Transfer Between Accounts")}</span>
                            </Button>
                        )}

                        {canCreateAccount && (
                            <Button
                                onClick={handleOpenModalOpen}
                                disabled={products.length === 0}
                                title={products.length === 0 ? translate("Cannot open account: No account products exist. Please create an account product first.") : translate("")}
                                className={`flex-1 sm:flex-none justify-center text-xs ${products.length === 0 ? "opacity-50 cursor-not-allowed bg-slate-300 text-slate-500 shadow-none" : ""}`}
                                variant="primary"
                            >
                                {translate("+ Open Account")}</Button>
                        )}
                    </div>
                </div>
            </div>

            {/* No Products Warning Banner */}
            {products.length === 0 && !productsLoading && (
                <div className="p-3.5 sm:p-4 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs shadow-sm">
                    <div className="flex items-center gap-2.5">
                        <span className="text-xl">⚠️</span>
                        <div>
                            <p className="font-bold text-sm text-amber-950">{translate("No Account Products Configured")}</p>
                            <p className="text-amber-800 mt-0.5">
                                {translate("Bank accounts cannot be opened until at least one account product (e.g. Current, Savings, Deposit) is configured for this institution.")}</p>
                        </div>
                    </div>
                    {canCreateProduct && (
                        <Button
                            onClick={handleOpenProductModal}
                            className="bg-amber-600 hover:bg-amber-700 text-white text-xs py-1.5 px-3 font-semibold whitespace-nowrap shadow-sm w-full md:w-auto justify-center"
                        >
                            {translate("+ Create Account Product")}</Button>
                    )}
                </div>
            )}

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="initiating financial account postings" />

            {/* KPI Metrics */}
            <StaggerContainer className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
                <StaggerItem>
                    <MotionCard hoverLift className="accounts-surface-no-dark-border p-3 sm:p-4 bg-white border border-slate-200/80 shadow-xs">
                        <p className="text-[10px] sm:text-xs font-medium text-slate-500 uppercase tracking-wider truncate">{translate("Total Accounts")}</p>
                        <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">{kpiTotal}</p>
                        <p className="text-[10px] sm:text-[11px] text-slate-400 mt-0.5 truncate">{translate("Under selected institution")}</p>
                    </MotionCard>
                </StaggerItem>
                <StaggerItem>
                    <MotionCard hoverLift className="accounts-surface-no-dark-border p-3 sm:p-4 bg-white border border-slate-200/80 shadow-xs">
                        <p className="text-[10px] sm:text-xs font-medium text-emerald-600 dark:text-emerald-300 uppercase tracking-wider truncate">{translate("Active & Operating")}</p>
                        <p className="text-xl sm:text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-1">{kpiActive}</p>
                        <p className="text-[10px] sm:text-[11px] text-emerald-600/80 dark:text-emerald-300/80 mt-0.5 truncate">{translate("Normal debit & credit")}</p>
                    </MotionCard>
                </StaggerItem>
                <StaggerItem>
                    <MotionCard hoverLift className="accounts-surface-no-dark-border p-3 sm:p-4 bg-white border border-slate-200/80 shadow-xs">
                        <p className="text-[10px] sm:text-xs font-medium text-rose-600 dark:text-rose-300 uppercase tracking-wider truncate">{translate("Frozen / Blocked")}</p>
                        <p className="text-xl sm:text-2xl font-bold text-rose-700 dark:text-rose-300 mt-1">{kpiFrozen}</p>
                        <p className="text-[10px] sm:text-[11px] text-rose-600/80 dark:text-rose-300/80 mt-0.5 truncate">{translate("Restricted operations")}</p>
                    </MotionCard>
                </StaggerItem>
                <StaggerItem>
                    <MotionCard hoverLift className="accounts-surface-no-dark-border p-3 sm:p-4 bg-white border border-slate-200/80 shadow-xs">
                        <p className="text-[10px] sm:text-xs font-medium text-amber-600 dark:text-amber-300 uppercase tracking-wider truncate">{translate("Dormant / Inactive")}</p>
                        <p className="text-xl sm:text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">{kpiDormant}</p>
                        <p className="text-[10px] sm:text-[11px] text-amber-600/80 dark:text-amber-300/80 mt-0.5 truncate">{translate("Requires re-activation")}</p>
                    </MotionCard>
                </StaggerItem>
            </StaggerContainer>

            {/* Navigation Tabs */}
            <div className="flex border-b border-slate-200 gap-2 overflow-x-auto whitespace-nowrap pb-px">
                {[
                    { id: "accounts" as const, label: `Accounts Directory (${accounts.length})` },
                    { id: "products" as const, label: `Product Catalogue (${products.length})` },
                ].map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`relative pb-3 px-3 sm:px-4 text-xs sm:text-sm font-semibold transition whitespace-nowrap shrink-0 ${activeTab === tab.id
                            ? "text-indigo-600"
                            : "text-slate-500 hover:text-slate-800"
                            }`}
                    >
                        {tab.label}
                        {activeTab === tab.id && (
                            <motion.div
                                layoutId="activeAccountsTab"
                                className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full"
                                transition={{ type: "spring", stiffness: 450, damping: 30 }}
                            />
                        )}
                    </button>
                ))}
            </div>

            {/* TAB 1: ACCOUNTS DIRECTORY */}
            {activeTab === "accounts" && (
                <div className="space-y-4">
                    {/* Filter Toolbar */}
                    <Card className="accounts-surface-no-dark-border p-3.5 sm:p-4 bg-white border border-slate-200 shadow-sm">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">{translate("Filter by Branch")}</label>
                                <Select
                                    value={selectedBranchId}
                                    onChange={(e) => setSelectedBranchId(e.target.value)}
                                >
                                    <option value="">{translate("All Branches")}</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name} ({b.code})
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">{translate("Account Type")}</label>
                                <Select
                                    value={selectedType}
                                    onChange={(e) => setSelectedType(e.target.value)}
                                >
                                    <option value="">{translate("All Types")}</option>
                                    {ACCOUNT_TYPE_OPTIONS.map((t) => (
                                        <option key={t.code} value={t.code}>
                                            {translate(t.label)}
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">{translate("Status")}</label>
                                <Select
                                    value={selectedStatus}
                                    onChange={(e) => setSelectedStatus(e.target.value)}
                                >
                                    <option value="">{translate("All Statuses")}</option>
                                    {ACCOUNT_STATUS_OPTIONS_MAP.map((s) => (
                                        <option key={s.code} value={s.code}>
                                            {translate(s.label)}
                                        </option>
                                    ))}
                                </Select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    {translate("Search Account")}{searchQuery.trim() && (
                                        <span className="ml-1.5 text-[11px] font-semibold text-indigo-600">
                                            ({filteredAccounts.length} {translate("of")}{' '}{accounts.length})
                                        </span>
                                    )}
                                </label>
                                <div className="relative">
                                    <svg
                                        className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                        viewBox="0 0 24 24"
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 1010.5 18a7.5 7.5 0 006.15-3.35z" />
                                    </svg>
                                    <Input
                                        placeholder={translate("Account #, client name, product, branch...")}
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="pl-9 pr-8"
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchQuery("")}
                                            className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 text-sm font-bold px-1"
                                            title={translate("Clear search")}
                                        >
                                            ×
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </Card>

                    {/* Accounts Table */}
                    <Card className="accounts-surface-no-dark-border overflow-hidden border border-slate-200 bg-white shadow-sm">
                        {accountsLoading ? (
                            <div className="p-12 flex justify-center">
                                <Spinner />
                            </div>
                        ) : filteredAccounts.length === 0 ? (
                            <Empty
                                title={translate("No bank accounts found")}
                                description="No accounts match your filter criteria. Click below to open a new bank account."
                                action={
                                    <Button onClick={handleOpenModalOpen} variant="primary">
                                        {"Open Bank Account"}</Button>
                                }
                            />
                        ) : (
                            <>
                                {/* Desktop Table View */}
                                <div className="overflow-x-auto hidden md:block">
                                    <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                                        <thead className="bg-slate-50/80 text-xs uppercase font-semibold text-slate-600">
                                            <tr>
                                                <th className="px-4 py-3.5">{translate("Account Number")}</th>
                                                <th className="px-4 py-3.5">{translate("Type / Product")}</th>
                                                <th className="px-4 py-3.5">{translate("GL Control Account")}</th>
                                                <th className="px-4 py-3.5">{translate("Branch")}</th>
                                                <th className="px-4 py-3.5">{translate("Currency")}</th>
                                                <th className="px-4 py-3.5 text-right">{translate("Available Balance")}</th>
                                                <th className="px-4 py-3.5 text-right">{translate("Ledger Balance")}</th>
                                                <th className="px-4 py-3.5 text-center">{translate("Status")}</th>
                                                <th className="px-4 py-3.5 text-right">{translate("Actions")}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                            {filteredAccounts.map((acc) => {
                                                const availBal = acc.balance?.available_balance ?? 0;
                                                const ledgerBal = acc.balance?.ledger_balance ?? 0;
                                                const blockedAmt = Number(acc.balance?.blocked_amount || 0);

                                                return (
                                                    <tr key={acc.id} className="hover:bg-slate-50/80 transition group">
                                                        <td className="px-4 py-3.5 whitespace-nowrap">
                                                            <Link
                                                                to={`/accounts/${acc.id}`}
                                                                className="font-mono font-bold text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1.5"
                                                            >
                                                                <span>{acc.account_number}</span>
                                                            </Link>
                                                            {acc.client_id && clientMap.get(acc.client_id) && (
                                                                <span className="text-[11px] font-medium text-slate-700 block truncate max-w-[200px]">
                                                                    {clientMap.get(acc.client_id)}
                                                                </span>
                                                            )}
                                                            <span className="text-[11px] text-slate-400 block">
                                                                {translate("Opened:")}{' '}{acc.opened_date || "—"}
                                                            </span>
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-medium text-slate-900 block">
                                                                    {translate(getAccountTypeLabel(acc.account_type_code))}
                                                                </span>
                                                                {(acc.account_type_code === "SAVINGS" || Number(productMap.get(acc.account_product_id || "")?.interest_rate || 0) > 0) && (
                                                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                        {productMap.get(acc.account_product_id || "")?.interest_rate
                                                                            ? `${Number(productMap.get(acc.account_product_id || "")?.interest_rate).toFixed(2)}% p.a.`
                                                                            : translate("8.00% p.a.")}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {acc.account_product_id && productMap.get(acc.account_product_id) && (
                                                                <span className="text-[11px] text-indigo-600 font-medium">
                                                                    {productMap.get(acc.account_product_id)?.name}
                                                                </span>
                                                            )}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap">
                                                            {acc.gl_account_id && glAccountMap.get(acc.gl_account_id) ? (
                                                                <div className="flex flex-col">
                                                                    <span className="font-mono font-bold text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded w-fit">
                                                                        {glAccountMap.get(acc.gl_account_id)?.code}
                                                                    </span>
                                                                    <span className="text-[11px] text-slate-700 font-medium truncate max-w-[150px] mt-0.5">
                                                                        {glAccountMap.get(acc.gl_account_id)?.name}
                                                                    </span>
                                                                </div>
                                                            ) : acc.gl_account ? (
                                                                <div className="flex flex-col">
                                                                    <span className="font-mono font-bold text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded w-fit">
                                                                        {acc.gl_account.code}
                                                                    </span>
                                                                    <span className="text-[11px] text-slate-700 font-medium truncate max-w-[150px] mt-0.5">
                                                                        {acc.gl_account.name}
                                                                    </span>
                                                                </div>
                                                            ) : (
                                                                <span className="text-slate-400 text-xs italic font-medium">{translate("Standard GL")}</span>
                                                            )}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                                                            {acc.branch_id ? branchMap.get(acc.branch_id) || "Branch" : translate("Head Office")}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap">
                                                            <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-slate-100 text-slate-800 border border-slate-200">
                                                                {acc.currency_code}
                                                            </span>
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono font-semibold text-emerald-700">
                                                            {Number(availBal).toLocaleString(undefined, {
                                                                minimumFractionDigits: 2,
                                                                maximumFractionDigits: 2,
                                                            })}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap text-right font-mono text-slate-900">
                                                            {Number(ledgerBal).toLocaleString(undefined, {
                                                                minimumFractionDigits: 2,
                                                                maximumFractionDigits: 2,
                                                            })}
                                                            {blockedAmt > 0 && (
                                                                <span className="block text-[10px] text-rose-600 font-semibold">
                                                                    {translate("Hold:")}{' '}{blockedAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                                </span>
                                                            )}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap text-center">
                                                            {renderStatusBadge(acc.status_code)}
                                                        </td>

                                                        <td className="px-4 py-3.5 whitespace-nowrap text-right">
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                {acc.status_code === "PENDING_APPROVAL" && (
                                                                    acc.opened_by && user?.id && acc.opened_by === user.id ? (
                                                                        <span
                                                                            className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed inline-flex items-center gap-1"
                                                                            title={translate("Dual-Control: You created this account opening request. Another authorized supervisor must verify and approve.")}
                                                                        >
                                                                            {translate("🔒 Initiator cannot approve")}</span>
                                                                    ) : canApproveAccount ? (
                                                                        <>
                                                                            <button
                                                                                type="button"
                                                                                disabled={approveAccountMut.isPending}
                                                                                onClick={() => {
                                                                                    if (window.confirm(`Approve account opening for ${acc.account_number}?`)) {
                                                                                        approveAccountMut.mutate(acc.id);
                                                                                    }
                                                                                }}
                                                                                className="px-2 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition"
                                                                            >
                                                                                {translate("⚡ Approve")}</button>
                                                                            <button
                                                                                type="button"
                                                                                disabled={rejectAccountMut.isPending}
                                                                                onClick={() => {
                                                                                    const reason = prompt("Enter rejection reason:");
                                                                                    if (reason) {
                                                                                        rejectAccountMut.mutate({ accountId: acc.id, reason });
                                                                                    }
                                                                                }}
                                                                                className="px-2 py-1 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-md transition"
                                                                            >
                                                                                {translate("Reject")}</button>
                                                                        </>
                                                                    ) : null
                                                                )}
                                                                <Link
                                                                    to={`/accounts/${acc.id}`}
                                                                    className="px-2.5 py-1 text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-md transition"
                                                                >
                                                                    {translate("360° View")}</Link>

                                                                {canInternalTransfer && acc.status_code !== "CLOSED" && acc.status_code !== "FROZEN" && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setTransferSourceAccount(acc);
                                                                            setSourceAccountNumberInput(acc.account_number);
                                                                            setDestAccountNumberInput("");
                                                                            setTransferAmount("");
                                                                            setTransferNotes("");
                                                                            setTransferError(null);
                                                                            setOpenTransferModal(true);
                                                                        }}
                                                                        className="px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition flex items-center gap-1 shadow-2xs"
                                                                        title={translate("Transfer balance to another account")}
                                                                    >
                                                                        {translate("⚡ Transfer")}</button>
                                                                )}

                                                                {canBlockAccount && (
                                                                    <>
                                                                        {acc.status_code === "0" || acc.status_code === "ACTIVE" ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setSelectedAccountForAction(acc);
                                                                                    setActionReason("");
                                                                                    setFormError(null);
                                                                                    setOpenFreezeModal(true);
                                                                                }}
                                                                                className="px-2 py-1 text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-md transition"
                                                                                title={translate("Freeze Account")}
                                                                            >
                                                                                {translate("Freeze")}</button>
                                                                        ) : acc.status_code === "FROZEN" ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => unfreezeMut.mutate(acc.id)}
                                                                                className="px-2 py-1 text-xs font-medium text-emerald-600 bg-emerald-50 hover:bg-emerald-100 rounded-md transition"
                                                                                title={translate("Unfreeze Account")}
                                                                            >
                                                                                {translate("Unfreeze")}</button>
                                                                        ) : null}

                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setSelectedAccountForAction(acc);
                                                                                setBlockAmountInput("");
                                                                                setActionReason("");
                                                                                setFormError(null);
                                                                                setOpenBlockModal(true);
                                                                            }}
                                                                            className="px-2 py-1 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-md transition"
                                                                            title={translate("Hold Funds")}
                                                                        >
                                                                            {translate("Hold")}</button>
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

                                {/* Mobile Card List View */}
                                <div className="block md:hidden divide-y divide-slate-100">
                                    {filteredAccounts.map((acc) => {
                                        const availBal = acc.balance?.available_balance ?? 0;
                                        const ledgerBal = acc.balance?.ledger_balance ?? 0;
                                        const blockedAmt = Number(acc.balance?.blocked_amount || 0);

                                        return (
                                            <div key={acc.id} className="p-4 space-y-3 hover:bg-slate-50/50 transition">
                                                {/* Top Row: Account Number & Status/Currency */}
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <Link
                                                            to={`/accounts/${acc.id}`}
                                                            className="font-mono font-bold text-base text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1.5"
                                                        >
                                                            <span>{acc.account_number}</span>
                                                        </Link>
                                                        <span className="text-[11px] text-slate-400 block mt-0.5">
                                                            {translate("Opened:")}{' '}{acc.opened_date || "—"} • {acc.branch_id ? branchMap.get(acc.branch_id) || "Branch" : translate("Head Office")}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-slate-100 text-slate-800 border border-slate-200">
                                                            {acc.currency_code}
                                                        </span>
                                                        {renderStatusBadge(acc.status_code)}
                                                    </div>
                                                </div>

                                                {/* Type & GL Grid */}
                                                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                                                    <div>
                                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("Type & Product")}</span>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-semibold text-slate-900 block truncate">
                                                                {translate(getAccountTypeLabel(acc.account_type_code))}
                                                            </span>
                                                            {(acc.account_type_code === "SAVINGS" || Number(productMap.get(acc.account_product_id || "")?.interest_rate || 0) > 0) && (
                                                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                    {productMap.get(acc.account_product_id || "")?.interest_rate
                                                                        ? `${Number(productMap.get(acc.account_product_id || "")?.interest_rate).toFixed(2)}% p.a.`
                                                                        : translate("8.00% p.a.")}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {acc.account_product_id && productMap.get(acc.account_product_id) && (
                                                            <span className="text-[11px] text-indigo-600 font-medium block truncate">
                                                                {productMap.get(acc.account_product_id)?.name}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div>
                                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("GL Control")}</span>
                                                        {acc.gl_account_id && glAccountMap.get(acc.gl_account_id) ? (
                                                            <span className="font-mono text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded inline-block truncate max-w-full">
                                                                {glAccountMap.get(acc.gl_account_id)?.code} - {glAccountMap.get(acc.gl_account_id)?.name}
                                                            </span>
                                                        ) : acc.gl_account ? (
                                                            <span className="font-mono text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded inline-block truncate max-w-full">
                                                                {acc.gl_account.code} - {acc.gl_account.name}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-400 text-xs italic">{translate("Standard GL")}</span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Balances Box */}
                                                <div className="bg-slate-50/90 rounded-lg p-2.5 border border-slate-200/70 flex items-center justify-between text-xs">
                                                    <div>
                                                        <span className="text-[10px] uppercase font-bold text-slate-500 block">{translate("Available Balance")}</span>
                                                        <span className="font-mono font-bold text-emerald-700 text-sm">
                                                            {Number(availBal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {acc.currency_code}
                                                        </span>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-[10px] uppercase font-bold text-slate-500 block">{translate("Ledger Balance")}</span>
                                                        <span className="font-mono text-slate-900 font-semibold">
                                                            {Number(ledgerBal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                        </span>
                                                        {blockedAmt > 0 && (
                                                            <span className="block text-[10px] text-rose-600 font-semibold">
                                                                {translate("Hold:")}{' '}{blockedAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Actions */}
                                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                    {acc.status_code === "PENDING_APPROVAL" && (
                                                        acc.opened_by && user?.id && acc.opened_by === user.id ? (
                                                            <span
                                                                className="flex-1 py-1.5 px-2 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 text-center cursor-not-allowed inline-flex items-center justify-center gap-1"
                                                                title={translate("Dual-Control: You created this account opening request. Another authorized supervisor must verify and approve.")}
                                                            >
                                                                {translate("🔒 Initiator cannot approve")}</span>
                                                        ) : canApproveAccount ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={approveAccountMut.isPending}
                                                                    onClick={() => {
                                                                        if (window.confirm(`Approve account opening for ${acc.account_number}?`)) {
                                                                            approveAccountMut.mutate(acc.id);
                                                                        }
                                                                    }}
                                                                    className="flex-1 min-w-[90px] py-1.5 px-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition text-center"
                                                                >
                                                                    {translate("⚡ Approve")}</button>
                                                                <button
                                                                    type="button"
                                                                    disabled={rejectAccountMut.isPending}
                                                                    onClick={() => {
                                                                        const reason = prompt("Enter rejection reason:");
                                                                        if (reason) {
                                                                            rejectAccountMut.mutate({ accountId: acc.id, reason });
                                                                        }
                                                                    }}
                                                                    className="flex-1 min-w-[70px] py-1.5 px-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-md transition text-center"
                                                                >
                                                                    {translate("Reject")}</button>
                                                            </>
                                                        ) : null
                                                    )}

                                                    <Link
                                                        to={`/accounts/${acc.id}`}
                                                        className="flex-1 min-w-[80px] py-1.5 px-2.5 text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 rounded-md transition text-center"
                                                    >
                                                        {translate("360° View")}</Link>

                                                    {canInternalTransfer && acc.status_code !== "CLOSED" && acc.status_code !== "FROZEN" && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setTransferSourceAccount(acc);
                                                                setSourceAccountNumberInput(acc.account_number);
                                                                setDestAccountNumberInput("");
                                                                setTransferAmount("");
                                                                setTransferNotes("");
                                                                setTransferError(null);
                                                                setOpenTransferModal(true);
                                                            }}
                                                            className="flex-1 min-w-[70px] py-1.5 px-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition text-center"
                                                        >
                                                            {translate("⚡ Transfer")}</button>
                                                    )}

                                                    {canBlockAccount && (
                                                        <>
                                                            {acc.status_code === "0" || acc.status_code === "ACTIVE" ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedAccountForAction(acc);
                                                                        setActionReason("");
                                                                        setFormError(null);
                                                                        setOpenFreezeModal(true);
                                                                    }}
                                                                    className="px-2.5 py-1.5 text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition"
                                                                    title={translate("Freeze Account")}
                                                                >
                                                                    {translate("Freeze")}</button>
                                                            ) : acc.status_code === "FROZEN" ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => unfreezeMut.mutate(acc.id)}
                                                                    className="px-2.5 py-1.5 text-xs font-medium text-emerald-600 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition"
                                                                    title={translate("Unfreeze Account")}
                                                                >
                                                                    {translate("Unfreeze")}</button>
                                                            ) : null}

                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedAccountForAction(acc);
                                                                    setBlockAmountInput("");
                                                                    setActionReason("");
                                                                    setFormError(null);
                                                                    setOpenBlockModal(true);
                                                                }}
                                                                className="px-2.5 py-1.5 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md transition"
                                                                title={translate("Hold Funds")}
                                                            >
                                                                {translate("Hold")}</button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}
                    </Card>
                </div>
            )}

            {/* TAB 2: PRODUCT CATALOGUE */}
            {activeTab === "products" && (
                <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900">{translate("Deposit & Account Products")}</h2>
                            <p className="text-xs text-slate-500">
                                {translate("Product rules, interest rates, overdraft permissions & minimum balance definitions")}</p>
                        </div>
                        {canCreateProduct && (
                            <Button onClick={handleOpenProductModal} variant="primary" className="w-full sm:w-auto justify-center">
                                {translate("+ Create Product")}</Button>
                        )}
                    </div>

                    {productsLoading ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : products.length === 0 ? (
                        <Empty
                            title={translate("No account products defined")}
                            description="Create product templates to standardize account opening rules and pricing."
                            action={
                                canCreateProduct ? (
                                    <Button onClick={handleOpenProductModal} variant="primary">
                                        {"Create Product"}</Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {products.map((prod) => (
                                <StaggerItem key={prod.id}>
                                    <MotionCard
                                        hoverLift
                                        className="p-5 bg-white border border-slate-200/90 shadow-sm flex flex-col justify-between hover:border-indigo-300 transition h-full"
                                    >
                                        <div>
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                        {prod.code}
                                                    </span>
                                                    <h3 className="text-base font-bold text-slate-900 mt-1.5">{prod.name}</h3>
                                                </div>
                                                <Badge color={prod.is_active ? "green" : "gray"}>
                                                    {prod.is_active ? translate("Active") : translate("Disabled")}
                                                </Badge>
                                            </div>

                                            <p className="text-xs text-slate-500 mt-2 line-clamp-2">
                                                {prod.description || "Standard core banking account product definition."}
                                            </p>

                                            <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs">
                                                <div className="flex justify-between">
                                                    <span className="text-slate-500">{translate("Account Type:")}</span>
                                                    <strong className="text-slate-800">{translate(getAccountTypeLabel(prod.account_type_code))}</strong>
                                                </div>
                                                <div className="flex justify-between items-center">
                                                    <span className="text-slate-500">{translate("Respective GL:")}</span>
                                                    {prod.gl_account_id && glAccountMap.get(prod.gl_account_id) ? (
                                                        <span className="font-mono text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                            {glAccountMap.get(prod.gl_account_id)?.code} - {glAccountMap.get(prod.gl_account_id)?.name}
                                                        </span>
                                                    ) : prod.gl_account ? (
                                                        <span className="font-mono text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded text-[11px] border border-indigo-200">
                                                            {prod.gl_account.code} - {prod.gl_account.name}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400 italic">{translate("Auto GL Linked")}</span>
                                                    )}
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-slate-500">{translate("Currency:")}</span>
                                                    <strong className="font-mono text-indigo-600">{prod.currency_code || "ALL"}</strong>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-slate-500">{translate("Interest Rate:")}</span>
                                                    <strong className="text-emerald-600">{prod.interest_rate}{translate("% p.a.")}</strong>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-slate-500">{translate("Min Balance:")}</span>
                                                    <strong className="font-mono text-slate-900">
                                                        {Number(prod.minimum_balance).toLocaleString()} {prod.currency_code || ""}
                                                    </strong>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-slate-500">{translate("Overdraft Allowed:")}</span>
                                                    <strong className={prod.overdraft_allowed ? "text-emerald-600" : "text-slate-500"}>
                                                        {prod.overdraft_allowed ? `Yes (Max: ${Number(prod.overdraft_limit).toLocaleString()})` : translate("No")}
                                                    </strong>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                                            <span className="text-[11px] text-slate-400">
                                                {prod.currency_code || "Multi-Currency"} {translate("Product")}</span>
                                            {canEditProduct && (
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    onClick={() => handleOpenEditProduct(prod)}
                                                    className="text-xs text-indigo-700 hover:text-indigo-900 hover:bg-indigo-50 flex items-center gap-1 font-semibold py-1 px-2.5 rounded-lg border border-indigo-200 shadow-2xs"
                                                >
                                                    <span>✏️</span>
                                                    <span>{translate("Edit Product")}</span>
                                                </Button>
                                            )}
                                        </div>
                                    </MotionCard>
                                </StaggerItem>
                            ))}
                        </StaggerContainer>
                    )}
                </div>
            )}

            {/* MODAL 1: OPEN BANK ACCOUNT */}
            <Modal
                open={openOpenModal}
                title={translate("Open New Bank Account")}
                onClose={() => setOpenOpenModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!openForm.account_product_id || products.length === 0) {
                            setFormError("Cannot open account: No account product selected or configured. Please create an account product first.");
                            return;
                        }
                        openAccountMut.mutate({
                            ...openForm,
                            branch_id: openForm.branch_id || undefined,
                            account_product_id: openForm.account_product_id || undefined,
                            gl_account_id: openForm.gl_account_id || undefined,
                            account_number: openForm.account_number?.trim() || undefined,
                            source_account_id: fundingMethod === "TRANSFER" ? (sourceAccountId || undefined) : undefined,
                            funding_method: fundingMethod,
                            drawer_id: fundingMethod === "CASH" ? (myTill?.drawer_id || undefined) : undefined,
                            notes: openForm.notes?.trim() || undefined,
                        });
                    }}
                    className="space-y-4"
                >
                    {products.length === 0 && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-md text-rose-700 text-xs font-medium">
                            {translate("⚠️ No account products configured. You must configure at least one account product before opening accounts.")}</div>
                    )}
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {formError}
                        </div>
                    )}

                    <div className="bg-indigo-50/60 p-3.5 rounded-lg border border-indigo-100 text-xs text-indigo-900 space-y-1">
                        <p className="font-semibold">{translate("Account Onboarding & GL Assignment Rules")}</p>
                        <p className="text-indigo-700">
                            {translate("Bank accounts belong to their respective General Ledger control account (e.g., 2010 Current / 2020 Savings).")}</p>
                    </div>

                    {/* Client Selection */}
                    <Field label={translate("Primary Client / Customer *")}>
                        <Select
                            value={openForm.primary_client_id}
                            onChange={(e) => setOpenForm({ ...openForm, primary_client_id: e.target.value })}
                            required
                        >
                            <option value="">{translate("-- Select Client --")}</option>
                            {clients.map((c) => {
                                const displayName = c.client_type_code === "CORP"
                                    ? c.f_name
                                    : `${c.f_name} ${c.l_name || ""}`.trim();
                                return (
                                    <option key={c.id} value={c.id}>
                                        {displayName} — {c.client_number} ({c.kyc_status_code})
                                    </option>
                                );
                            })}
                        </Select>
                    </Field>

                    {/* Product & Type Selection */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Account Product Template")}>
                            <Select
                                value={openForm.account_product_id || ""}
                                onChange={(e) => handleProductSelectChange(e.target.value)}
                            >
                                <option value="">{translate("Custom / Direct Type")}</option>
                                {products.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} ({p.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Account Type *")}>
                            <Select
                                value={openForm.account_type_code}
                                onChange={(e) => setOpenForm({ ...openForm, account_type_code: e.target.value })}
                                required
                            >
                                {ACCOUNT_TYPE_OPTIONS.map((t) => (
                                    <option key={t.code} value={t.code}>
                                        {translate(t.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {/* Live Product Terms Preview Card (Loan-Style Signature Feature) */}
                    {openForm.account_product_id && (() => {
                        const prod = products.find((p) => p.id === openForm.account_product_id);
                        if (!prod) return null;
                        return (
                            <div className="p-3.5 bg-gradient-to-r from-emerald-50 via-teal-50/70 to-slate-50 border border-emerald-200/90 rounded-xl text-xs space-y-2 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                                        <span>✨</span> {translate("Live Terms & Specifications")}</span>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        {prod.code}
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-slate-700">
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("Interest Rate (APY)")}</span>
                                        <span className="font-extrabold text-emerald-700 text-xs">
                                            {prod.interest_rate || "0"}{translate("% p.a.")}</span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("Min Balance")}</span>
                                        <span className="font-bold text-slate-800 text-xs">
                                            {Number(prod.minimum_balance || 0).toLocaleString()} {openForm.currency_code}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("Overdraft")}</span>
                                        <span className="font-bold text-slate-800 text-xs">
                                            {prod.overdraft_allowed ? `Allowed (Limit: ${Number(prod.overdraft_limit || 0).toLocaleString()})` : translate("Not Allowed")}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-[10px] uppercase font-bold text-slate-400 block">{translate("GL Allocation")}</span>
                                        <span className="font-bold text-indigo-700 text-xs">
                                            {openForm.account_type_code === "SAVINGS" ? translate("2020 Savings Deposits") : translate("2010 Demand Deposits")}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* GL Control Account Selection */}
                    <Field label={translate("Respective General Ledger (GL) Control Account")}>
                        <Select
                            value={openForm.gl_account_id || ""}
                            onChange={(e) => setOpenForm({ ...openForm, gl_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned by Account Type (e.g. 2010 Current / 2020 Savings)")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    {/* Branch & Currency */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Operating Branch")}>
                            <Select
                                value={openForm.branch_id || ""}
                                onChange={(e) => setOpenForm({ ...openForm, branch_id: e.target.value })}
                            >
                                <option value="">{translate("Head Office / Default")}</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name} ({b.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Currency *")}>
                            <Select
                                value={openForm.currency_code}
                                onChange={(e) => setOpenForm({ ...openForm, currency_code: e.target.value })}
                                required
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code} - {c.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    {/* Funding Method & Initial Deposit */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Initial Opening Deposit")}>
                            <Input
                                type="number"
                                step="any"
                                min="0"
                                placeholder={translate("0.00")}
                                value={openForm.initial_deposit || "0"}
                                onChange={(e) => setOpenForm({ ...openForm, initial_deposit: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Funding Method")}>
                            <Select
                                value={fundingMethod}
                                onChange={(e) => {
                                    setFundingMethod(e.target.value as any);
                                    setSourceAccountId("");
                                }}
                            >
                                <option value="CASH">{translate("💵 Cash Counter Deposit")}</option>
                                {canInternalTransfer && (
                                    <option value="TRANSFER">{translate("🔄 Debit from Existing Client Account")}</option>
                                )}
                            </Select>
                        </Field>
                    </div>

                    {/* Teller Till Cash Destination Notice */}
                    {fundingMethod === "CASH" && (
                        <div className="p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs space-y-1">
                            <div className="flex items-center justify-between font-bold text-amber-900">
                                <div className="flex items-center gap-1.5">
                                    <span>🏦</span>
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
                                    <strong>{Number(myTill.balance || 0).toLocaleString()} {myTill.currency_code || "RWF"}</strong>
                                </div>
                            )}
                        </div>
                    )}

                    {fundingMethod === "TRANSFER" && (
                        <Field label={translate("Source Debit Account *")}>
                            <Select
                                required
                                value={sourceAccountId}
                                onChange={(e) => setSourceAccountId(e.target.value)}
                            >
                                <option value="">{translate("Select funding CASA account...")}</option>
                                {accounts
                                    .filter((a) => {
                                        if (!openForm.primary_client_id) return true;
                                        const matchesHolder = a.holders?.some((h) => h.client_id === openForm.primary_client_id);
                                        const matchesProp = (a as any).primary_client_id === openForm.primary_client_id || (a as any).client_id === openForm.primary_client_id;
                                        return matchesHolder || matchesProp;
                                    })
                                    .map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code || "CASA"} — {a.currency_code}{translate(") • Avail:")}{' '}{Number(a.balance?.available_balance || 0).toLocaleString()}
                                        </option>
                                    ))}
                            </Select>
                        </Field>
                    )}

                    {/* Account Number */}
                    <Field label={translate("Account Number (Leave blank to auto-generate)")}>
                        <Input
                            placeholder={translate("Auto-generated if blank")}
                            value={openForm.account_number || ""}
                            onChange={(e) => setOpenForm({ ...openForm, account_number: e.target.value })}
                        />
                    </Field>

                    <Field label={translate("Account Opening Notes / Reference")}>
                        <Input
                            placeholder={translate("e.g. Salary account opened via branch campaign")}
                            value={openForm.notes || ""}
                            onChange={(e) => setOpenForm({ ...openForm, notes: e.target.value })}
                        />
                    </Field>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenOpenModal(false)} className="w-full sm:w-auto">
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={openAccountMut.isPending || products.length === 0} className="w-full sm:w-auto justify-center">
                            {openAccountMut.isPending ? translate("Opening Account...") : translate("Confirm & Open Account")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 2: CREATE ACCOUNT PRODUCT */}
            <Modal
                open={openProductModal}
                title={translate("Create Account Product Template")}
                onClose={() => setOpenProductModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createProductMut.mutate({
                            ...productForm,
                            code: productForm.code?.trim().toUpperCase(),
                            name: productForm.name?.trim(),
                            description: productForm.description?.trim() || undefined,
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {formError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Product Code *")}>
                            <Input
                                placeholder={translate("e.g. SAV-PREM, CURR-CORP")}
                                value={productForm.code || ""}
                                onChange={(e) => setProductForm({ ...productForm, code: e.target.value.toUpperCase() })}
                                required
                            />
                        </Field>

                        <Field label={translate("Account Type *")}>
                            <Select
                                value={productForm.account_type_code}
                                onChange={(e) => setProductForm({ ...productForm, account_type_code: e.target.value })}
                                required
                            >
                                {ACCOUNT_TYPE_OPTIONS.map((t) => (
                                    <option key={t.code} value={t.code}>
                                        {translate(t.label)}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Respective General Ledger (GL) Control Account")}>
                        <Select
                            value={productForm.gl_account_id || ""}
                            onChange={(e) => setProductForm({ ...productForm, gl_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned by Product Type (e.g. 2010 Current / 2020 Savings)")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>


                    <Field label={translate("Product Name *")}>
                        <Input
                            placeholder={translate("e.g. Premium High-Yield Savings Account")}
                            value={productForm.name || ""}
                            onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Field label={translate("Currency")}>
                            <Select
                                value={productForm.currency_code || "RWF"}
                                onChange={(e) => setProductForm({ ...productForm, currency_code: e.target.value })}
                            >
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Interest Rate (% p.a.)")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={productForm.interest_rate || "0"}
                                onChange={(e) => setProductForm({ ...productForm, interest_rate: e.target.value })}
                            />
                        </Field>

                        <Field label={translate("Minimum Balance")}>
                            <Input
                                type="number"
                                step="any"
                                min="0"
                                value={productForm.minimum_balance || "0"}
                                onChange={(e) => setProductForm({ ...productForm, minimum_balance: e.target.value })}
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={productForm.overdraft_allowed || false}
                                onChange={(e) => setProductForm({ ...productForm, overdraft_allowed: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>{translate("Allow Overdraft Facility")}</span>
                        </label>

                        {productForm.overdraft_allowed && (
                            <Field label={translate("Maximum Overdraft Limit")}>
                                <Input
                                    type="number"
                                    step="any"
                                    min="0"
                                    placeholder={translate("e.g. 500000")}
                                    value={productForm.overdraft_limit || "0"}
                                    onChange={(e) => setProductForm({ ...productForm, overdraft_limit: e.target.value })}
                                />
                            </Field>
                        )}
                    </div>

                    <Field label={translate("Product Description")}>
                        <Input
                            placeholder={translate("Optional terms and target demographic notes")}
                            value={productForm.description || ""}
                            onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                        />
                    </Field>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenProductModal(false)} className="w-full sm:w-auto">
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={createProductMut.isPending} className="w-full sm:w-auto justify-center">
                            {createProductMut.isPending ? translate("Creating...") : translate("Save Product")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT ACCOUNT PRODUCT */}
            <Modal
                open={openEditProductModal}
                title={`Edit Product Template — ${editingProduct?.name || editingProduct?.code}`}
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
                                gl_account_id: editProductForm.gl_account_id || null,
                                currency_code: editProductForm.currency_code,
                                interest_rate: editProductForm.interest_rate,
                                minimum_balance: editProductForm.minimum_balance,
                                overdraft_allowed: editProductForm.overdraft_allowed,
                                overdraft_limit: editProductForm.overdraft_limit,
                                is_active: editProductForm.is_active,
                            },
                        });
                    }}
                    className="space-y-4"
                >
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-xs font-medium">
                            {formError}
                        </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label={translate("Product Code")}>
                            <Input
                                value={editingProduct?.code || ""}
                                disabled
                                className="bg-slate-100 font-mono text-slate-500 cursor-not-allowed font-bold"
                            />
                        </Field>

                        <Field label={translate("Account Type")}>
                            <Input
                                value={translate(getAccountTypeLabel(editingProduct?.account_type_code))}
                                disabled
                                className="bg-slate-100 text-slate-500 cursor-not-allowed font-medium"
                            />
                        </Field>
                    </div>

                    <Field label={translate("Product Name *")}>
                        <Input
                            placeholder={translate("e.g. Standard Passbook Savings")}
                            value={editProductForm.name || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, name: e.target.value })}
                            required
                        />
                    </Field>

                    <Field label={translate("General Ledger (GL) Control Account")}>
                        <Select
                            value={editProductForm.gl_account_id || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, gl_account_id: e.target.value || undefined })}
                        >
                            <option value="">{translate("Auto-Assigned based on Account Type")}</option>
                            {glAccounts
                                .filter((g) => g.is_postable)
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code} - {g.name} [{g.usage_type || g.account_category_code}]
                                    </option>
                                ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Field label={translate("Currency")}>
                            <Select
                                value={editProductForm.currency_code}
                                onChange={(e) => setEditProductForm({ ...editProductForm, currency_code: e.target.value })}
                            >
                                <option value="">{translate("All / Multi-Currency")}</option>
                                {currencies.map((c) => (
                                    <option key={c.code} value={c.code}>
                                        {c.code} - {c.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label={translate("Interest Rate (% p.a.)")}>
                            <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={editProductForm.interest_rate || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, interest_rate: e.target.value })}
                                required
                            />
                        </Field>

                        <Field label={translate("Minimum Balance")}>
                            <Input
                                type="number"
                                min="0"
                                value={editProductForm.minimum_balance || "0"}
                                onChange={(e) => setEditProductForm({ ...editProductForm, minimum_balance: e.target.value })}
                                required
                            />
                        </Field>
                    </div>

                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                        <div>
                            <span className="text-xs font-semibold text-slate-800 block">{translate("Product Active Status")}</span>
                            <span className="text-[11px] text-slate-500">{translate("Enable or disable new accounts under this template")}</span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                            <input
                                type="checkbox"
                                checked={editProductForm.is_active ?? true}
                                onChange={(e) => setEditProductForm({ ...editProductForm, is_active: e.target.checked })}
                                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span className={editProductForm.is_active ? "text-indigo-700 font-bold" : "text-slate-500"}>
                                {editProductForm.is_active ? translate("Active") : translate("Disabled")}
                            </span>
                        </label>
                    </div>

                    <Field label={translate("Product Description")}>
                        <Input
                            placeholder={translate("Optional terms and target demographic notes")}
                            value={editProductForm.description || ""}
                            onChange={(e) => setEditProductForm({ ...editProductForm, description: e.target.value })}
                        />
                    </Field>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setOpenEditProductModal(false);
                                setEditingProduct(null);
                            }}
                            className="w-full sm:w-auto"
                        >
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={updateProductMut.isPending}
                            className="w-full sm:w-auto justify-center"
                        >
                            {updateProductMut.isPending ? translate("Updating...") : translate("Save Changes")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 3: FREEZE ACCOUNT */}
            <Modal
                open={openFreezeModal}
                title={`Freeze Account — ${selectedAccountForAction?.account_number}`}
                onClose={() => setOpenFreezeModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (selectedAccountForAction) {
                            freezeMut.mutate({
                                id: selectedAccountForAction.id,
                                reason: actionReason.trim(),
                            });
                        }
                    }}
                    className="space-y-4"
                >
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {formError}
                        </div>
                    )}

                    <p className="text-xs text-slate-600">
                        {translate("Freezing this account will immediately block all debit and credit transaction attempts until un-frozen by authorized personnel.")}</p>

                    <Field label={translate("Reason for Freeze *")}>
                        <Input
                            placeholder={translate("e.g. Court order, fraud investigation, KYC expiry")}
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            required
                        />
                    </Field>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenFreezeModal(false)} className="w-full sm:w-auto">
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="danger" disabled={freezeMut.isPending} className="w-full sm:w-auto justify-center">
                            {freezeMut.isPending ? translate("Freezing...") : translate("Confirm Account Freeze")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL 4: PLACE AMOUNT HOLD / BLOCK */}
            <Modal
                open={openBlockModal}
                title={`Place Amount Hold — ${selectedAccountForAction?.account_number}`}
                onClose={() => setOpenBlockModal(false)}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (selectedAccountForAction) {
                            blockMut.mutate({
                                id: selectedAccountForAction.id,
                                amount: blockAmountInput.trim(),
                                reason: actionReason.trim(),
                            });
                        }
                    }}
                    className="space-y-4"
                >
                    {formError && (
                        <div className="p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-xs">
                            {formError}
                        </div>
                    )}

                    <p className="text-xs text-slate-600">
                        {translate("Holding funds reduces available balance while keeping the ledger balance intact (e.g. for collateral lien or pending settlement).")}</p>

                    <Field label={translate("Hold Amount *")}>
                        <Input
                            type="number"
                            step="any"
                            min="1"
                            placeholder={translate("e.g. 50000")}
                            value={blockAmountInput}
                            onChange={(e) => setBlockAmountInput(e.target.value)}
                            required
                        />
                    </Field>

                    <Field label={translate("Reason for Hold / Block *")}>
                        <Input
                            placeholder={translate("e.g. Loan collateral lien, cheque clearing hold")}
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            required
                        />
                    </Field>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t">
                        <Button type="button" variant="ghost" onClick={() => setOpenBlockModal(false)} className="w-full sm:w-auto">
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={blockMut.isPending} className="w-full sm:w-auto justify-center">
                            {blockMut.isPending ? translate("Placing Hold...") : translate("Confirm Hold")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Modal: Quick Transfer Between Accounts */}
            <Modal
                open={openTransferModal}
                title={translate("⚡ Transfer Balance Between Accounts")}
                onClose={() => {
                    setOpenTransferModal(false);
                    setTransferError(null);
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        quickTransferMut.mutate();
                    }}
                    className="space-y-4"
                >
                    {transferError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center justify-between">
                            <span>{transferError}</span>
                            <button type="button" onClick={() => setTransferError(null)} className="text-rose-600 hover:text-rose-900 font-medium cursor-pointer">{translate("Dismiss")}</button>
                        </div>
                    )}

                    {/* Source Account Number Field */}
                    <div className="space-y-2">
                        <Field label={translate("Source Account (Debit) — Search by Account #, Name, ID, or Client # *")}>
                            <AccountSearchInput
                                required
                                value={sourceAccountNumberInput}
                                onChange={(val, acc) => {
                                    setSourceAccountNumberInput(val);
                                    if (acc) {
                                        setTransferSourceAccount(acc);
                                    } else {
                                        setTransferSourceAccount(null);
                                    }
                                    setTransferError(null);
                                }}
                                accounts={accounts}
                                clients={clients}
                                clientMap={clientMap}
                                placeholder={translate("Type account digits, client name, national ID, or client ID...")}
                            />
                        </Field>

                        {/* Resolved Source Account Card */}
                        <AnimatePresence mode="wait">
                            {resolvedSourceAccount ? (
                                <motion.div
                                    key="resolved-source"
                                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                                    transition={{ duration: 0.18 }}
                                    className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between text-xs shadow-2xs"
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-emerald-900 font-mono text-sm">{resolvedSourceAccount.account_number}</span>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-200/70 text-emerald-800 text-[10px] font-bold">
                                                {resolvedSourceAccount.account_type_code}
                                            </span>
                                            <span className="text-[10px] text-emerald-700 font-medium">
                                                {resolvedSourceAccount.status_code}
                                            </span>
                                        </div>
                                        <p className="text-slate-600">
                                            {translate("Holder:")}{' '}<strong className="text-slate-900">{resolvedSourceAccount.client_id ? clientMap.get(resolvedSourceAccount.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase tracking-wider block">{translate("Available Balance")}</span>
                                        <span className="font-mono font-bold text-emerald-900 text-sm">
                                            {Number(resolvedSourceAccount.balance?.available_balance ?? 0).toLocaleString()} {resolvedSourceAccount.currency_code}
                                        </span>
                                    </div>
                                </motion.div>
                            ) : sourceAccountNumberInput.trim().length >= 3 ? (
                                <motion.div
                                    key="source-not-found"
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                >
                                    <span>⚠️</span>
                                    <span>{translate("Account number")}{' '}<strong>"{sourceAccountNumberInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>

                    {/* Sibling accounts of the same client (1-click recommendation) */}
                    <AnimatePresence>
                        {resolvedSourceAccount && (
                            (() => {
                                const siblingAccounts = accounts.filter(
                                    (a) =>
                                        a.id !== resolvedSourceAccount.id &&
                                        resolvedSourceAccount.client_id &&
                                        a.client_id === resolvedSourceAccount.client_id &&
                                        a.status_code !== "CLOSED" &&
                                        a.status_code !== "FROZEN"
                                );
                                if (siblingAccounts.length === 0) return null;
                                return (
                                    <motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: "auto" }}
                                        exit={{ opacity: 0, height: 0 }}
                                        className="p-3 bg-indigo-50/70 border border-indigo-200/80 rounded-xl space-y-2 overflow-hidden"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-bold text-indigo-900 uppercase tracking-wide flex items-center gap-1.5">
                                                <span>{translate("✨ Client's Other Accounts (1-Click Fill)")}</span>
                                                <span className="font-normal text-indigo-700 font-sans text-xs">
                                                    ({resolvedSourceAccount.client_id ? clientMap.get(resolvedSourceAccount.client_id) : translate("")})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-indigo-600 font-medium">{translate("Click to fill destination")}</span>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {siblingAccounts.map((sib) => {
                                                const isSelected = destAccountNumberInput.trim().toLowerCase() === sib.account_number.toLowerCase();
                                                return (
                                                    <motion.button
                                                        key={sib.id}
                                                        type="button"
                                                        whileHover={{ scale: 1.03, y: -1 }}
                                                        whileTap={{ scale: 0.97 }}
                                                        onClick={() => {
                                                            setDestAccountNumberInput(sib.account_number);
                                                            setTransferError(null);
                                                        }}
                                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition border ${isSelected
                                                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                                                            : "bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-100/60"
                                                            }`}
                                                    >
                                                        <span>⚡ {sib.account_type_code}</span>
                                                        <span className="font-mono text-[11px] font-normal">#{sib.account_number}</span>
                                                        <span className="text-[10px] opacity-75">
                                                            ({Number(sib.balance?.available_balance ?? 0).toLocaleString()} {sib.currency_code})
                                                        </span>
                                                    </motion.button>
                                                );
                                            })}
                                        </div>
                                    </motion.div>
                                );
                            })()
                        )}
                    </AnimatePresence>

                    {/* Destination Account Number Field */}
                    <div className="space-y-2">
                        <Field label={translate("Destination Account (Credit) — Search by Account #, Name, ID, or Client # *")}>
                            <AccountSearchInput
                                required
                                value={destAccountNumberInput}
                                onChange={(val) => {
                                    setDestAccountNumberInput(val);
                                    setTransferError(null);
                                }}
                                accounts={accounts}
                                clients={clients}
                                clientMap={clientMap}
                                excludeAccountId={resolvedSourceAccount?.id}
                                placeholder={translate("Type destination account digits, client name, national ID...")}
                            />
                        </Field>

                        {/* Resolved Destination Account Card */}
                        <AnimatePresence mode="wait">
                            {resolvedDestAccount ? (
                                <motion.div
                                    key="resolved-dest"
                                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                                    transition={{ duration: 0.18 }}
                                    className={`p-3 rounded-xl border text-xs flex items-center justify-between shadow-2xs ${resolvedSourceAccount?.id === resolvedDestAccount.id
                                        ? "bg-rose-50 border-rose-200"
                                        : "bg-blue-50/70 border-blue-200"
                                        }`}
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-blue-900 font-mono text-sm">{resolvedDestAccount.account_number}</span>
                                            <span className="px-1.5 py-0.5 rounded bg-blue-200/70 text-blue-800 text-[10px] font-bold">
                                                {resolvedDestAccount.account_type_code}
                                            </span>
                                            {resolvedSourceAccount?.client_id && resolvedDestAccount.client_id === resolvedSourceAccount.client_id && (
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                                    {translate("★ Same Client")}</span>
                                            )}
                                        </div>
                                        <p className="text-slate-600">
                                            {translate("Beneficiary:")}{' '}<strong className="text-slate-900">{resolvedDestAccount.client_id ? clientMap.get(resolvedDestAccount.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                        </p>
                                        {resolvedSourceAccount?.id === resolvedDestAccount.id && (
                                            <p className="text-rose-600 font-semibold text-[11px] pt-1">
                                                {translate("⚠️ Source and Destination accounts cannot be the same.")}</p>
                                        )}
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase tracking-wider block">{translate("Current Balance")}</span>
                                        <span className="font-mono font-bold text-blue-900 text-sm">
                                            {Number(resolvedDestAccount.balance?.available_balance ?? 0).toLocaleString()} {resolvedDestAccount.currency_code}
                                        </span>
                                    </div>
                                </motion.div>
                            ) : destAccountNumberInput.trim().length >= 3 ? (
                                <motion.div
                                    key="dest-not-found"
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                >
                                    <span>⚠️</span>
                                    <span>{translate("Account number")}{' '}<strong>"{destAccountNumberInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>

                    {/* Transfer Amount & Quick Buttons */}
                    <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-3">
                            <div className="col-span-2">
                                <Field label={translate("Transfer Amount *")}>
                                    <Input
                                        type="number"
                                        required
                                        min={1}
                                        step="any"
                                        value={transferAmount || ""}
                                        onChange={(e) => {
                                            setTransferAmount(e.target.value ? Number(e.target.value) : "");
                                            setTransferError(null);
                                        }}
                                        placeholder={translate("0.00")}
                                    />
                                </Field>
                            </div>
                            <div>
                                <Field label={translate("Currency")}>
                                    <Input
                                        readOnly
                                        value={resolvedSourceAccount?.currency_code || "RWF"}
                                        className="bg-slate-100 font-mono font-bold text-center"
                                    />
                                </Field>
                            </div>
                        </div>

                        {/* Quick Percentage Buttons */}
                        {resolvedSourceAccount && (
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400 font-medium">{translate("Quick Amount:")}</span>
                                {[0.25, 0.5, 0.75, 1.0].map((pct) => {
                                    const avail = Number(resolvedSourceAccount.balance?.available_balance || 0);
                                    const amt = Math.floor(avail * pct);
                                    return (
                                        <button
                                            key={pct}
                                            type="button"
                                            disabled={avail <= 0}
                                            onClick={() => setTransferAmount(amt)}
                                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] transition disabled:opacity-40"
                                        >
                                            {pct === 1.0 ? translate("MAX (100%)") : `${pct * 100}%`}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Dynamic Fee & Net Calculation Breakdown */}
                    <AnimatePresence>
                        {Number(transferAmount) > 0 && resolvedSourceAccount && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="p-3 bg-slate-50/90 rounded-xl border border-slate-200/90 space-y-2 text-xs overflow-hidden shadow-2xs"
                            >
                                <div className="flex justify-between items-center text-slate-600">
                                    <span>{translate("Transfer Amount:")}</span>
                                    <span className="font-mono font-semibold text-slate-900">
                                        {Number(transferAmount).toLocaleString()} {resolvedSourceAccount.currency_code}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center text-slate-600">
                                    <span className="flex items-center gap-1">
                                        <span>{translate("Internal Transfer Fee:")}</span>
                                        {isCalculatingFee && <Spinner size="sm" />}
                                    </span>
                                    <span className="font-mono font-semibold text-slate-900">
                                        {calculatedTransferFee?.total_fee
                                            ? `${Number(calculatedTransferFee.total_fee).toLocaleString()} ${resolvedSourceAccount.currency_code}`
                                            : translate("0.00 RWF (Free)")}
                                    </span>
                                </div>
                                <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-bold text-slate-900">
                                    <span>{translate("Total Source Deduction:")}</span>
                                    <span className="font-mono text-indigo-700">
                                        {(Number(transferAmount) + Number(calculatedTransferFee?.total_fee || 0)).toLocaleString()} {resolvedSourceAccount.currency_code}
                                    </span>
                                </div>

                                {/* Balance Simulation */}
                                {(() => {
                                    const srcBal = Number(resolvedSourceAccount.balance?.available_balance || 0);
                                    const totalDed = Number(transferAmount) + Number(calculatedTransferFee?.total_fee || 0);
                                    const isInsufficient = totalDed > srcBal;
                                    const dstBal = Number(resolvedDestAccount?.balance?.available_balance || 0);

                                    return (
                                        <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
                                            <div className={`p-2 rounded-lg ${isInsufficient ? "bg-red-50 text-red-800 border border-red-200" : "bg-white text-slate-700 border border-slate-200/70"}`}>
                                                <span className="block font-semibold">{translate("Source Account After:")}</span>
                                                <span className="font-mono font-bold">
                                                    {(srcBal - totalDed).toLocaleString()} {resolvedSourceAccount.currency_code}
                                                </span>
                                                {isInsufficient && (
                                                    <span className="block text-[10px] text-red-600 font-bold mt-0.5">{translate("⚠️ Insufficient Funds")}</span>
                                                )}
                                            </div>
                                            {resolvedDestAccount && (
                                                <div className="p-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                    <span className="block font-semibold">{translate("Destination After:")}</span>
                                                    <span className="font-mono font-bold">
                                                        {(dstBal + Number(transferAmount)).toLocaleString()} {resolvedSourceAccount.currency_code}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Notes / Narrative */}
                    <Field label={translate("Transfer Narrative / Memo")}>
                        <Input
                            value={transferNotes}
                            onChange={(e) => setTransferNotes(e.target.value)}
                            placeholder={translate("e.g. Current to Savings transfer")}
                        />
                    </Field>

                    {/* Action Buttons */}
                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setOpenTransferModal(false);
                                setTransferError(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={
                                quickTransferMut.isPending ||
                                !resolvedSourceAccount ||
                                !resolvedDestAccount ||
                                !transferAmount ||
                                Number(transferAmount) <= 0 ||
                                resolvedSourceAccount.id === resolvedDestAccount.id ||
                                ((Number(transferAmount) + Number(calculatedTransferFee?.total_fee || 0)) >
                                    Number(resolvedSourceAccount.balance?.available_balance || 0))
                            }
                        >
                            {quickTransferMut.isPending ? translate("Submitting...") : translate("Submit for Approval")}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Transfer Receipt Modal */}
            <TransferReceiptModal
                isOpen={showTransferReceiptModal}
                onClose={() => setShowTransferReceiptModal(false)}
                receipt={transferReceiptData}
            />
        </div>
    );
};
