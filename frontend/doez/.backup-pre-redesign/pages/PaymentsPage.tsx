import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
    PaymentsAPI,
    type PaymentOrder,
    type PaymentChannel,
    type PaymentProvider,
    type TransferRecord,
    type PaymentOrderCreatePayload,
    type TransferCreatePayload,
} from "../api/payments";
import { AccountAPI } from "../api/accounts";
import { ClientAPI } from "../api/clients";
import { InstitutionAPI } from "../api/institution";
import { feesApi, type FeeDefinition, type FeeCalculationResponse } from "../api/fees";
import { formatErrorMessage } from "../api/client";
import { useAuth, useBalancePrivacy, toast } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import { AccountSearchInput } from "../components/AccountSearchInput";
import { TransferReceiptModal, type TransferReceiptData } from "../components/TransferReceiptModal";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, MotionCard, StaggerContainer, StaggerItem } from "../components/ui";
import { motion, AnimatePresence } from "motion/react";

type ActiveTab = "orders" | "transfers" | "channels" | "providers";

export const PaymentsPage: React.FC = () => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const { formatBalance } = useBalancePrivacy();
    const { isAdmin, hasPermission, checkFinancialOperationAllowed, canInternalTransfer, canApproveTransfer, hasFinancialGLAccount } = usePermissions();

    const canCreateOrder = Boolean(
        hasFinancialGLAccount &&
        (isAdmin ||
            hasPermission("PAYMENT_ORDER_CREATE") ||
            hasPermission("ACCOUNT_TRANSFER_CREATE") ||
            hasPermission("TRANSACTION_TRANSFER_CREATE") ||
            canInternalTransfer)
    );
    const canApproveOrder = Boolean(
        hasFinancialGLAccount &&
        (isAdmin ||
            hasPermission("PAYMENT_ORDER_APPROVE") ||
            hasPermission("PAYMENT_ORDER_COMPLETE") ||
            canApproveTransfer)
    );
    const canManageChannels = isAdmin || hasPermission("PAYMENT_CHANNEL_MANAGE") || hasPermission("SYSTEM_CONFIG_UPDATE");

    const [activeTab, setActiveTab] = useState<ActiveTab>("orders");
    const [selectedStatus, setSelectedStatus] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Modals & Transfer Mode
    const [showNewOrderModal, setShowNewOrderModal] = useState(false);
    const [transferType, setTransferType] = useState<"INTERNAL" | "EXTERNAL">("INTERNAL");
    const [showDirectTransferModal, setShowDirectTransferModal] = useState(false);
    const [transferError, setTransferError] = useState<string | null>(null);
    const [showTransferReceiptModal, setShowTransferReceiptModal] = useState(false);
    const [transferReceiptData, setTransferReceiptData] = useState<TransferReceiptData | null>(null);
    const [showNewChannelModal, setShowNewChannelModal] = useState(false);
    const [showNewProviderModal, setShowNewProviderModal] = useState(false);
    const [viewOrderDetails, setViewOrderDetails] = useState<PaymentOrder | null>(null);
    const [failOrderTarget, setFailOrderTarget] = useState<PaymentOrder | null>(null);
    const [failReason, setFailReason] = useState("");

    // Institution context
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });
    const [selectedInstId, setSelectedInstId] = useState<string>(
        user?.institution_id || (institutions[0]?.id ?? "")
    );
    const institutionId = selectedInstId || (institutions[0]?.id ?? "");

    // Queries
    const { data: orders = [], isLoading: loadingOrders } = useQuery({
        queryKey: ["payment-orders", institutionId, selectedStatus],
        queryFn: () =>
            PaymentsAPI.listOrders({
                institution_id: institutionId || undefined,
                status_code: selectedStatus === "ALL" ? undefined : selectedStatus,
            }),
        enabled: !!institutionId,
        refetchInterval: 10000,
    });

    const { data: transfers = [], isLoading: loadingTransfers } = useQuery({
        queryKey: ["transfers", institutionId],
        queryFn: () => PaymentsAPI.listTransfers({ institution_id: institutionId || undefined }),
        enabled: !!institutionId,
    });

    const { data: channels = [], isLoading: loadingChannels } = useQuery({
        queryKey: ["payment-channels"],
        queryFn: () => PaymentsAPI.getChannels(),
    });

    const { data: providers = [], isLoading: loadingProviders } = useQuery({
        queryKey: ["payment-providers", institutionId],
        queryFn: () => PaymentsAPI.getProviders({ institution_id: institutionId || undefined }),
    });

    const { data: accounts = [] } = useQuery({
        queryKey: ["accounts", institutionId],
        queryFn: () => AccountAPI.list({ institution_id: institutionId }),
        enabled: !!institutionId,
    });

    const { data: clients = [] } = useQuery({
        queryKey: ["clients", institutionId],
        queryFn: () => ClientAPI.list({ institution_id: institutionId, limit: 1000 }),
        enabled: !!institutionId,
    });

    const clientMap = useMemo(() => {
        const map = new Map<string, string>();
        clients.forEach((c) => {
            const name = c.client_type_code === "CORP" ? c.f_name : `${c.f_name} ${c.l_name || ""}`.trim();
            map.set(c.id, `${name} (${c.client_number})`);
        });
        return map;
    }, [clients]);

    // Fee Definitions & Dynamic Tariff Calculations
    const { data: feeDefinitions = [] } = useQuery({
        queryKey: ["fees", "definitions", institutionId],
        queryFn: () => feesApi.getDefinitions({ is_active: true }),
        enabled: !!institutionId,
    });

    // Form States
    const [orderForm, setOrderForm] = useState<PaymentOrderCreatePayload>({
        institution_id: institutionId,
        account_id: "",
        order_type_code: "OUTGOING_REMITTANCE",
        payment_channel_id: "",
        beneficiary_name: "",
        beneficiary_account: "",
        beneficiary_bank: "",
        amount: 0,
        currency_code: "RWF",
        external_reference: "",
        fees: [],
    });

    const [directFromAccountInput, setDirectFromAccountInput] = useState<string>("");
    const [directToAccountInput, setDirectToAccountInput] = useState<string>("");

    const resolvedDirectFromAcc = useMemo(() => {
        const q = directFromAccountInput.trim().toLowerCase();
        if (!q) return null;
        return accounts.find((a) => a.account_number.toLowerCase() === q || a.id.toLowerCase() === q) || null;
    }, [accounts, directFromAccountInput]);

    const resolvedDirectToAcc = useMemo(() => {
        const q = directToAccountInput.trim().toLowerCase();
        if (!q) return null;
        return accounts.find((a) => a.account_number.toLowerCase() === q || a.id.toLowerCase() === q) || null;
    }, [accounts, directToAccountInput]);

    const [directTransferForm, setDirectTransferForm] = useState<{
        from_account_id: string;
        to_account_id: string;
        amount: number;
        currency_code: string;
        notes: string;
    }>({
        from_account_id: "",
        to_account_id: "",
        amount: 0,
        currency_code: "RWF",
        notes: "",
    });

    // Internal Transfer Dynamic Fee Calculation
    const selectedDirectFromAcc = resolvedDirectFromAcc;
    const internalFeeDef = useMemo(() => {
        const curr = (resolvedDirectFromAcc?.currency_code || directTransferForm.currency_code || "RWF").toUpperCase();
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
    }, [feeDefinitions, directTransferForm.currency_code, resolvedDirectFromAcc]);

    const { data: calculatedInternalFee, isLoading: isCalculatingInternalFee } = useQuery({
        queryKey: ["fees", "calculate-internal", internalFeeDef?.id, directTransferForm.amount, directTransferForm.currency_code],
        queryFn: async () => {
            if (!directTransferForm.amount || directTransferForm.amount <= 0) return null;
            return feesApi.calculate({
                fee_definition_id: internalFeeDef?.id,
                fee_definition_code: internalFeeDef?.code || "INTERNAL_TRANSFER_FEE",
                amount: Number(directTransferForm.amount),
                currency_code: directTransferForm.currency_code || "RWF",
                category_code: internalFeeDef?.category_code || "TRANSACTION",
            });
        },
        enabled: !!directTransferForm.amount && directTransferForm.amount > 0,
    });

    // External Transfer Dynamic Fee Calculation
    const selectedOrderAcc = accounts.find((a) => a.id === orderForm.account_id);
    const externalFeeDef = useMemo(() => {
        const curr = (orderForm.currency_code || selectedOrderAcc?.currency_code || "RWF").toUpperCase();
        return (
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && (f.code.includes("INTERBANK") || f.code.includes("RSWITCH") || f.category_code === "PAYMENT_ORDER")
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && (f.code.includes("INTERBANK") || f.code.includes("RSWITCH") || f.category_code === "PAYMENT_ORDER")
            ) ||
            null
        );
    }, [feeDefinitions, orderForm.currency_code, selectedOrderAcc]);

    const { data: calculatedExternalFee, isLoading: isCalculatingExternalFee } = useQuery({
        queryKey: ["fees", "calculate-external", externalFeeDef?.id, orderForm.amount, orderForm.currency_code],
        queryFn: async () => {
            if (!orderForm.amount || orderForm.amount <= 0) return null;
            return feesApi.calculate({
                fee_definition_id: externalFeeDef?.id,
                fee_definition_code: externalFeeDef?.code || "INTERBANK_RSWITCH_TRANSFER",
                amount: Number(orderForm.amount),
                currency_code: orderForm.currency_code || "RWF",
                category_code: externalFeeDef?.category_code || "PAYMENT_ORDER",
            });
        },
        enabled: !!orderForm.amount && orderForm.amount > 0,
    });

    const [channelForm, setChannelForm] = useState<Partial<PaymentChannel>>({
        code: "",
        name: "",
        channel_code: "RTGS",
        description: "",
        is_instant: true,
        is_cross_border: false,
        requires_approval: true,
        settlement_days: 0,
        is_active: true,
    });

    const [providerForm, setProviderForm] = useState<Partial<PaymentProvider>>({
        code: "",
        name: "",
        provider_type_code: "COMMERCIAL_BANK",
        country_code: "RWA",
        swift_bic: "",
        routing_number: "",
        contact_email: "",
        contact_phone: "",
        is_active: true,
    });

    // Mutations
    const createOrderMut = useMutation({
        mutationFn: (payload: PaymentOrderCreatePayload) => {
            const check = checkFinancialOperationAllowed("create or draft payment orders");
            if (!check.allowed) {
                toast.error("Operation Prohibited", check.message);
                throw new Error(check.message);
            }
            return PaymentsAPI.createOrder(payload);
        },
        onSuccess: (res: any) => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.success("Payment Order Created", `Order #${res?.order_number || res?.id || ""} drafted successfully.`);
            setShowNewOrderModal(false);
            setOrderForm({
                institution_id: institutionId,
                account_id: "",
                order_type_code: "OUTGOING_REMITTANCE",
                payment_channel_id: "",
                beneficiary_name: "",
                beneficiary_account: "",
                beneficiary_bank: "",
                amount: 0,
                currency_code: "RWF",
                external_reference: "",
                fees: [],
            });
        },
        onError: (err: any) => {
            toast.error("Order Creation Failed", formatErrorMessage(err));
        },
    });

    const submitOrderMut = useMutation({
        mutationFn: (orderId: string) => {
            const check = checkFinancialOperationAllowed("submit payment orders");
            if (!check.allowed) {
                toast.error("Operation Prohibited", check.message);
                throw new Error(check.message);
            }
            return PaymentsAPI.submitOrder(orderId, user?.id || "");
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.info("Order Submitted", "Payment order submitted for maker-checker approval.");
        },
        onError: (err: any) => {
            toast.error("Submission Failed", formatErrorMessage(err));
        },
    });

    const completeOrderMut = useMutation({
        mutationFn: ({ orderId, ref }: { orderId: string; ref?: string }) => {
            const check = checkFinancialOperationAllowed("complete or execute payment orders");
            if (!check.allowed) {
                toast.error("Operation Prohibited", check.message);
                throw new Error(check.message);
            }
            return PaymentsAPI.completeOrder(orderId, ref, user?.id);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.success("Payment Settled", "Payment order has been completed and GL ledger posted.");
            setViewOrderDetails(null);
        },
        onError: (err: any) => {
            toast.error("Settlement Failed", formatErrorMessage(err));
        },
    });

    const failOrderMut = useMutation({
        mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
            PaymentsAPI.failOrder(orderId, reason, user?.id),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.warning("Payment Rejected", "Payment order marked as FAILED.");
            setFailOrderTarget(null);
            setFailReason("");
            setViewOrderDetails(null);
        },
        onError: (err: any) => {
            toast.error("Rejection Error", formatErrorMessage(err));
        },
    });

    const directTransferMut = useMutation({
        mutationFn: async () => {
            const check = checkFinancialOperationAllowed("execute fund transfers");
            if (!check.allowed) {
                toast.error("Operation Prohibited", check.message);
                throw new Error(check.message);
            }
            if (!resolvedDirectFromAcc) throw new Error("Please enter a valid source account number");
            if (!resolvedDirectToAcc) throw new Error("Please enter a valid destination account number");
            if (resolvedDirectFromAcc.id === resolvedDirectToAcc.id) {
                throw new Error("Source and destination accounts must be different");
            }
            if (directTransferForm.amount <= 0) throw new Error("Transfer amount must be greater than zero");

            const payload: TransferCreatePayload = {
                institution_id: institutionId,
                from_account_id: resolvedDirectFromAcc.id,
                to_account_id: resolvedDirectToAcc.id,
                amount: Number(directTransferForm.amount),
                fee_amount: calculatedInternalFee?.total_fee !== undefined ? Number(calculatedInternalFee.total_fee) : undefined,
                currency_code: resolvedDirectFromAcc.currency_code || directTransferForm.currency_code || "RWF",
                transfer_type_code: "INTERNAL",
                auto_execute: true,
                external_reference: directTransferForm.notes ? `TRF: ${directTransferForm.notes}` : undefined,
                created_by: user?.id,
                internal_details: {
                    same_institution: true,
                    same_branch: false,
                    notes: directTransferForm.notes || `Internal transfer from ${resolvedDirectFromAcc.account_number} to ${resolvedDirectToAcc.account_number}`,
                },
            };
            return PaymentsAPI.createTransfer(payload);
        },
        onSuccess: (res: any) => {
            qc.invalidateQueries({ queryKey: ["transfers"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-transactions"] });
            const amountFormatted = Number(directTransferForm.amount).toLocaleString();
            const curr = resolvedDirectFromAcc?.currency_code || directTransferForm.currency_code || "RWF";
            const feeAmt = Number(res?.fee_amount ?? calculatedInternalFee?.total_fee ?? 0);
            const refNumber = res?.external_reference || res?.reference_number || (res?.id ? `TRF-${String(res.id).slice(0, 8).toUpperCase()}` : `TRF-${Date.now()}`);

            toast.success(
                "Transfer Completed Successfully",
                `Transferred ${amountFormatted} ${curr} from #${resolvedDirectFromAcc?.account_number} to #${resolvedDirectToAcc?.account_number}. Reference: ${refNumber}`
            );
            setShowDirectTransferModal(false);
            setTransferError(null);

            // Populate and show official transfer receipt
            setTransferReceiptData({
                referenceNumber: refNumber,
                transferId: res?.id,
                transactionId: res?.transaction_id,
                date: res?.created_at || new Date().toISOString(),
                transferType: "INTERNAL",
                sourceAccountNumber: resolvedDirectFromAcc?.account_number || directFromAccountInput,
                sourceAccountType: resolvedDirectFromAcc?.account_type_code,
                sourceClientName: resolvedDirectFromAcc?.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) : undefined,
                destAccountNumber: resolvedDirectToAcc?.account_number || directToAccountInput,
                destAccountType: resolvedDirectToAcc?.account_type_code,
                destClientName: resolvedDirectToAcc?.client_id ? clientMap.get(resolvedDirectToAcc.client_id) : undefined,
                amount: Number(directTransferForm.amount),
                fee: feeAmt,
                currency: curr,
                narration: directTransferForm.notes || `Internal transfer from ${resolvedDirectFromAcc?.account_number} to ${resolvedDirectToAcc?.account_number}`,
                status: res?.status_code || "COMPLETED",
                operatorName: user?.username || "Authorized Officer",
                institutionName: institutions.find((i) => i.id === selectedInstId)?.name || "DOEZ CORE BANKING",
                institutionLogo: user?.institution_logo || institutions.find((i) => i.id === selectedInstId)?.logo,
            });
            setShowTransferReceiptModal(true);

            setDirectFromAccountInput("");
            setDirectToAccountInput("");
            setDirectTransferForm({
                from_account_id: "",
                to_account_id: "",
                amount: 0,
                currency_code: "RWF",
                notes: "",
            });
        },
        onError: (err: any) => {
            const msg = formatErrorMessage(err);
            setTransferError(msg);
            toast.error("Transfer Failed", msg);
        },
    });

    const createChannelMut = useMutation({
        mutationFn: () => PaymentsAPI.createChannel(channelForm),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-channels"] });
            toast.success("Channel Registered", `Payment channel "${channelForm.name}" registered successfully.`);
            setShowNewChannelModal(false);
            setChannelForm({
                code: "",
                name: "",
                channel_code: "RTGS",
                description: "",
                is_instant: true,
                is_cross_border: false,
                requires_approval: true,
                settlement_days: 0,
                is_active: true,
            });
        },
        onError: (err: any) => {
            toast.error("Channel Registration Failed", formatErrorMessage(err));
        },
    });

    const createProviderMut = useMutation({
        mutationFn: () =>
            PaymentsAPI.createProvider({
                ...providerForm,
                institution_id: institutionId,
            }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-providers"] });
            toast.success("Provider Registered", `Payment provider "${providerForm.name}" registered successfully.`);
            setShowNewProviderModal(false);
            setProviderForm({
                code: "",
                name: "",
                provider_type_code: "COMMERCIAL_BANK",
                country_code: "RWA",
                swift_bic: "",
                routing_number: "",
                contact_email: "",
                contact_phone: "",
                is_active: true,
            });
        },
    });

    // Metrics Calculations
    const metrics = useMemo(() => {
        const totalVolume = orders.reduce((acc, o) => acc + Number(o.amount || 0), 0);
        const completed = orders.filter((o) => o.status_code === "COMPLETED");
        const completedVolume = completed.reduce((acc, o) => acc + Number(o.amount || 0), 0);
        const pendingQueue = orders.filter(
            (o) => o.status_code === "SUBMITTED" || o.status_code === "PENDING_APPROVAL" || o.status_code === "DRAFT"
        );
        const failedCount = orders.filter((o) => o.status_code === "FAILED").length;

        return {
            totalOrders: orders.length,
            totalVolume,
            completedCount: completed.length,
            completedVolume,
            pendingCount: pendingQueue.length,
            failedCount,
        };
    }, [orders]);

    // Filtered orders list
    const filteredOrders = useMemo(() => {
        return orders.filter((o) => {
            if (!searchQuery.trim()) return true;
            const q = searchQuery.toLowerCase();
            return (
                o.order_number?.toLowerCase().includes(q) ||
                o.beneficiary_name?.toLowerCase().includes(q) ||
                o.beneficiary_bank?.toLowerCase().includes(q) ||
                o.beneficiary_account?.toLowerCase().includes(q) ||
                o.external_reference?.toLowerCase().includes(q)
            );
        });
    }, [orders, searchQuery]);

    const renderStatusBadge = (status: string) => {
        switch (status) {
            case "COMPLETED":
                return <Badge color="green">✓ COMPLETED</Badge>;
            case "SUBMITTED":
            case "PENDING_APPROVAL":
                return <Badge color="yellow">⏳ AWAITING APPROVAL</Badge>;
            case "DRAFT":
                return <Badge color="gray">📝 DRAFT</Badge>;
            case "PROCESSING":
                return <Badge color="blue">⚙️ PROCESSING</Badge>;
            case "FAILED":
                return <Badge color="red">✕ FAILED</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header & Tenant Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
                        <span>💸 Transfers & Payment Orders</span>
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Interbank clearing via RSwitch (eCash) and CBS account-to-account book transfers.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    {institutions.length > 1 && (
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-600">Institution:</span>
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="text-xs py-1.5 font-medium"
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name}
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    {canCreateOrder && (
                        <div className="flex items-center gap-2">
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    setTransferType("INTERNAL");
                                    setDirectTransferForm((prev) => ({
                                        ...prev,
                                        from_account_id: accounts[0]?.id || "",
                                        to_account_id: accounts[1]?.id || "",
                                    }));
                                    setShowNewOrderModal(true);
                                }}
                                className="flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 shadow-xs text-xs font-semibold"
                            >
                                <span>🔁</span>
                                <span>Internal Transfer</span>
                            </Button>

                            <Button
                                variant="primary"
                                onClick={() => {
                                    setTransferType("EXTERNAL");
                                    setOrderForm((prev) => ({
                                        ...prev,
                                        institution_id: institutionId,
                                        payment_channel_id: channels.find(c => c.code === "RSWITCH_ECASH")?.id || channels[0]?.id || "",
                                        account_id: accounts[0]?.id || "",
                                    }));
                                    setShowNewOrderModal(true);
                                }}
                                className="flex items-center gap-1.5 !bg-indigo-600 hover:!bg-indigo-700 shadow-xs text-xs font-bold"
                            >
                                <span>+</span>
                                <span>New Transfer / Payment</span>
                            </Button>
                        </div>
                    )}
                </div>
            </div>

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="initiating remittances, executing book transfers, or approving payment orders" />

            {/* KPI Metric Cards */}
            <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Orders</span>
                            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-bold text-sm">
                                💳
                            </span>
                        </div>
                        <div className="mt-2">
                            <p className="text-2xl font-black tracking-tight text-slate-900">{metrics.totalOrders}</p>
                            <p className="text-xs text-slate-500 font-mono mt-0.5">
                                Vol: {formatBalance(metrics.totalVolume, "RWF")}
                            </p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Settled & Completed</span>
                            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-sm">
                                ✓
                            </span>
                        </div>
                        <div className="mt-2">
                            <p className="text-2xl font-black tracking-tight text-emerald-700">{metrics.completedCount}</p>
                            <p className="text-xs text-emerald-600 font-mono mt-0.5">
                                {formatBalance(metrics.completedVolume, "RWF")} Settled
                            </p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Approval Queue</span>
                            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-sm">
                                ⏳
                            </span>
                        </div>
                        <div className="mt-2">
                            <p className="text-2xl font-black tracking-tight text-amber-700">{metrics.pendingCount}</p>
                            <p className="text-xs text-slate-500 mt-0.5">Maker-checker approval pending</p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-white border border-slate-200/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Rejected / Failed</span>
                            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center font-bold text-sm">
                                ✕
                            </span>
                        </div>
                        <div className="mt-2">
                            <p className="text-2xl font-black tracking-tight text-rose-700">{metrics.failedCount}</p>
                            <p className="text-xs text-slate-500 mt-0.5">Gateway or validation failures</p>
                        </div>
                    </MotionCard>
                </StaggerItem>
            </StaggerContainer>

            {/* Navigation Tabs */}
            <div className="flex gap-1 border-b border-slate-200 overflow-x-auto text-sm">
                {[
                    { id: "orders", label: "Payment Orders Queue", icon: "📋", count: orders.length },
                    { id: "transfers", label: "Direct Book Transfers", icon: "🔁", count: transfers.length },
                    { id: "channels", label: "Payment Channels (RSwitch eCash)", icon: "⚡", count: channels.length },
                    { id: "providers", label: "Banks & Payment Switch", icon: "🏦", count: providers.length },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id as ActiveTab)}
                        className={`relative px-4 py-3 font-medium transition flex items-center gap-2 whitespace-nowrap ${
                            activeTab === t.id
                                ? "text-indigo-600 font-semibold"
                                : "text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        <span>{t.icon}</span>
                        <span>{t.label}</span>
                        {typeof t.count === "number" && t.count > 0 && (
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-xs font-mono ${
                                    activeTab === t.id ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-600"
                                }`}
                            >
                                {t.count}
                            </span>
                        )}
                        {activeTab === t.id && (
                            <motion.div
                                layoutId="activePaymentTab"
                                className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full"
                                transition={{ type: "spring", stiffness: 450, damping: 30 }}
                            />
                        )}
                    </button>
                ))}
            </div>

            {/* Tab 1: Payment Orders Queue */}
            {activeTab === "orders" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-sm space-y-4">
                    {/* Filters & Search */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-slate-600">Status:</span>
                            {["ALL", "DRAFT", "SUBMITTED", "PROCESSING", "COMPLETED", "FAILED"].map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setSelectedStatus(st)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                                        selectedStatus === st
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>

                        <div className="w-full sm:w-72">
                            <Input
                                placeholder="Search order #, beneficiary, bank..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="text-xs"
                            />
                        </div>
                    </div>

                    {loadingOrders ? (
                        <div className="p-12 flex justify-center">
                            <Spinner />
                        </div>
                    ) : filteredOrders.length === 0 ? (
                        <Empty
                            title="No payment orders found"
                            description="Create a draft payment order for RTGS, SWIFT, Mobile Money, or interbank remittance."
                            action={
                                canCreateOrder ? (
                                    <Button
                                        variant="primary"
                                        onClick={() => setShowNewOrderModal(true)}
                                    >
                                        + Create Payment Order
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">Order Number</th>
                                        <th className="px-4 py-3">Beneficiary</th>
                                        <th className="px-4 py-3">Channel</th>
                                        <th className="px-4 py-3">Source Account</th>
                                        <th className="px-4 py-3 text-right">Amount</th>
                                        <th className="px-4 py-3 text-right">Fee</th>
                                        <th className="px-4 py-3 text-center">Status</th>
                                        <th className="px-4 py-3 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                    {filteredOrders.map((o) => {
                                        const ch = channels.find((c) => c.id === o.payment_channel_id);
                                        const acc = accounts.find((a) => a.id === o.account_id);
                                        return (
                                            <tr key={o.id} className="hover:bg-slate-50/80 transition group">
                                                <td className="px-4 py-3 font-mono font-bold text-indigo-600">
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewOrderDetails(o)}
                                                        className="hover:underline font-bold"
                                                    >
                                                        {o.order_number}
                                                    </button>
                                                    <p className="text-[10px] text-slate-400 font-normal">
                                                        {new Date(o.created_at).toLocaleString()}
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <p className="font-semibold text-slate-900">{o.beneficiary_name}</p>
                                                    <p className="text-[11px] text-slate-400 font-mono">
                                                        {o.beneficiary_bank || "Bank N/A"} · {o.beneficiary_account || "—"}
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                                        <span>{ch?.name || "Standard Channel"}</span>
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 font-mono text-slate-600">
                                                    {acc?.account_number || "Account Linked"}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                                                    {formatBalance(o.amount, o.currency_code)}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono text-slate-500">
                                                    {formatBalance(o.fee_amount || 0, o.currency_code)}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {renderStatusBadge(o.status_code)}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <div className="inline-flex items-center gap-1.5">
                                                        {o.status_code === "DRAFT" && canCreateOrder && (
                                                            <Button
                                                                size="sm"
                                                                variant="primary"
                                                                onClick={() => submitOrderMut.mutate(o.id)}
                                                                disabled={submitOrderMut.isPending}
                                                                className="!py-0.5 !px-2 text-[11px]"
                                                            >
                                                                Submit ➔
                                                            </Button>
                                                        )}

                                                        {(o.status_code === "SUBMITTED" || o.status_code === "PENDING_APPROVAL") && canApproveOrder && (
                                                            o.created_by === user?.id ? (
                                                                <span
                                                                    className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 cursor-help"
                                                                    title="Dual-Control Enforced: You created this payment order. Another checker must review and approve it."
                                                                >
                                                                    🔒 Awaiting 2nd Supervisor
                                                                </span>
                                                            ) : (
                                                                <>
                                                                    <Button
                                                                        size="sm"
                                                                        onClick={() => completeOrderMut.mutate({ orderId: o.id })}
                                                                        disabled={completeOrderMut.isPending}
                                                                        className="!bg-emerald-600 hover:!bg-emerald-700 text-white !py-0.5 !px-2 text-[11px]"
                                                                    >
                                                                        ✓ Settle
                                                                    </Button>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="danger"
                                                                        onClick={() => setFailOrderTarget(o)}
                                                                        className="!py-0.5 !px-2 text-[11px]"
                                                                    >
                                                                        Reject
                                                                    </Button>
                                                                </>
                                                            )
                                                        )}

                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => setViewOrderDetails(o)}
                                                            className="!py-0.5 !px-2 text-[11px]"
                                                        >
                                                            Details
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

            {/* Tab 2: Direct Transfer Records */}
            {activeTab === "transfers" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900">Direct Book Transfers</h2>
                            <p className="text-xs text-slate-500">Internal ledger-to-ledger account fund transfers</p>
                        </div>
                        {canCreateOrder && (
                            <Button size="sm" variant="primary" onClick={() => setShowDirectTransferModal(true)}>
                                + New Transfer
                            </Button>
                        )}
                    </div>

                    {loadingTransfers ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : transfers.length === 0 ? (
                        <Empty message="No transfer records found." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                                <thead className="bg-slate-50 text-slate-600 uppercase font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">Transfer ID</th>
                                        <th className="px-4 py-3">Type</th>
                                        <th className="px-4 py-3">Source Account</th>
                                        <th className="px-4 py-3">Destination Account</th>
                                        <th className="px-4 py-3 text-right">Amount</th>
                                        <th className="px-4 py-3 text-right">Transfer Fee</th>
                                        <th className="px-4 py-3 text-center">Status</th>
                                        <th className="px-4 py-3">Reference / Notes</th>
                                        <th className="px-4 py-3 text-right">Receipt</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 font-normal text-slate-700">
                                    {transfers.map((t) => {
                                        const srcAcc = accounts.find((a) => a.id === t.from_account_id);
                                        const dstAcc = accounts.find((a) => a.id === t.to_account_id);
                                        return (
                                            <tr key={t.id} className="hover:bg-slate-50/80 transition">
                                                <td className="px-4 py-3 font-mono font-bold text-slate-800">
                                                    #{t.id.slice(0, 8)}...
                                                    <p className="text-[10px] text-slate-400 font-normal">
                                                        {new Date(t.created_at).toLocaleString()}
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                                        {t.transfer_type_code}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    {srcAcc?.account_number ? (
                                                        <div>
                                                            <Link to={`/accounts/${srcAcc.id}`} className="text-indigo-600 hover:underline font-mono font-bold block">
                                                                {srcAcc.account_number}
                                                            </Link>
                                                            <span className="text-[10px] text-slate-500 block">
                                                                {srcAcc.client_id ? clientMap.get(srcAcc.client_id) || "Client" : "Client"} • {srcAcc.account_type_code}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="font-mono text-slate-500">{t.from_account_id.slice(0, 8)}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    {dstAcc?.account_number ? (
                                                        <div>
                                                            <Link to={`/accounts/${dstAcc.id}`} className="text-indigo-600 hover:underline font-mono font-bold block">
                                                                {dstAcc.account_number}
                                                            </Link>
                                                            <span className="text-[10px] text-slate-500 block">
                                                                {dstAcc.client_id ? clientMap.get(dstAcc.client_id) || "Client" : "Client"} • {dstAcc.account_type_code}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="font-mono text-slate-500">{t.to_account_id ? t.to_account_id.slice(0, 8) : "External"}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">
                                                    {Number(t.amount).toLocaleString()} {t.currency_code}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700">
                                                    {Number(t.fee_amount || 0) > 0 ? (
                                                        <span>{Number(t.fee_amount).toLocaleString()} {t.currency_code}</span>
                                                    ) : (
                                                        <span className="text-slate-400 font-normal">0.00 {t.currency_code}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <Badge color={t.status_code === "COMPLETED" ? "green" : "yellow"}>
                                                        {t.status_code}
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-slate-500 truncate max-w-xs">
                                                    {t.external_reference || "—"}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <Button
                                                        size="xs"
                                                        variant="secondary"
                                                        onClick={() => {
                                                            const src = accounts.find((a) => a.id === t.from_account_id);
                                                            const dst = accounts.find((a) => a.id === t.to_account_id);
                                                            setTransferReceiptData({
                                                                referenceNumber: t.external_reference || `TRF-${t.id.slice(0, 8).toUpperCase()}`,
                                                                transferId: t.id,
                                                                transactionId: t.transaction_id,
                                                                date: t.completed_at || t.created_at,
                                                                transferType: t.transfer_type_code,
                                                                sourceAccountNumber: src?.account_number || t.from_account_id.slice(0, 10),
                                                                sourceAccountType: src?.account_type_code,
                                                                sourceClientName: src?.client_id ? clientMap.get(src.client_id) : undefined,
                                                                destAccountNumber: dst?.account_number || (t.to_account_id ? t.to_account_id.slice(0, 10) : "External"),
                                                                destAccountType: dst?.account_type_code,
                                                                destClientName: dst?.client_id ? clientMap.get(dst.client_id) : undefined,
                                                                amount: Number(t.amount),
                                                                fee: Number(t.fee_amount || 0),
                                                                currency: t.currency_code,
                                                                narration: t.external_reference || "Account Transfer",
                                                                status: t.status_code,
                                                                operatorName: user?.username || "Authorized Officer",
                                                                institutionName: institutions.find((i) => i.id === selectedInstId)?.name || "DOEZ CORE BANKING",
                                                                institutionLogo: user?.institution_logo || institutions.find((i) => i.id === selectedInstId)?.logo,
                                                            });
                                                            setShowTransferReceiptModal(true);
                                                        }}
                                                        className="font-semibold text-xs inline-flex items-center gap-1.5 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200"
                                                    >
                                                        <span>🧾</span>
                                                        <span>Receipt</span>
                                                    </Button>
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

            {/* Tab 3: Payment Channels */}
            {activeTab === "channels" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900">Configured Payment Channels</h2>
                            <p className="text-xs text-slate-500">National Switch & Interbank Gateway: RSwitch eCash and Internal Book Transfers</p>
                        </div>
                        {canManageChannels && (
                            <Button size="sm" variant="primary" onClick={() => setShowNewChannelModal(true)}>
                                + Add Payment Channel
                            </Button>
                        )}
                    </div>

                    {loadingChannels ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : channels.length === 0 ? (
                        <Empty message="No payment channels registered." />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {channels.map((ch) => (
                                <Card key={ch.id} className="p-4 bg-slate-50 border border-slate-200/90 hover:border-indigo-300 transition space-y-3">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <h3 className="font-bold text-slate-900 text-sm">{ch.name}</h3>
                                            <span className="text-[11px] font-mono font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                                                {ch.code}
                                            </span>
                                        </div>
                                        <Badge color={ch.is_active ? "green" : "gray"}>
                                            {ch.is_active ? "ACTIVE" : "INACTIVE"}
                                        </Badge>
                                    </div>

                                    <p className="text-xs text-slate-500 min-h-[32px]">
                                        {ch.description || "Core banking payment gateway channel"}
                                    </p>

                                    <div className="pt-2 border-t border-slate-200/80 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                        <div>
                                            <span className="text-slate-400 block text-[10px] uppercase">Settlement:</span>
                                            <span className="font-semibold">{ch.is_instant ? "⚡ Instant" : `T+${ch.settlement_days} Days`}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 block text-[10px] uppercase">Scope:</span>
                                            <span className="font-semibold">{ch.is_cross_border ? "🌍 Cross-Border" : "🏛️ Domestic"}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-400 block text-[10px] uppercase">Approval:</span>
                                            <span className="font-semibold">{ch.requires_approval ? "Required (Checker)" : "Automatic"}</span>
                                        </div>
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {/* Tab 4: Providers & PSPs */}
            {activeTab === "providers" && (
                <Card className="p-5 bg-white border border-slate-200/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-slate-900">Payment Providers & Clearing Houses</h2>
                            <p className="text-xs text-slate-500">Commercial banks, Central Bank of Rwanda, MNOs and Aggregators</p>
                        </div>
                        {canManageChannels && (
                            <Button size="sm" variant="primary" onClick={() => setShowNewProviderModal(true)}>
                                + Add Provider
                            </Button>
                        )}
                    </div>

                    {loadingProviders ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : providers.length === 0 ? (
                        <Empty message="No payment providers configured." />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {providers.map((p) => (
                                <Card key={p.id} className="p-4 bg-slate-50 border border-slate-200/90 hover:border-indigo-300 transition space-y-3">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <h3 className="font-bold text-slate-900 text-sm">{p.name}</h3>
                                            <span className="text-[11px] font-mono text-slate-600 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                                                Code: {p.code}
                                            </span>
                                        </div>
                                        <Badge color={p.is_active ? "green" : "gray"}>
                                            {p.is_active ? "ACTIVE" : "INACTIVE"}
                                        </Badge>
                                    </div>

                                    <div className="space-y-1 text-xs text-slate-600">
                                        <p>Type: <strong className="text-slate-800">{p.provider_type_code}</strong></p>
                                        {p.swift_bic && <p>SWIFT/BIC: <strong className="font-mono text-indigo-700">{p.swift_bic}</strong></p>}
                                        {p.routing_number && <p>Routing #: <strong className="font-mono">{p.routing_number}</strong></p>}
                                        {p.country_code && <p>Country: <strong className="font-mono">{p.country_code}</strong></p>}
                                    </div>
                                </Card>
                            ))}
                        </div>
                    )}
                </Card>
            )}

            {/* Unified Transfer Modal (Internal Book Transfer vs External RSwitch eCash) */}
            <Modal
                open={showNewOrderModal}
                title="Initiate Fund Transfer / Payment Order"
                onClose={() => setShowNewOrderModal(false)}
            >
                <div className="space-y-4">
                    {/* Transfer Mode Selector (Internal vs External) */}
                    <div className="p-1 bg-slate-100 rounded-xl grid grid-cols-2 gap-1 border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setTransferType("INTERNAL")}
                            className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                                transferType === "INTERNAL"
                                    ? "bg-white text-indigo-700 shadow-sm border border-slate-200/80"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <span>🔁</span>
                            <span>Internal Transfer (Within Bank)</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setTransferType("EXTERNAL")}
                            className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                                transferType === "EXTERNAL"
                                    ? "bg-emerald-600 text-white shadow-sm"
                                    : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                            <span>⚡</span>
                            <span>External Transfer (RSwitch eCash)</span>
                        </button>
                    </div>

                    {/* Mode 1: INTERNAL BOOK TRANSFER */}
                    {transferType === "INTERNAL" && (
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                directTransferMut.mutate();
                            }}
                            className="space-y-4"
                        >
                            {/* Source Account Number Field */}
                            <div className="space-y-2">
                                <Field label="Debit (Source) Account — Search by Account #, Name, ID, or Client # *">
                                    <AccountSearchInput
                                        required
                                        value={directFromAccountInput}
                                        onChange={(val) => {
                                            setDirectFromAccountInput(val);
                                            setTransferError(null);
                                        }}
                                        accounts={accounts}
                                        clients={clients}
                                        clientMap={clientMap}
                                        placeholder="Type account digits, client name, national ID, or client ID..."
                                    />
                                </Field>

                                {/* Resolved Source Account Card */}
                                <AnimatePresence mode="wait">
                                    {resolvedDirectFromAcc ? (
                                        <motion.div
                                            key="order-resolved-src"
                                            initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                            animate={{ opacity: 1, y: 0, scale: 1 }}
                                            exit={{ opacity: 0, y: -6, scale: 0.98 }}
                                            transition={{ duration: 0.18 }}
                                            className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between text-xs shadow-2xs"
                                        >
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold text-emerald-900 font-mono text-sm">{resolvedDirectFromAcc.account_number}</span>
                                                    <span className="px-1.5 py-0.5 rounded bg-emerald-200/70 text-emerald-800 text-[10px] font-bold">
                                                        {resolvedDirectFromAcc.account_type_code}
                                                    </span>
                                                    <span className="text-[10px] text-emerald-700 font-medium">
                                                        {resolvedDirectFromAcc.status_code}
                                                    </span>
                                                </div>
                                                <p className="text-slate-600">
                                                    Holder: <strong className="text-slate-900">{resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) || "Internal Client" : "Standard Account"}</strong>
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px] text-slate-500 uppercase tracking-wider block">Available Balance</span>
                                                <span className="font-mono font-bold text-emerald-900 text-sm">
                                                    {Number(resolvedDirectFromAcc.balance?.available_balance ?? 0).toLocaleString()} {resolvedDirectFromAcc.currency_code}
                                                </span>
                                            </div>
                                        </motion.div>
                                    ) : directFromAccountInput.trim().length >= 3 ? (
                                        <motion.div
                                            key="order-src-not-found"
                                            initial={{ opacity: 0, y: -4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0 }}
                                            className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                        >
                                            <span>⚠️</span>
                                            <span>Account number <strong>"{directFromAccountInput}"</strong> not found. Check digits or paste full account number.</span>
                                        </motion.div>
                                    ) : null}
                                </AnimatePresence>
                            </div>

                            {/* Sibling accounts of the same client (1-click recommendation) */}
                            <AnimatePresence>
                                {resolvedDirectFromAcc && (
                                    (() => {
                                        const siblingAccounts = accounts.filter(
                                            (a) =>
                                                a.id !== resolvedDirectFromAcc.id &&
                                                resolvedDirectFromAcc.client_id &&
                                                a.client_id === resolvedDirectFromAcc.client_id &&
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
                                                        <span>✨ Client's Other Accounts (1-Click Fill)</span>
                                                        <span className="font-normal text-indigo-700 font-sans text-xs">
                                                            ({resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) : ""})
                                                        </span>
                                                    </span>
                                                    <span className="text-[10px] text-indigo-600 font-medium">Click to fill destination</span>
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {siblingAccounts.map((sib) => {
                                                        const isSelected = directToAccountInput.trim().toLowerCase() === sib.account_number.toLowerCase();
                                                        return (
                                                            <motion.button
                                                                key={sib.id}
                                                                type="button"
                                                                whileHover={{ scale: 1.03, y: -1 }}
                                                                whileTap={{ scale: 0.97 }}
                                                                onClick={() => {
                                                                    setDirectToAccountInput(sib.account_number);
                                                                    setTransferError(null);
                                                                }}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition border ${
                                                                    isSelected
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
                                <Field label="Credit (Destination) Account — Search by Account #, Name, ID, or Client # *">
                                    <AccountSearchInput
                                        required
                                        value={directToAccountInput}
                                        onChange={(val) => {
                                            setDirectToAccountInput(val);
                                            setTransferError(null);
                                        }}
                                        accounts={accounts}
                                        clients={clients}
                                        clientMap={clientMap}
                                        excludeAccountId={resolvedDirectFromAcc?.id}
                                        placeholder="Type destination account digits, client name, national ID..."
                                    />
                                </Field>

                                {/* Resolved Destination Account Card */}
                                <AnimatePresence mode="wait">
                                    {resolvedDirectToAcc ? (
                                        <motion.div
                                            key="order-resolved-dest"
                                            initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                            animate={{ opacity: 1, y: 0, scale: 1 }}
                                            exit={{ opacity: 0, y: -6, scale: 0.98 }}
                                            transition={{ duration: 0.18 }}
                                            className={`p-3 rounded-xl border text-xs flex items-center justify-between shadow-2xs ${
                                                resolvedDirectFromAcc?.id === resolvedDirectToAcc.id
                                                    ? "bg-rose-50 border-rose-200"
                                                    : "bg-blue-50/70 border-blue-200"
                                            }`}
                                        >
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold text-blue-900 font-mono text-sm">{resolvedDirectToAcc.account_number}</span>
                                                    <span className="px-1.5 py-0.5 rounded bg-blue-200/70 text-blue-800 text-[10px] font-bold">
                                                        {resolvedDirectToAcc.account_type_code}
                                                    </span>
                                                    {resolvedDirectFromAcc?.client_id && resolvedDirectToAcc.client_id === resolvedDirectFromAcc.client_id && (
                                                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                                            ★ Same Client
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-slate-600">
                                                    Beneficiary: <strong className="text-slate-900">{resolvedDirectToAcc.client_id ? clientMap.get(resolvedDirectToAcc.client_id) || "Internal Client" : "Standard Account"}</strong>
                                                </p>
                                                {resolvedDirectFromAcc?.id === resolvedDirectToAcc.id && (
                                                    <p className="text-rose-600 font-semibold text-[11px] pt-1">
                                                        ⚠️ Source and Destination accounts cannot be the same.
                                                    </p>
                                                )}
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px] text-slate-500 uppercase tracking-wider block">Current Balance</span>
                                                <span className="font-mono font-bold text-blue-900 text-sm">
                                                    {Number(resolvedDirectToAcc.balance?.available_balance ?? 0).toLocaleString()} {resolvedDirectToAcc.currency_code}
                                                </span>
                                            </div>
                                        </motion.div>
                                    ) : directToAccountInput.trim().length >= 3 ? (
                                        <motion.div
                                            key="order-dest-not-found"
                                            initial={{ opacity: 0, y: -4 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            exit={{ opacity: 0 }}
                                            className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                        >
                                            <span>⚠️</span>
                                            <span>Account number <strong>"{directToAccountInput}"</strong> not found. Check digits or paste full account number.</span>
                                        </motion.div>
                                    ) : null}
                                </AnimatePresence>
                            </div>

                            <Field label="Transfer Amount (RWF) *">
                                <Input
                                    type="number"
                                    required
                                    min="1"
                                    step="any"
                                    value={directTransferForm.amount || ""}
                                    onChange={(e) => setDirectTransferForm({ ...directTransferForm, amount: Number(e.target.value) })}
                                    placeholder="e.g. 250000"
                                    className="font-mono text-base font-bold text-slate-900"
                                />
                            </Field>

                            <Field label="Transfer Purpose / Narration">
                                <Input
                                    value={directTransferForm.notes}
                                    onChange={(e) => setDirectTransferForm({ ...directTransferForm, notes: e.target.value })}
                                    placeholder="e.g. Internal settlement / Customer book transfer"
                                />
                            </Field>

                            {/* Tariff Calculation Breakdown */}
                            {directTransferForm.amount > 0 && (
                                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-indigo-950 flex items-center gap-1.5">
                                            <span>📊</span> Standard Tariff Fee Applied:
                                        </span>
                                        <span className="font-mono font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                                            {calculatedInternalFee?.fee_definition_code || "INTERNAL_TRANSFER_FEE"}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-indigo-100 text-[11px]">
                                        <div>
                                            <span className="text-slate-500 block">Transfer Principal:</span>
                                            <span className="font-bold text-slate-800">{Number(directTransferForm.amount).toLocaleString()} {directTransferForm.currency_code}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-500 block">Tariff + Tax Fee:</span>
                                            <span className="font-bold text-indigo-700 font-mono">
                                                {isCalculatingInternalFee ? "Calculating..." : `${Number(calculatedInternalFee?.total_fee || 0).toLocaleString()} ${directTransferForm.currency_code}`}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-slate-500 block">Total Source Debit:</span>
                                            <span className="font-black text-slate-900 font-mono">
                                                {(Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0)).toLocaleString()} {directTransferForm.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                    {calculatedInternalFee?.calculation_breakdown && (
                                        <p className="text-[10px] text-indigo-600/90 font-mono">
                                            Rule: {calculatedInternalFee.calculation_breakdown}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                                <Button variant="ghost" onClick={() => setShowNewOrderModal(false)}>
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={
                                        directTransferMut.isPending ||
                                        !resolvedDirectFromAcc ||
                                        !resolvedDirectToAcc ||
                                        resolvedDirectFromAcc.id === resolvedDirectToAcc.id ||
                                        directTransferForm.amount <= 0 ||
                                        ((Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0)) >
                                            Number(resolvedDirectFromAcc.balance?.available_balance || 0))
                                    }
                                >
                                    {directTransferMut.isPending ? "Executing Transfer..." : "Execute Internal Transfer"}
                                </Button>
                            </div>
                        </form>
                    )}

                    {/* Mode 2: EXTERNAL RSWITCH ECASH TRANSFER */}
                    {transferType === "EXTERNAL" && (
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                const effectiveChannelId = orderForm.payment_channel_id || (channels.find(c => c.code === "RSWITCH_ECASH")?.id || channels[0]?.id || "");
                                createOrderMut.mutate({ ...orderForm, payment_channel_id: effectiveChannelId });
                            }}
                            className="space-y-4"
                        >
                            <Field label="Source Debit Account *">
                                <Select
                                    required
                                    value={orderForm.account_id}
                                    onChange={(e) => setOrderForm({ ...orderForm, account_id: e.target.value })}
                                >
                                    <option value="">-- Select Source Account * --</option>
                                    {accounts.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code}) · Avail: {Number(a.available_balance || 0).toLocaleString()} {a.currency_code}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Field label="Interbank Payment Rail *">
                                    <div className="p-2.5 bg-emerald-50/80 border border-emerald-300 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xl">⚡</span>
                                            <div>
                                                <p className="text-xs font-bold text-slate-900 leading-tight">RSwitch eCash</p>
                                                <p className="text-[10px] text-emerald-700 font-semibold font-mono">National Interbank Switch · T+0</p>
                                            </div>
                                        </div>
                                        <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-emerald-600 text-white shadow-xs">
                                            National Rail
                                        </span>
                                    </div>
                                </Field>

                                <Field label="Remittance Amount (RWF) *">
                                    <Input
                                        type="number"
                                        required
                                        min="1"
                                        step="any"
                                        value={orderForm.amount || ""}
                                        onChange={(e) => setOrderForm({ ...orderForm, amount: Number(e.target.value) })}
                                        placeholder="e.g. 500000"
                                        className="font-mono text-base font-bold text-slate-900"
                                    />
                                </Field>
                            </div>

                            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                                <div className="flex items-center justify-between">
                                    <p className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                                        <span>🏛️</span> Beneficiary Destination Details (RSwitch eCash)
                                    </p>
                                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                        ⚡ RSwitch Interbank
                                    </span>
                                </div>

                                <Field label="Beneficiary Legal Name / Company *">
                                    <Input
                                        required
                                        value={orderForm.beneficiary_name}
                                        onChange={(e) => setOrderForm({ ...orderForm, beneficiary_name: e.target.value })}
                                        placeholder="e.g. Rwanda Energy Group (REG) / John Doe"
                                    />
                                </Field>

                                <div className="space-y-2">
                                    <Field label="Destination Bank / Institution (RSwitch Network) *">
                                        <Input
                                            required
                                            list="rwanda-banks-datalist"
                                            value={orderForm.beneficiary_bank || ""}
                                            onChange={(e) => setOrderForm({ ...orderForm, beneficiary_bank: e.target.value })}
                                            placeholder="Select or type bank name (e.g. Bank of Kigali, Equity, BPR...)"
                                        />
                                        <datalist id="rwanda-banks-datalist">
                                            <option value="Bank of Kigali Plc (BK)" />
                                            <option value="BPR Bank Rwanda Plc (Atlas Mara)" />
                                            <option value="Equity Bank Rwanda Plc" />
                                            <option value="I&M Bank Rwanda Plc" />
                                            <option value="Ecobank Rwanda Ltd" />
                                            <option value="NCBA Bank Rwanda Plc" />
                                            <option value="Access Bank Rwanda Plc" />
                                            <option value="Cogebanque (Equity Group)" />
                                            <option value="Guaranty Trust Bank (GTBank Rwanda)" />
                                            <option value="Zigama CSS" />
                                            <option value="Urwego Bank Plc" />
                                            <option value="Unguka Bank Plc" />
                                            <option value="COPEDU Ltd" />
                                            <option value="MTN Rwanda Mobile Money" />
                                            <option value="Airtel Money Rwanda" />
                                        </datalist>
                                    </Field>

                                    {/* Quick Select Popular Banks */}
                                    <div className="flex flex-wrap gap-1.5 items-center">
                                        <span className="text-[10px] text-slate-400 font-semibold uppercase mr-0.5">Quick Pick:</span>
                                        {[
                                            "Bank of Kigali Plc",
                                            "Equity Bank Rwanda",
                                            "BPR Bank Rwanda",
                                            "I&M Bank Rwanda",
                                            "Ecobank Rwanda",
                                            "MTN Mobile Money",
                                            "Airtel Money",
                                        ].map((b) => (
                                            <button
                                                key={b}
                                                type="button"
                                                onClick={() => setOrderForm((prev) => ({ ...prev, beneficiary_bank: b }))}
                                                className={`px-2 py-0.5 text-[11px] rounded font-medium border transition ${
                                                    orderForm.beneficiary_bank === b
                                                        ? "bg-indigo-50 text-indigo-700 border-indigo-300 font-semibold"
                                                        : "bg-white hover:bg-slate-100 text-slate-600 border-slate-200"
                                                }`}
                                            >
                                                {b.replace(" Plc", "").replace(" Rwanda", "")}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <Field label="Beneficiary Account Number / Phone / IBAN *">
                                    <Input
                                        required
                                        value={orderForm.beneficiary_account || ""}
                                        onChange={(e) => setOrderForm({ ...orderForm, beneficiary_account: e.target.value })}
                                        placeholder="e.g. 00040-0694827-21 or 0788123456"
                                        className="font-mono"
                                    />
                                </Field>
                            </div>

                            <Field label="Payment Reference / Narration">
                                <Input
                                    value={orderForm.external_reference || ""}
                                    onChange={(e) => setOrderForm({ ...orderForm, external_reference: e.target.value })}
                                    placeholder="e.g. Supplier Invoice #9842 / School Fees"
                                />
                            </Field>

                            {/* Tariff Calculation Breakdown */}
                            {orderForm.amount > 0 && (
                                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                                            <span>📊</span> Interbank Clearing Tariff Applied:
                                        </span>
                                        <span className="font-mono font-bold text-emerald-800 bg-white px-2 py-0.5 rounded border border-emerald-200">
                                            {calculatedExternalFee?.fee_definition_code || "INTERBANK_RSWITCH_TRANSFER"}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-emerald-100 text-[11px]">
                                        <div>
                                            <span className="text-slate-500 block">Transfer Principal:</span>
                                            <span className="font-bold text-slate-800">{Number(orderForm.amount).toLocaleString()} {orderForm.currency_code}</span>
                                        </div>
                                        <div>
                                            <span className="text-slate-500 block">Tariff + Tax Fee:</span>
                                            <span className="font-bold text-emerald-800 font-mono">
                                                {isCalculatingExternalFee ? "Calculating..." : `${Number(calculatedExternalFee?.total_fee || 0).toLocaleString()} ${orderForm.currency_code}`}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-slate-500 block">Total Customer Debit:</span>
                                            <span className="font-black text-slate-900 font-mono">
                                                {(Number(orderForm.amount) + Number(calculatedExternalFee?.total_fee || 0)).toLocaleString()} {orderForm.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                    {calculatedExternalFee?.calculation_breakdown && (
                                        <p className="text-[10px] text-emerald-700/90 font-mono">
                                            Rule: {calculatedExternalFee.calculation_breakdown}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                                <Button variant="ghost" onClick={() => setShowNewOrderModal(false)}>
                                    Cancel
                                </Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={createOrderMut.isPending || !orderForm.account_id || !orderForm.beneficiary_name || orderForm.amount <= 0}
                                >
                                    {createOrderMut.isPending ? "Creating Order..." : "Create Draft Order"}
                                </Button>
                            </div>
                        </form>
                    )}
                </div>
            </Modal>

            {/* Modal 3: View Order Details & Audit Trail */}
            {viewOrderDetails && (
                <Modal open={!!viewOrderDetails} title={`Payment Order #${viewOrderDetails.order_number}`} onClose={() => setViewOrderDetails(null)}>
                    <div className="space-y-4 text-xs">
                        <div className="flex justify-between items-center p-3 bg-slate-50 rounded-xl border border-slate-200">
                            <div>
                                <p className="text-[10px] uppercase font-bold text-slate-400">Order Status</p>
                                <div className="mt-1">{renderStatusBadge(viewOrderDetails.status_code)}</div>
                            </div>
                            <div className="text-right">
                                <p className="text-[10px] uppercase font-bold text-slate-400">Remittance Amount</p>
                                <p className="text-base font-black font-mono text-slate-900">
                                    {Number(viewOrderDetails.amount).toLocaleString()} {viewOrderDetails.currency_code}
                                </p>
                            </div>
                        </div>

                        <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-200 grid grid-cols-3 gap-2 text-xs">
                            <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Remittance Principal:</span>
                                <span className="font-bold text-slate-800">{Number(viewOrderDetails.amount).toLocaleString()} {viewOrderDetails.currency_code}</span>
                            </div>
                            <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Applied Tariff Fee:</span>
                                <span className="font-bold text-indigo-700 font-mono">
                                    {Number(viewOrderDetails.fee_amount || 0).toLocaleString()} {viewOrderDetails.currency_code}
                                </span>
                            </div>
                            <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Total Account Debit:</span>
                                <span className="font-black text-slate-900 font-mono">
                                    {(Number(viewOrderDetails.amount) + Number(viewOrderDetails.fee_amount || 0)).toLocaleString()} {viewOrderDetails.currency_code}
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 p-3 bg-white rounded-xl border border-slate-200">
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Beneficiary Name</span>
                                <span className="font-bold text-slate-800">{viewOrderDetails.beneficiary_name}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Destination Bank</span>
                                <span className="font-bold text-slate-800">{viewOrderDetails.beneficiary_bank || "—"}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Account / Phone</span>
                                <span className="font-mono font-semibold">{viewOrderDetails.beneficiary_account || "—"}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Reference</span>
                                <span className="font-mono">{viewOrderDetails.external_reference || "—"}</span>
                            </div>
                        </div>

                        {viewOrderDetails.failure_reason && (
                            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 text-xs">
                                <span className="font-bold block">Failure Reason:</span>
                                <span>{viewOrderDetails.failure_reason}</span>
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                            {viewOrderDetails.status_code === "DRAFT" && canCreateOrder && (
                                <Button
                                    variant="primary"
                                    onClick={() => submitOrderMut.mutate(viewOrderDetails.id)}
                                    disabled={submitOrderMut.isPending}
                                >
                                    Submit for Checker Approval
                                </Button>
                            )}
                            {(viewOrderDetails.status_code === "SUBMITTED" || viewOrderDetails.status_code === "PENDING_APPROVAL") && canApproveOrder && (
                                viewOrderDetails.created_by === user?.id ? (
                                    <div className="flex items-center gap-2 bg-amber-50 text-amber-900 border border-amber-200 px-3 py-1.5 rounded-lg text-xs font-semibold">
                                        <span>🔒 Dual-Control Enforced: You created this order. Another authorized supervisor must verify and settle it.</span>
                                    </div>
                                ) : (
                                    <>
                                        <Button
                                            variant="danger"
                                            onClick={() => setFailOrderTarget(viewOrderDetails)}
                                        >
                                            Reject Order
                                        </Button>
                                        <Button
                                            className="!bg-emerald-600 hover:!bg-emerald-700 text-white"
                                            onClick={() => completeOrderMut.mutate({ orderId: viewOrderDetails.id })}
                                            disabled={completeOrderMut.isPending}
                                        >
                                            Approve & Settle Now
                                        </Button>
                                    </>
                                )
                            )}
                            <Button variant="ghost" onClick={() => setViewOrderDetails(null)}>
                                Close
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal 4: Reject / Fail Order Reason */}
            {failOrderTarget && (
                <Modal open={!!failOrderTarget} title="Reject Payment Order" onClose={() => setFailOrderTarget(null)}>
                    <div className="space-y-4">
                        <p className="text-xs text-slate-600">
                            Please provide a mandatory audit justification for rejecting payment order #{failOrderTarget.order_number}:
                        </p>
                        <Field label="Rejection Reason *">
                            <Input
                                required
                                value={failReason}
                                onChange={(e) => setFailReason(e.target.value)}
                                placeholder="e.g. Beneficiary account mismatch / Insufficient KYC documentation"
                            />
                        </Field>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button variant="ghost" onClick={() => setFailOrderTarget(null)}>
                                Cancel
                            </Button>
                            <Button
                                variant="danger"
                                disabled={!failReason.trim() || failOrderMut.isPending}
                                onClick={() =>
                                    failOrderMut.mutate({
                                        orderId: failOrderTarget.id,
                                        reason: failReason,
                                    })
                                }
                            >
                                Confirm Rejection
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal 5: Add Payment Channel */}
            <Modal open={showNewChannelModal} title="Configure New Payment Channel" onClose={() => setShowNewChannelModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createChannelMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Channel Code *">
                            <Input
                                required
                                value={channelForm.code || ""}
                                onChange={(e) => setChannelForm({ ...channelForm, code: e.target.value.toUpperCase() })}
                                placeholder="e.g. RTGS_RWA"
                            />
                        </Field>
                        <Field label="Channel Standard *">
                            <Select
                                required
                                value={channelForm.channel_code}
                                onChange={(e) => setChannelForm({ ...channelForm, channel_code: e.target.value })}
                            >
                                <option value="RTGS">RTGS (High-Value Real-Time)</option>
                                <option value="SWIFT">SWIFT (Cross-Border Remittance)</option>
                                <option value="ACH">ACH (Automated Clearing House)</option>
                                <option value="MOBILE_MONEY">Mobile Money (MNO API)</option>
                                <option value="CARD">Card Network (Visa / Mastercard)</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Channel Display Name *">
                        <Input
                            required
                            value={channelForm.name || ""}
                            onChange={(e) => setChannelForm({ ...channelForm, name: e.target.value })}
                            placeholder="e.g. BNR Real Time Gross Settlement"
                        />
                    </Field>

                    <Field label="Description">
                        <Input
                            value={channelForm.description || ""}
                            onChange={(e) => setChannelForm({ ...channelForm, description: e.target.value })}
                            placeholder="e.g. National interbank real-time gross settlement"
                        />
                    </Field>

                    <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.is_instant}
                                onChange={(e) => setChannelForm({ ...channelForm, is_instant: e.target.checked })}
                                className="rounded text-indigo-600"
                            />
                            <span>Instant Settlement</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.is_cross_border}
                                onChange={(e) => setChannelForm({ ...channelForm, is_cross_border: e.target.checked })}
                                className="rounded text-indigo-600"
                            />
                            <span>Cross-Border</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.requires_approval}
                                onChange={(e) => setChannelForm({ ...channelForm, requires_approval: e.target.checked })}
                                className="rounded text-indigo-600"
                            />
                            <span>Require Checker</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                        <Button variant="ghost" onClick={() => setShowNewChannelModal(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={createChannelMut.isPending || !channelForm.code || !channelForm.name}>
                            Save Payment Channel
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Modal 6: Add Provider */}
            <Modal open={showNewProviderModal} title="Register Payment Provider" onClose={() => setShowNewProviderModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createProviderMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Provider Code *">
                            <Input
                                required
                                value={providerForm.code || ""}
                                onChange={(e) => setProviderForm({ ...providerForm, code: e.target.value.toUpperCase() })}
                                placeholder="e.g. BK_RWA"
                            />
                        </Field>
                        <Field label="Provider Category *">
                            <Select
                                required
                                value={providerForm.provider_type_code}
                                onChange={(e) => setProviderForm({ ...providerForm, provider_type_code: e.target.value })}
                            >
                                <option value="COMMERCIAL_BANK">Commercial Bank</option>
                                <option value="CENTRAL_BANK">Central Bank</option>
                                <option value="MNO">Mobile Network Operator (MNO)</option>
                                <option value="PSP">Payment Service Provider (PSP)</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Provider Official Name *">
                        <Input
                            required
                            value={providerForm.name || ""}
                            onChange={(e) => setProviderForm({ ...providerForm, name: e.target.value })}
                            placeholder="e.g. Bank of Kigali Plc"
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="SWIFT / BIC Code">
                            <Input
                                value={providerForm.swift_bic || ""}
                                onChange={(e) => setProviderForm({ ...providerForm, swift_bic: e.target.value.toUpperCase() })}
                                placeholder="e.g. BKIGRWRW"
                                className="font-mono"
                            />
                        </Field>
                        <Field label="Country Code">
                            <Input
                                value={providerForm.country_code || "RWA"}
                                onChange={(e) => setProviderForm({ ...providerForm, country_code: e.target.value.toUpperCase() })}
                                maxLength={3}
                                className="font-mono"
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                        <Button variant="ghost" onClick={() => setShowNewProviderModal(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={createProviderMut.isPending || !providerForm.code || !providerForm.name}>
                            Register Provider
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* Modal: Direct Internal Account-to-Account Transfer */}
            <Modal
                open={showDirectTransferModal}
                title="⚡ Direct Internal Account Transfer"
                onClose={() => {
                    setShowDirectTransferModal(false);
                    setTransferError(null);
                }}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        directTransferMut.mutate();
                    }}
                    className="space-y-4"
                >
                    {transferError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center justify-between">
                            <span>⚠️ {transferError}</span>
                            <button type="button" onClick={() => setTransferError(null)} className="text-rose-600 hover:text-rose-900">✕</button>
                        </div>
                    )}

                    {/* Source Account Number Field */}
                    <div className="space-y-2">
                        <Field label="Source Account (Debit) — Search by Account #, Name, ID, or Client # *">
                            <AccountSearchInput
                                required
                                value={directFromAccountInput}
                                onChange={(val) => {
                                    setDirectFromAccountInput(val);
                                    setTransferError(null);
                                }}
                                accounts={accounts}
                                clients={clients}
                                clientMap={clientMap}
                                placeholder="Type account digits, client name, national ID, or client ID..."
                            />
                        </Field>

                        {/* Resolved Source Account Card */}
                        <AnimatePresence mode="wait">
                            {resolvedDirectFromAcc ? (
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
                                            <span className="font-bold text-emerald-900 font-mono text-sm">{resolvedDirectFromAcc.account_number}</span>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-200/70 text-emerald-800 text-[10px] font-bold">
                                                {resolvedDirectFromAcc.account_type_code}
                                            </span>
                                            <span className="text-[10px] text-emerald-700 font-medium">
                                                {resolvedDirectFromAcc.status_code}
                                            </span>
                                        </div>
                                        <p className="text-slate-600">
                                            Holder: <strong className="text-slate-900">{resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) || "Internal Client" : "Standard Account"}</strong>
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase tracking-wider block">Available Balance</span>
                                        <span className="font-mono font-bold text-emerald-900 text-sm">
                                            {Number(resolvedDirectFromAcc.balance?.available_balance ?? 0).toLocaleString()} {resolvedDirectFromAcc.currency_code}
                                        </span>
                                    </div>
                                </motion.div>
                            ) : directFromAccountInput.trim().length >= 3 ? (
                                <motion.div
                                    key="source-not-found"
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                >
                                    <span>⚠️</span>
                                    <span>Account number <strong>"{directFromAccountInput}"</strong> not found. Check digits or paste full account number.</span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>

                    {/* Quick Selection: Sibling Accounts belonging to the same client */}
                    <AnimatePresence>
                        {resolvedDirectFromAcc && (
                            (() => {
                                const siblingAccounts = accounts.filter(
                                    (a) =>
                                        a.id !== resolvedDirectFromAcc.id &&
                                        resolvedDirectFromAcc.client_id &&
                                        a.client_id === resolvedDirectFromAcc.client_id &&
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
                                                <span>✨ Client's Other Accounts (1-Click Fill)</span>
                                                <span className="font-normal text-indigo-700 font-sans text-xs">
                                                    ({resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) : ""})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-indigo-600 font-medium">1-Click Pair</span>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {siblingAccounts.map((sib) => {
                                                const isSelected = directToAccountInput.trim().toLowerCase() === sib.account_number.toLowerCase();
                                                return (
                                                    <motion.button
                                                        key={sib.id}
                                                        type="button"
                                                        whileHover={{ scale: 1.03, y: -1 }}
                                                        whileTap={{ scale: 0.97 }}
                                                        onClick={() => {
                                                            setDirectToAccountInput(sib.account_number);
                                                            setTransferError(null);
                                                        }}
                                                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition border ${
                                                            isSelected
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
                        <Field label="Destination Account (Credit) — Search by Account #, Name, ID, or Client # *">
                            <AccountSearchInput
                                required
                                value={directToAccountInput}
                                onChange={(val) => {
                                    setDirectToAccountInput(val);
                                    setTransferError(null);
                                }}
                                accounts={accounts}
                                clients={clients}
                                clientMap={clientMap}
                                excludeAccountId={resolvedDirectFromAcc?.id}
                                placeholder="Type destination account digits, client name, national ID..."
                            />
                        </Field>

                        {/* Resolved Destination Account Card */}
                        <AnimatePresence mode="wait">
                            {resolvedDirectToAcc ? (
                                <motion.div
                                    key="resolved-dest"
                                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                                    transition={{ duration: 0.18 }}
                                    className={`p-3 rounded-xl border text-xs flex items-center justify-between shadow-2xs ${
                                        resolvedDirectFromAcc?.id === resolvedDirectToAcc.id
                                            ? "bg-rose-50 border-rose-200"
                                            : "bg-blue-50/70 border-blue-200"
                                    }`}
                                >
                                    <div className="space-y-0.5">
                                        <div className="flex items-center gap-2">
                                            <span className="font-bold text-blue-900 font-mono text-sm">{resolvedDirectToAcc.account_number}</span>
                                            <span className="px-1.5 py-0.5 rounded bg-blue-200/70 text-blue-800 text-[10px] font-bold">
                                                {resolvedDirectToAcc.account_type_code}
                                            </span>
                                            {resolvedDirectFromAcc?.client_id && resolvedDirectToAcc.client_id === resolvedDirectFromAcc.client_id && (
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold">
                                                    ★ Same Client
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-slate-600">
                                            Beneficiary: <strong className="text-slate-900">{resolvedDirectToAcc.client_id ? clientMap.get(resolvedDirectToAcc.client_id) || "Internal Client" : "Standard Account"}</strong>
                                        </p>
                                        {resolvedDirectFromAcc?.id === resolvedDirectToAcc.id && (
                                            <p className="text-rose-600 font-semibold text-[11px] pt-1">
                                                ⚠️ Source and Destination accounts cannot be the same.
                                            </p>
                                        )}
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase tracking-wider block">Current Balance</span>
                                        <span className="font-mono font-bold text-blue-900 text-sm">
                                            {Number(resolvedDirectToAcc.balance?.available_balance ?? 0).toLocaleString()} {resolvedDirectToAcc.currency_code}
                                        </span>
                                    </div>
                                </motion.div>
                            ) : directToAccountInput.trim().length >= 3 ? (
                                <motion.div
                                    key="dest-not-found"
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0 }}
                                    className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs flex items-center gap-2"
                                >
                                    <span>⚠️</span>
                                    <span>Account number <strong>"{directToAccountInput}"</strong> not found. Check digits or paste full account number.</span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>

                    {/* Transfer Amount & Currency */}
                    <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-3">
                            <div className="col-span-2">
                                <Field label="Transfer Amount *">
                                    <Input
                                        type="number"
                                        required
                                        min={1}
                                        step="any"
                                        value={directTransferForm.amount || ""}
                                        onChange={(e) => {
                                            setDirectTransferForm({ ...directTransferForm, amount: Number(e.target.value) });
                                            setTransferError(null);
                                        }}
                                        placeholder="0.00"
                                    />
                                </Field>
                            </div>
                            <div>
                                <Field label="Currency">
                                    <Input
                                        readOnly
                                        value={directTransferForm.currency_code}
                                        className="bg-slate-100 font-mono font-bold text-center"
                                    />
                                </Field>
                            </div>
                        </div>

                        {/* Quick Percentage Buttons */}
                        {selectedDirectFromAcc && (
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-slate-400 font-medium">Quick Amount:</span>
                                {[0.25, 0.5, 0.75, 1.0].map((pct) => {
                                    const avail = Number(selectedDirectFromAcc.balance?.available_balance || 0);
                                    const amt = Math.floor(avail * pct);
                                    return (
                                        <button
                                            key={pct}
                                            type="button"
                                            disabled={avail <= 0}
                                            onClick={() => setDirectTransferForm({ ...directTransferForm, amount: amt })}
                                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] transition disabled:opacity-40"
                                        >
                                            {pct === 1.0 ? "MAX (100%)" : `${pct * 100}%`}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Dynamic Fee & Net Calculation Breakdown */}
                    <AnimatePresence>
                        {directTransferForm.amount > 0 && selectedDirectFromAcc && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="p-3 bg-slate-50/90 rounded-xl border border-slate-200/90 space-y-2 text-xs overflow-hidden shadow-2xs"
                            >
                                <div className="flex justify-between items-center text-slate-600">
                                    <span>Transfer Amount:</span>
                                    <span className="font-mono font-semibold text-slate-900">
                                        {Number(directTransferForm.amount).toLocaleString()} {directTransferForm.currency_code}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center text-slate-600">
                                    <span className="flex items-center gap-1">
                                        <span>Internal Transfer Fee:</span>
                                        {isCalculatingInternalFee && <Spinner size="sm" />}
                                    </span>
                                    <span className="font-mono font-semibold text-slate-900">
                                        {calculatedInternalFee?.total_fee
                                            ? `${Number(calculatedInternalFee.total_fee).toLocaleString()} ${directTransferForm.currency_code}`
                                            : "0.00 RWF (Free)"}
                                    </span>
                                </div>
                                <div className="pt-2 border-t border-slate-200 flex justify-between items-center font-bold text-slate-900">
                                    <span>Total Source Deduction:</span>
                                    <span className="font-mono text-indigo-700">
                                        {(Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0)).toLocaleString()} {directTransferForm.currency_code}
                                    </span>
                                </div>

                                {/* Balance Simulation */}
                                {(() => {
                                    const srcBal = Number(resolvedDirectFromAcc.balance?.available_balance || 0);
                                    const totalDed = Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0);
                                    const isInsufficient = totalDed > srcBal;
                                    const destAcc = resolvedDirectToAcc;
                                    const dstBal = Number(destAcc?.balance?.available_balance || 0);

                                    return (
                                        <div className="mt-2 pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-[11px]">
                                            <div className={`p-2 rounded-lg ${isInsufficient ? "bg-red-50 text-red-800 border border-red-200" : "bg-white text-slate-700 border border-slate-200/70"}`}>
                                                <span className="block font-semibold">Source Account After:</span>
                                                <span className="font-mono font-bold">
                                                    {(srcBal - totalDed).toLocaleString()} {resolvedDirectFromAcc.currency_code}
                                                </span>
                                                {isInsufficient && (
                                                    <span className="block text-[10px] text-red-600 font-bold mt-0.5">⚠️ Insufficient Funds</span>
                                                )}
                                            </div>
                                            {destAcc && (
                                                <div className="p-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                    <span className="block font-semibold">Destination After:</span>
                                                    <span className="font-mono font-bold">
                                                        {(dstBal + Number(directTransferForm.amount)).toLocaleString()} {resolvedDirectFromAcc.currency_code}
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
                    <Field label="Transfer Narrative / Memo">
                        <Input
                            value={directTransferForm.notes}
                            onChange={(e) => setDirectTransferForm({ ...directTransferForm, notes: e.target.value })}
                            placeholder="e.g. Current to Savings internal transfer"
                        />
                    </Field>

                    {/* Action Buttons */}
                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setShowDirectTransferModal(false);
                                setTransferError(null);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            disabled={
                                directTransferMut.isPending ||
                                !resolvedDirectFromAcc ||
                                !resolvedDirectToAcc ||
                                directTransferForm.amount <= 0 ||
                                resolvedDirectFromAcc.id === resolvedDirectToAcc.id ||
                                (resolvedDirectFromAcc &&
                                    (Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0)) >
                                        Number(resolvedDirectFromAcc.balance?.available_balance || 0))
                            }
                        >
                            {directTransferMut.isPending ? "Executing Transfer..." : "⚡ Execute Transfer"}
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
