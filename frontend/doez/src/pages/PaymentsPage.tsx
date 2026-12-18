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
    type StandingOrder,
    type StandingOrderCreatePayload,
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
import { useLanguage } from "../context";

type ActiveTab = "orders" | "transfers" | "standing-orders" | "channels" | "providers";

export const PaymentsPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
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
        isAdmin ||
            hasPermission("PAYMENT_ORDER_APPROVE") ||
            hasPermission("PAYMENT_ORDER_COMPLETE") ||
            canApproveTransfer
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
    const [transferRejectTarget, setTransferRejectTarget] = useState<TransferRecord | null>(null);
    const [transferRejectReason, setTransferRejectReason] = useState("");
    const [standingOrderRejectTarget, setStandingOrderRejectTarget] = useState<StandingOrder | null>(null);
    const [standingOrderRejectReason, setStandingOrderRejectReason] = useState("");
    const [standingOrderHistoryId, setStandingOrderHistoryId] = useState<string | null>(null);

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

    const { data: standingOrders = [], isLoading: loadingStandingOrders } = useQuery({
        queryKey: ["standing-orders", institutionId],
        queryFn: () => PaymentsAPI.listStandingOrders({ institution_id: institutionId || undefined }),
        enabled: !!institutionId,
        refetchInterval: 30000,
    });

    const { data: standingOrderExecutions = [], isLoading: loadingStandingOrderExecutions } = useQuery({
        queryKey: ["standing-order-executions", standingOrderHistoryId],
        queryFn: () => PaymentsAPI.listStandingOrderExecutions(standingOrderHistoryId!),
        enabled: !!standingOrderHistoryId,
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

    const [standingOrderForm, setStandingOrderForm] = useState<{
        from_account_id: string;
        to_account_id: string;
        amount: number;
        currency_code: string;
        frequency_code: "WEEKLY" | "MONTHLY";
        schedule_day: number;
        start_date: string;
        end_date: string;
        notes: string;
    }>({
        from_account_id: "",
        to_account_id: "",
        amount: 0,
        currency_code: "RWF",
        frequency_code: "WEEKLY",
        schedule_day: 0,
        start_date: new Date().toISOString().slice(0, 10),
        end_date: "",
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
                toast.error(translate("Operation Prohibited"), check.message);
                throw new Error(check.message);
            }
            return PaymentsAPI.createOrder(payload);
        },
        onSuccess: (res: any) => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.success(translate("Payment Order Created"), `Order #${res?.order_number || res?.id || ""} drafted successfully.`);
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
            toast.error(translate("Order Creation Failed"), formatErrorMessage(err));
        },
    });

    const submitOrderMut = useMutation({
        mutationFn: (orderId: string) => {
            const check = checkFinancialOperationAllowed("submit payment orders");
            if (!check.allowed) {
                toast.error(translate("Operation Prohibited"), check.message);
                throw new Error(check.message);
            }
            return PaymentsAPI.submitOrder(orderId);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.info(translate("Order Submitted"), translate("Payment order submitted for maker-checker approval."));
        },
        onError: (err: any) => {
            toast.error(translate("Submission Failed"), formatErrorMessage(err));
        },
    });

    const completeOrderMut = useMutation({
        mutationFn: ({ orderId, ref }: { orderId: string; ref?: string }) => {
            return PaymentsAPI.completeOrder(orderId, ref);
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            toast.success(translate("Payment Settled"), translate("Payment order has been completed and GL ledger posted."));
            setViewOrderDetails(null);
        },
        onError: (err: any) => {
            toast.error(translate("Settlement Failed"), formatErrorMessage(err));
        },
    });

    const failOrderMut = useMutation({
        mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
            PaymentsAPI.failOrder(orderId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-orders"] });
            toast.warning(translate("Payment Rejected"), translate("Payment order marked as FAILED."));
            setFailOrderTarget(null);
            setFailReason("");
            setViewOrderDetails(null);
        },
        onError: (err: any) => {
            toast.error(translate("Rejection Error"), formatErrorMessage(err));
        },
    });

    const approveTransferMut = useMutation({
        mutationFn: (transferId: string) => PaymentsAPI.approveTransfer(transferId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["transfers"] });
            qc.invalidateQueries({ queryKey: ["accounts"] });
            qc.invalidateQueries({ queryKey: ["gl-transactions"] });
            toast.success(translate("Transfer Approved"), translate("Transfer approved and posted to the ledger."));
        },
        onError: (err: any) => toast.error(translate("Approval Failed"), formatErrorMessage(err)),
    });

    const rejectTransferMut = useMutation({
        mutationFn: ({ transferId, reason }: { transferId: string; reason: string }) =>
            PaymentsAPI.rejectTransfer(transferId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["transfers"] });
            toast.warning(translate("Transfer Rejected"), translate("Transfer rejected and not posted."));
            setTransferRejectTarget(null);
            setTransferRejectReason("");
        },
        onError: (err: any) => toast.error(translate("Rejection Failed"), formatErrorMessage(err)),
    });

    const createStandingOrderMut = useMutation({
        mutationFn: (payload: StandingOrderCreatePayload) => PaymentsAPI.createStandingOrder(payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["standing-orders"] });
            toast.info(translate("Standing Order Submitted"), translate("Standing order created and sent for supervisor approval."));
            setStandingOrderForm((form) => ({ ...form, amount: 0, notes: "", end_date: "" }));
        },
        onError: (err: any) => toast.error(translate("Standing Order Failed"), formatErrorMessage(err)),
    });

    const approveStandingOrderMut = useMutation({
        mutationFn: (orderId: string) => PaymentsAPI.approveStandingOrder(orderId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["standing-orders"] });
            toast.success(translate("Standing Order Approved"), translate("Standing order is now active."));
        },
        onError: (err: any) => toast.error(translate("Approval Failed"), formatErrorMessage(err)),
    });

    const rejectStandingOrderMut = useMutation({
        mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
            PaymentsAPI.rejectStandingOrder(orderId, reason),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["standing-orders"] });
            toast.warning(translate("Standing Order Rejected"), translate("Standing order was rejected."));
            setStandingOrderRejectTarget(null);
            setStandingOrderRejectReason("");
        },
        onError: (err: any) => toast.error(translate("Rejection Failed"), formatErrorMessage(err)),
    });

    const standingOrderStatusMut = useMutation({
        mutationFn: ({ orderId, action }: { orderId: string; action: "pause" | "resume" | "cancel" }) =>
            PaymentsAPI.updateStandingOrderStatus(orderId, action),
        onSuccess: (order) => {
            qc.invalidateQueries({ queryKey: ["standing-orders"] });
            toast.success(translate("Standing Order Updated"), `${order.status_code}`);
        },
        onError: (err: any) => toast.error(translate("Update Failed"), formatErrorMessage(err)),
    });

    const directTransferMut = useMutation({
        mutationFn: async () => {
            const check = checkFinancialOperationAllowed("execute fund transfers");
            if (!check.allowed) {
                toast.error(translate("Operation Prohibited"), check.message);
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
            const feeAmt = Number(calculatedInternalFee?.total_fee ?? res?.fee_amount ?? 0);
            const refNumber = res?.external_reference || res?.reference_number || (res?.id ? `TRF-${String(res.id).slice(0, 8).toUpperCase()}` : `TRF-${Date.now()}`);

            toast.info(
                translate("Transfer Submitted for Approval"),
                `Transfer of ${amountFormatted} ${curr} from #${resolvedDirectFromAcc?.account_number} to #${resolvedDirectToAcc?.account_number} is awaiting supervisor approval. Reference: ${refNumber}`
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
            toast.error(translate("Transfer Failed"), msg);
        },
    });

    const createChannelMut = useMutation({
        mutationFn: () => PaymentsAPI.createChannel(channelForm),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["payment-channels"] });
            toast.success(translate("Channel Registered"), `Payment channel "${channelForm.name}" registered successfully.`);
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
            toast.error(translate("Channel Registration Failed"), formatErrorMessage(err));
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
            toast.success(translate("Provider Registered"), `Payment provider "${providerForm.name}" registered successfully.`);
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
                return <Badge color="green"> {translate("COMPLETED")}</Badge>;
            case "SUBMITTED":
            case "PENDING_APPROVAL":
                return <Badge color="yellow">{translate("⏳ AWAITING APPROVAL")}</Badge>;
            case "DRAFT":
                return <Badge color="gray"> {translate("DRAFT")}</Badge>;
            case "PROCESSING":
                return <Badge color="blue">{translate("PROCESSING")}</Badge>;
            case "FAILED":
                return <Badge color="red"> {translate("FAILED")}</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header & Tenant Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-ink flex items-center gap-2">
                        <span> {translate("Transfers & Payment Orders")}</span>
                    </h1>
                    <p className="text-xs text-muted mt-0.5">
                        {translate("Interbank clearing via RSwitch (eCash) and CBS account-to-account book transfers.")}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    {institutions.length > 1 && (
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-ink-2">{translate("Institution:")}</span>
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
                                className="flex items-center gap-1.5 border border-rule-2 bg-paper-2 hover:bg-paper-3 shadow-xs text-xs font-semibold"
                            >
                                <span>{translate("Internal Transfer")}</span>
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
                                className="flex items-center gap-1.5 !bg-accent hover:!bg-accent-hover shadow-xs text-xs font-bold"
                            >
                                <span>+</span>
                                <span>{translate("New Transfer / Payment")}</span>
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
                    <MotionCard hoverLift className="p-4 bg-paper-2 border border-rule/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-muted ">{translate("Total Orders")}</span>
                        </div>
                        <div className="mt-2">
                            <p className="text-lg xl:text-xl font-bold tabular-nums break-words tracking-tight text-ink">{metrics.totalOrders}</p>
                            <p className="text-xs text-muted font-mono mt-0.5">
                                {translate("Vol:")}{' '}{formatBalance(metrics.totalVolume, "RWF")}
                            </p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-paper-2 border border-rule/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-muted ">{translate("Settled & Completed")}</span>
                        </div>
                        <div className="mt-2">
                            <p className="text-lg xl:text-xl font-bold tabular-nums break-words tracking-tight text-emerald-700">{metrics.completedCount}</p>
                            <p className="text-xs text-emerald-600 font-mono mt-0.5">
                                {formatBalance(metrics.completedVolume, "RWF")} {translate("Settled")}</p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-paper-2 border border-rule/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-muted ">{translate("Approval Queue")}</span>
                            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-sm">
                                ⏳
                            </span>
                        </div>
                        <div className="mt-2">
                            <p className="text-lg xl:text-xl font-bold tabular-nums break-words tracking-tight text-amber-700">{metrics.pendingCount}</p>
                            <p className="text-xs text-muted mt-0.5">{translate("Maker-checker approval pending")}</p>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard hoverLift className="p-4 bg-paper-2 border border-rule/90 shadow-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-muted ">{translate("Rejected / Failed")}</span>
                        </div>
                        <div className="mt-2">
                            <p className="text-lg xl:text-xl font-bold tabular-nums break-words tracking-tight text-rose-700">{metrics.failedCount}</p>
                            <p className="text-xs text-muted mt-0.5">{translate("Gateway or validation failures")}</p>
                        </div>
                    </MotionCard>
                </StaggerItem>
            </StaggerContainer>

            {/* Navigation Tabs */}
            <div className="flex gap-1 border-b border-rule overflow-x-auto text-sm">
                {[
                    { id: "orders", label: "Payment Orders Queue", icon: "", count: orders.length },
                    { id: "transfers", label: "Direct Book Transfers", icon: "", count: transfers.length },
                    { id: "standing-orders", label: "Standing Orders", icon: "", count: standingOrders.length },
                    { id: "channels", label: "Payment Channels (RSwitch eCash)", icon: "", count: channels.length },
                    { id: "providers", label: "Banks & Payment Switch", icon: "", count: providers.length },
                ].map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setActiveTab(t.id as ActiveTab)}
                        className={`relative px-4 py-3 font-medium transition flex items-center gap-2 whitespace-nowrap ${
                            activeTab === t.id
                                ? "text-accent font-semibold"
                                : "text-ink-2 hover:text-ink"
                        }`}
                    >
                        <span>{t.icon}</span>
                        <span>{t.label}</span>
                        {typeof t.count === "number" && t.count > 0 && (
                            <span
                                className={`px-1.5 py-0.2 rounded-full text-xs font-mono ${
                                    activeTab === t.id ? "bg-indigo-100 text-accent" : "bg-paper-3 text-ink-2"
                                }`}
                            >
                                {t.count}
                            </span>
                        )}
                        {activeTab === t.id && (
                            <motion.div
                                layoutId="activePaymentTab"
                                className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full"
                                transition={{ type: "spring", stiffness: 450, damping: 30 }}
                            />
                        )}
                    </button>
                ))}
            </div>

            {/* Tab 1: Payment Orders Queue */}
            {activeTab === "orders" && (
                <Card className="p-5 bg-paper-2 border border-rule/90 shadow-sm space-y-4">
                    {/* Filters & Search */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-ink-2">{translate("Status:")}</span>
                            {["ALL", "DRAFT", "SUBMITTED", "PROCESSING", "COMPLETED", "FAILED"].map((st) => (
                                <button
                                    key={st}
                                    type="button"
                                    onClick={() => setSelectedStatus(st)}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                                        selectedStatus === st
                                            ? "bg-accent text-white shadow-xs"
                                            : "bg-paper-3 text-ink-2 hover:bg-slate-200"
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>

                        <div className="w-full sm:w-72">
                            <Input
                                placeholder={translate("Search order #, beneficiary, bank...")}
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
                            title={translate("No payment orders found")}
                            description="Create a draft payment order for RTGS, SWIFT, Mobile Money, or interbank remittance."
                            action={
                                canCreateOrder ? (
                                    <Button
                                        variant="primary"
                                        onClick={() => setShowNewOrderModal(true)}
                                    >
                                        {"+ Create Payment Order"}</Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-rule text-left text-xs">
                                <thead className="bg-paper-3 text-ink-2  font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">{translate("Order Number")}</th>
                                        <th className="px-4 py-3">{translate("Beneficiary")}</th>
                                        <th className="px-4 py-3">{translate("Channel")}</th>
                                        <th className="px-4 py-3">{translate("Source Account")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Amount")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Fee")}</th>
                                        <th className="px-4 py-3 text-center">{translate("Status")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule font-normal text-ink-2">
                                    {filteredOrders.map((o) => {
                                        const ch = channels.find((c) => c.id === o.payment_channel_id);
                                        const acc = accounts.find((a) => a.id === o.account_id);
                                        return (
                                            <tr key={o.id} className="hover:bg-paper-3/80 transition group">
                                                <td className="px-4 py-3 font-mono font-bold text-accent">
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewOrderDetails(o)}
                                                        className="hover:underline font-bold"
                                                    >
                                                        {o.order_number}
                                                    </button>
                                                    <p className="text-[10px] text-muted font-normal">
                                                        {new Date(o.created_at).toLocaleString()}
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <p className="font-semibold text-ink">{o.beneficiary_name}</p>
                                                    <p className="text-[11px] text-muted font-mono">
                                                        {o.beneficiary_bank || "Bank N/A"} · {o.beneficiary_account || "—"}
                                                    </p>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-paper-3 text-ink-2 border border-rule">
                                                        <span>{ch?.name || "Standard Channel"}</span>
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 font-mono text-ink-2">
                                                    {acc?.account_number || "Account Linked"}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-bold text-ink">
                                                    {formatBalance(o.amount, o.currency_code)}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono text-muted">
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
                                                                {translate("Submit")}</Button>
                                                        )}

                                                        {(o.status_code === "SUBMITTED" || o.status_code === "PENDING_APPROVAL") && canApproveOrder && (
                                                            o.created_by === user?.id ? (
                                                                <span
                                                                    className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 cursor-help"
                                                                    title={translate("Dual-Control Enforced: You created this payment order. Another checker must review and approve it.")}
                                                                >{translate("Awaiting 2nd Supervisor")}</span>
                                                            ) : (
                                                                <>
                                                                    <Button
                                                                        size="sm"
                                                                        onClick={() => completeOrderMut.mutate({ orderId: o.id })}
                                                                        disabled={completeOrderMut.isPending}
                                                                        className="!bg-emerald-600 hover:!bg-emerald-700 text-white !py-0.5 !px-2 text-[11px]"
                                                                    >
                                                                         {translate("Settle")}</Button>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="danger"
                                                                        onClick={() => setFailOrderTarget(o)}
                                                                        className="!py-0.5 !px-2 text-[11px]"
                                                                    >
                                                                        {translate("Reject")}</Button>
                                                                </>
                                                            )
                                                        )}

                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => setViewOrderDetails(o)}
                                                            className="!py-0.5 !px-2 text-[11px]"
                                                        >
                                                            {translate("Details")}</Button>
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
                <Card className="p-5 bg-paper-2 border border-rule/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-ink">{translate("Direct Book Transfers")}</h2>
                            <p className="text-xs text-muted">{translate("Internal ledger-to-ledger account fund transfers")}</p>
                        </div>
                        {canCreateOrder && (
                            <Button size="sm" variant="primary" onClick={() => setShowDirectTransferModal(true)}>
                                {translate("+ New Transfer")}</Button>
                        )}
                    </div>

                    {loadingTransfers ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : transfers.length === 0 ? (
                        <Empty message="No transfer records found." />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-rule text-left text-xs">
                                <thead className="bg-paper-3 text-ink-2  font-semibold">
                                    <tr>
                                        <th className="px-4 py-3">{translate("Transfer ID")}</th>
                                        <th className="px-4 py-3">{translate("Type")}</th>
                                        <th className="px-4 py-3">{translate("Source Account")}</th>
                                        <th className="px-4 py-3">{translate("Destination Account")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Amount")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Transfer Fee")}</th>
                                        <th className="px-4 py-3 text-center">{translate("Status")}</th>
                                        <th className="px-4 py-3">{translate("Reference / Notes")}</th>
                                        <th className="px-4 py-3 text-right">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule font-normal text-ink-2">
                                    {transfers.map((t) => {
                                        const srcAcc = accounts.find((a) => a.id === t.from_account_id);
                                        const dstAcc = accounts.find((a) => a.id === t.to_account_id);
                                        return (
                                            <tr key={t.id} className="hover:bg-paper-3/80 transition">
                                                <td className="px-4 py-3 font-mono font-bold text-ink">
                                                    #{t.id.slice(0, 8)}...
                                                    <p className="text-[10px] text-muted font-normal">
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
                                                            <Link to={`/accounts/${srcAcc.id}`} className="text-accent hover:underline font-mono font-bold block">
                                                                {srcAcc.account_number}
                                                            </Link>
                                                            <span className="text-[10px] text-muted block">
                                                                {srcAcc.client_id ? clientMap.get(srcAcc.client_id) || "Client" : translate("Client")} • {srcAcc.account_type_code}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="font-mono text-muted">{t.from_account_id.slice(0, 8)}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3">
                                                    {dstAcc?.account_number ? (
                                                        <div>
                                                            <Link to={`/accounts/${dstAcc.id}`} className="text-accent hover:underline font-mono font-bold block">
                                                                {dstAcc.account_number}
                                                            </Link>
                                                            <span className="text-[10px] text-muted block">
                                                                {dstAcc.client_id ? clientMap.get(dstAcc.client_id) || "Client" : translate("Client")} • {dstAcc.account_type_code}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="font-mono text-muted">{t.to_account_id ? t.to_account_id.slice(0, 8) : translate("External")}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-bold text-ink">
                                                    {Number(t.amount).toLocaleString()} {t.currency_code}
                                                </td>
                                                <td className="px-4 py-3 text-right font-mono font-semibold text-amber-700">
                                                    {Number(t.fee_amount || 0) > 0 ? (
                                                        <span>{Number(t.fee_amount).toLocaleString()} {t.currency_code}</span>
                                                    ) : (
                                                        <span className="text-muted font-normal">0.00 {t.currency_code}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <Badge color={t.status_code === "COMPLETED" ? "green" : t.status_code === "FAILED" ? "red" : "yellow"}>
                                                        {t.status_code}
                                                    </Badge>
                                                </td>
                                                <td className="px-4 py-3 text-muted truncate max-w-xs">
                                                    {t.external_reference || "—"}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <div className="inline-flex items-center gap-1">
                                                        {t.status_code === "PENDING_APPROVAL" && canApproveOrder && (
                                                            t.created_by === user?.id ? (
                                                                <span className="text-[10px] text-amber-700">{translate("Awaiting another checker")}</span>
                                                            ) : (
                                                                <>
                                                                    <Button
                                                                        size="xs"
                                                                        onClick={() => approveTransferMut.mutate(t.id)}
                                                                        disabled={approveTransferMut.isPending}
                                                                        className="!bg-emerald-600 hover:!bg-emerald-700 text-white"
                                                                    >
                                                                        {translate("Approve")}
                                                                    </Button>
                                                                    <Button
                                                                        size="xs"
                                                                        variant="danger"
                                                                        onClick={() => {
                                                                            setTransferRejectTarget(t);
                                                                            setTransferRejectReason("");
                                                                        }}
                                                                    >
                                                                        {translate("Reject")}
                                                                    </Button>
                                                                </>
                                                            )
                                                        )}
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
                                                            className="font-semibold text-xs inline-flex items-center gap-1.5 text-accent bg-indigo-50 hover:bg-indigo-100 border border-indigo-200"
                                                        >
                                                            <span>{translate("Receipt")}</span>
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

            {activeTab === "standing-orders" && (
                <Card className="p-5 bg-paper-2 border border-rule/90 shadow-sm space-y-5">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <h2 className="text-sm font-bold text-ink">{translate("Standing Orders")}</h2>
                            <p className="text-xs text-muted">
                                {translate("Schedule recurring internal transfers. Each order requires supervisor approval before it becomes active.")}
                            </p>
                        </div>
                    </div>

                    {canCreateOrder && (
                        <form
                            onSubmit={(event) => {
                                event.preventDefault();
                                if (!standingOrderForm.from_account_id || !standingOrderForm.to_account_id ||
                                    standingOrderForm.from_account_id === standingOrderForm.to_account_id ||
                                    standingOrderForm.amount <= 0) return;
                                createStandingOrderMut.mutate({
                                    institution_id: institutionId,
                                    from_account_id: standingOrderForm.from_account_id,
                                    to_account_id: standingOrderForm.to_account_id,
                                    amount: Number(standingOrderForm.amount),
                                    currency_code: standingOrderForm.currency_code,
                                    frequency_code: standingOrderForm.frequency_code,
                                    schedule_day: Number(standingOrderForm.schedule_day),
                                    start_date: standingOrderForm.start_date,
                                    end_date: standingOrderForm.end_date || undefined,
                                    notes: standingOrderForm.notes || undefined,
                                });
                            }}
                            className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 p-4 bg-paper-3/70 border border-rule rounded-xl"
                        >
                            <Field label={translate("Source Account *")}>
                                <Select
                                    required
                                    value={standingOrderForm.from_account_id}
                                    onChange={(event) => {
                                        const account = accounts.find((item) => item.id === event.target.value);
                                        setStandingOrderForm((form) => ({
                                            ...form,
                                            from_account_id: event.target.value,
                                            currency_code: account?.currency_code || form.currency_code,
                                        }));
                                    }}
                                >
                                    <option value="">{translate("Select source account")}</option>
                                    {accounts.map((account) => (
                                        <option key={account.id} value={account.id}>
                                            {account.account_number} · {account.account_type_code}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label={translate("Destination Account *")}>
                                <Select
                                    required
                                    value={standingOrderForm.to_account_id}
                                    onChange={(event) => setStandingOrderForm((form) => ({ ...form, to_account_id: event.target.value }))}
                                >
                                    <option value="">{translate("Select destination account")}</option>
                                    {accounts.filter((account) => account.id !== standingOrderForm.from_account_id).map((account) => (
                                        <option key={account.id} value={account.id}>
                                            {account.account_number} · {account.account_type_code}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                            <Field label={translate("Amount *")}>
                                <Input
                                    required
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={standingOrderForm.amount || ""}
                                    onChange={(event) => setStandingOrderForm((form) => ({ ...form, amount: Number(event.target.value) }))}
                                />
                            </Field>
                            <Field label={translate("Frequency *")}>
                                <Select
                                    value={standingOrderForm.frequency_code}
                                    onChange={(event) => {
                                        const frequency = event.target.value as "WEEKLY" | "MONTHLY";
                                        setStandingOrderForm((form) => ({
                                            ...form,
                                            frequency_code: frequency,
                                            schedule_day: frequency === "WEEKLY" ? 0 : 1,
                                        }));
                                    }}
                                >
                                    <option value="WEEKLY">{translate("Weekly")}</option>
                                    <option value="MONTHLY">{translate("Monthly")}</option>
                                </Select>
                            </Field>
                            <Field label={standingOrderForm.frequency_code === "WEEKLY" ? translate("Day of week *") : translate("Day of month *")}>
                                {standingOrderForm.frequency_code === "WEEKLY" ? (
                                    <Select
                                        value={standingOrderForm.schedule_day}
                                        onChange={(event) => setStandingOrderForm((form) => ({ ...form, schedule_day: Number(event.target.value) }))}
                                    >
                                        {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day, index) => (
                                            <option key={day} value={index}>{translate(day)}</option>
                                        ))}
                                    </Select>
                                ) : (
                                    <Input
                                        required
                                        type="number"
                                        min="1"
                                        max="31"
                                        value={standingOrderForm.schedule_day}
                                        onChange={(event) => setStandingOrderForm((form) => ({ ...form, schedule_day: Number(event.target.value) }))}
                                    />
                                )}
                            </Field>
                            <Field label={translate("Start Date *")}>
                                <Input
                                    required
                                    type="date"
                                    value={standingOrderForm.start_date}
                                    onChange={(event) => setStandingOrderForm((form) => ({ ...form, start_date: event.target.value }))}
                                />
                            </Field>
                            <Field label={translate("End Date (optional)")}>
                                <Input
                                    type="date"
                                    min={standingOrderForm.start_date}
                                    value={standingOrderForm.end_date}
                                    onChange={(event) => setStandingOrderForm((form) => ({ ...form, end_date: event.target.value }))}
                                />
                            </Field>
                            <div className="md:col-span-2 xl:col-span-3">
                                <Field label={translate("Narrative / Reference")}>
                                    <Input
                                        value={standingOrderForm.notes}
                                        onChange={(event) => setStandingOrderForm((form) => ({ ...form, notes: event.target.value }))}
                                        placeholder={translate("Optional transfer description")}
                                    />
                                </Field>
                            </div>
                            <div className="flex items-end">
                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={createStandingOrderMut.isPending || !standingOrderForm.from_account_id ||
                                        !standingOrderForm.to_account_id || standingOrderForm.amount <= 0 ||
                                        standingOrderForm.from_account_id === standingOrderForm.to_account_id}
                                    className="w-full"
                                >
                                    {createStandingOrderMut.isPending ? translate("Submitting...") : translate("Submit for Approval")}
                                </Button>
                            </div>
                        </form>
                    )}

                    {loadingStandingOrders ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : standingOrders.length === 0 ? (
                        <Empty message={translate("No standing orders found.")} />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-rule text-left text-xs">
                                <thead className="bg-paper-3 text-ink-2 font-semibold">
                                    <tr>
                                        <th className="px-3 py-3">{translate("Accounts")}</th>
                                        <th className="px-3 py-3 text-right">{translate("Amount")}</th>
                                        <th className="px-3 py-3">{translate("Schedule")}</th>
                                        <th className="px-3 py-3">{translate("Next Run")}</th>
                                        <th className="px-3 py-3 text-center">{translate("Status")}</th>
                                        <th className="px-3 py-3 text-center">{translate("Runs")}</th>
                                        <th className="px-3 py-3 text-right">{translate("Actions")}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-rule">
                                    {standingOrders.map((order) => {
                                        const source = accounts.find((account) => account.id === order.from_account_id);
                                        const destination = accounts.find((account) => account.id === order.to_account_id);
                                        return (
                                            <tr key={order.id} className="align-top hover:bg-paper-3/70">
                                                <td className="px-3 py-3">
                                                    <div className="font-mono font-semibold text-ink">{source?.account_number || order.from_account_id.slice(0, 8)}</div>
                                                    <div className="text-muted">→ {destination?.account_number || order.to_account_id.slice(0, 8)}</div>
                                                </td>
                                                <td className="px-3 py-3 text-right font-mono font-semibold">
                                                    {formatBalance(order.amount, order.currency_code)}
                                                </td>
                                                <td className="px-3 py-3">
                                                    {order.frequency_code === "WEEKLY"
                                                        ? `${translate("Weekly")} · ${translate(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][order.schedule_day] || "Monday")}`
                                                        : `${translate("Monthly")} · ${order.schedule_day}`}
                                                    <div className="text-[10px] text-muted">{order.start_date}{order.end_date ? ` — ${order.end_date}` : ""}</div>
                                                </td>
                                                <td className="px-3 py-3 font-mono">{order.next_execution_date}</td>
                                                <td className="px-3 py-3 text-center">
                                                    <Badge color={order.status_code === "ACTIVE" ? "green" : order.status_code === "PENDING_APPROVAL" ? "yellow" : order.status_code === "PAUSED" ? "yellow" : "gray"}>
                                                        {order.status_code}
                                                    </Badge>
                                                    {order.failure_reason && <p className="mt-1 max-w-48 text-[10px] text-rose-700">{order.failure_reason}</p>}
                                                </td>
                                                <td className="px-3 py-3 text-center">{order.execution_count}</td>
                                                <td className="px-3 py-3 text-right">
                                                    <div className="inline-flex flex-wrap justify-end gap-1">
                                                        {order.status_code === "PENDING_APPROVAL" && canApproveOrder && (
                                                            order.created_by === user?.id ? (
                                                                <span className="text-[10px] text-amber-700">{translate("Awaiting another checker")}</span>
                                                            ) : (
                                                                <>
                                                                    <Button size="xs" onClick={() => approveStandingOrderMut.mutate(order.id)} disabled={approveStandingOrderMut.isPending}>
                                                                        {translate("Approve")}
                                                                    </Button>
                                                                    <Button size="xs" variant="danger" onClick={() => {
                                                                        setStandingOrderRejectTarget(order);
                                                                        setStandingOrderRejectReason("");
                                                                    }}>
                                                                        {translate("Reject")}
                                                                    </Button>
                                                                </>
                                                            )
                                                        )}
                                                        {order.status_code === "ACTIVE" && canApproveOrder && (
                                                            <>
                                                                <Button size="xs" variant="secondary" onClick={() => standingOrderStatusMut.mutate({ orderId: order.id, action: "pause" })}>
                                                                    {translate("Pause")}
                                                                </Button>
                                                                <Button size="xs" variant="danger" onClick={() => standingOrderStatusMut.mutate({ orderId: order.id, action: "cancel" })}>
                                                                    {translate("Cancel")}
                                                                </Button>
                                                            </>
                                                        )}
                                                        {order.status_code === "PAUSED" && canApproveOrder && (
                                                            <>
                                                                <Button size="xs" variant="secondary" onClick={() => standingOrderStatusMut.mutate({ orderId: order.id, action: "resume" })}>
                                                                    {translate("Resume")}
                                                                </Button>
                                                                <Button size="xs" variant="danger" onClick={() => standingOrderStatusMut.mutate({ orderId: order.id, action: "cancel" })}>
                                                                    {translate("Cancel")}
                                                                </Button>
                                                            </>
                                                        )}
                                                        <Button size="xs" variant="ghost" onClick={() => setStandingOrderHistoryId(
                                                            standingOrderHistoryId === order.id ? null : order.id
                                                        )}>
                                                            {standingOrderHistoryId === order.id ? translate("Hide History") : translate("History")}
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
                    {standingOrderHistoryId && (
                        <div className="border border-rule rounded-xl overflow-hidden">
                            <h3 className="px-4 py-3 bg-paper-3 text-xs font-bold">{translate("Execution History")}</h3>
                            {loadingStandingOrderExecutions ? (
                                <div className="p-6 flex justify-center"><Spinner /></div>
                            ) : standingOrderExecutions.length === 0 ? (
                                <p className="p-4 text-xs text-muted">{translate("No executions recorded yet.")}</p>
                            ) : (
                                <div className="divide-y divide-rule">
                                    {standingOrderExecutions.map((execution) => (
                                        <div key={execution.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                                            <span className="font-mono">{execution.scheduled_date}</span>
                                            <Badge color={execution.status_code === "COMPLETED" ? "green" : execution.status_code === "FAILED" ? "red" : "yellow"}>
                                                {execution.status_code}
                                            </Badge>
                                            <span>{translate("Fee:")} {formatBalance(execution.fee_amount, standingOrders.find((order) => order.id === standingOrderHistoryId)?.currency_code || "RWF")}</span>
                                            {execution.failure_reason && <span className="text-rose-700">{execution.failure_reason}</span>}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </Card>
            )}

            {/* Tab 3: Payment Channels */}
            {activeTab === "channels" && (
                <Card className="p-5 bg-paper-2 border border-rule/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-ink">{translate("Configured Payment Channels")}</h2>
                            <p className="text-xs text-muted">{translate("National Switch & Interbank Gateway: RSwitch eCash and Internal Book Transfers")}</p>
                        </div>
                        {canManageChannels && (
                            <Button size="sm" variant="primary" onClick={() => setShowNewChannelModal(true)}>
                                {translate("+ Add Payment Channel")}</Button>
                        )}
                    </div>

                    {loadingChannels ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : channels.length === 0 ? (
                        <Empty message="No payment channels registered." />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {channels.map((ch) => (
                                <Card key={ch.id} className="p-4 bg-paper-3 border border-rule/90 hover:border-indigo-300 transition space-y-3">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <h3 className="font-bold text-ink text-sm">{ch.name}</h3>
                                            <span className="text-[11px] font-mono font-bold text-accent bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                                                {ch.code}
                                            </span>
                                        </div>
                                        <Badge color={ch.is_active ? "green" : "gray"}>
                                            {ch.is_active ? translate("ACTIVE") : translate("INACTIVE")}
                                        </Badge>
                                    </div>

                                    <p className="text-xs text-muted min-h-[32px]">
                                        {ch.description || "Core banking payment gateway channel"}
                                    </p>

                                    <div className="pt-2 border-t border-rule/80 grid grid-cols-2 gap-2 text-[11px] text-ink-2">
                                        <div>
                                            <span className="text-muted block text-[10px] ">{translate("Settlement:")}</span>
                                            <span className="font-semibold">{ch.is_instant ? translate("Instant") : `T+${ch.settlement_days} Days`}</span>
                                        </div>
                                        <div>
                                            <span className="text-muted block text-[10px] ">{translate("Scope:")}</span>
                                            <span className="font-semibold">{ch.is_cross_border ? translate(" Cross-Border") : translate("Domestic")}</span>
                                        </div>
                                        <div>
                                            <span className="text-muted block text-[10px] ">{translate("Approval:")}</span>
                                            <span className="font-semibold">{ch.requires_approval ? translate("Required (Checker)") : translate("Automatic")}</span>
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
                <Card className="p-5 bg-paper-2 border border-rule/90 shadow-sm space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-sm font-bold text-ink">{translate("Payment Providers & Clearing Houses")}</h2>
                            <p className="text-xs text-muted">{translate("Commercial banks, Central Bank of Rwanda, MNOs and Aggregators")}</p>
                        </div>
                        {canManageChannels && (
                            <Button size="sm" variant="primary" onClick={() => setShowNewProviderModal(true)}>
                                {translate("+ Add Provider")}</Button>
                        )}
                    </div>

                    {loadingProviders ? (
                        <div className="p-12 flex justify-center"><Spinner /></div>
                    ) : providers.length === 0 ? (
                        <Empty message="No payment providers configured." />
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {providers.map((p) => (
                                <Card key={p.id} className="p-4 bg-paper-3 border border-rule/90 hover:border-indigo-300 transition space-y-3">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <h3 className="font-bold text-ink text-sm">{p.name}</h3>
                                            <span className="text-[11px] font-mono text-ink-2 bg-paper-2 px-1.5 py-0.5 rounded border border-rule">
                                                {translate("Code:")}{' '}{p.code}
                                            </span>
                                        </div>
                                        <Badge color={p.is_active ? "green" : "gray"}>
                                            {p.is_active ? translate("ACTIVE") : translate("INACTIVE")}
                                        </Badge>
                                    </div>

                                    <div className="space-y-1 text-xs text-ink-2">
                                        <p>{translate("Type:")}{' '}<strong className="text-ink">{p.provider_type_code}</strong></p>
                                        {p.swift_bic && <p>{translate("SWIFT/BIC:")}{' '}<strong className="font-mono text-accent">{p.swift_bic}</strong></p>}
                                        {p.routing_number && <p>{translate("Routing #:")}{' '}<strong className="font-mono">{p.routing_number}</strong></p>}
                                        {p.country_code && <p>{translate("Country:")}{' '}<strong className="font-mono">{p.country_code}</strong></p>}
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
                title={translate("Initiate Fund Transfer / Payment Order")}
                onClose={() => setShowNewOrderModal(false)}
            >
                <div className="space-y-4">
                    {/* Transfer Mode Selector (Internal vs External) */}
                    <div className="p-1 bg-paper-3 rounded-xl grid grid-cols-2 gap-1 border border-rule">
                        <button
                            type="button"
                            onClick={() => setTransferType("INTERNAL")}
                            className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                                transferType === "INTERNAL"
                                    ? "bg-paper-2 text-accent shadow-sm border border-rule/80"
                                    : "text-ink-2 hover:text-ink"
                            }`}
                        >
                            <span>{translate("Internal Transfer (Within Bank)")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setTransferType("EXTERNAL")}
                            className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                                transferType === "EXTERNAL"
                                    ? "bg-emerald-600 text-white shadow-sm"
                                    : "text-ink-2 hover:text-ink"
                            }`}
                        >
                            <span>{translate("External Transfer (RSwitch eCash)")}</span>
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
                                <Field label={translate("Debit (Source) Account, Search by Account #, Name, ID, or Client # *")}>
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
                                        placeholder={translate("Type account digits, client name, national ID, or client ID...")}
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
                                                <p className="text-ink-2">
                                                    {translate("Holder:")}{' '}<strong className="text-ink">{resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px] text-muted  block">{translate("Available Balance")}</span>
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
                                            <span>{translate("Account number")}{' '}<strong>"{directFromAccountInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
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
                                                    <span className="text-[11px] font-bold text-indigo-900  tracking-wide flex items-center gap-1.5">
                                                        <span> {translate("Client's Other Accounts (1-Click Fill)")}</span>
                                                        <span className="font-normal text-accent font-sans text-xs">
                                                            ({resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) : translate("")})
                                                        </span>
                                                    </span>
                                                    <span className="text-[10px] text-accent font-medium">{translate("Click to fill destination")}</span>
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
                                                                        ? "bg-accent text-white border-accent shadow-xs"
                                                                        : "bg-paper-2 text-indigo-900 border-indigo-200 hover:bg-indigo-100/60"
                                                                }`}
                                                            >
                                                                <span>{sib.account_type_code}</span>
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
                                <Field label={translate("Credit (Destination) Account, Search by Account #, Name, ID, or Client # *")}>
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
                                        placeholder={translate("Type destination account digits, client name, national ID...")}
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
                                                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-accent text-[10px] font-bold">
                                                             {translate("Same Client")}</span>
                                                    )}
                                                </div>
                                                <p className="text-ink-2">
                                                    {translate("Beneficiary:")}{' '}<strong className="text-ink">{resolvedDirectToAcc.client_id ? clientMap.get(resolvedDirectToAcc.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                                </p>
                                                {resolvedDirectFromAcc?.id === resolvedDirectToAcc.id && (
                                                    <p className="text-rose-600 font-semibold text-[11px] pt-1">{translate("Source and Destination accounts cannot be the same.")}</p>
                                                )}
                                            </div>
                                            <div className="text-right">
                                                <span className="text-[10px] text-muted  block">{translate("Current Balance")}</span>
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
                                            <span>{translate("Account number")}{' '}<strong>"{directToAccountInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
                                        </motion.div>
                                    ) : null}
                                </AnimatePresence>
                            </div>

                            <Field label={translate("Transfer Amount (RWF) *")}>
                                <Input
                                    type="number"
                                    required
                                    min="1"
                                    step="any"
                                    value={directTransferForm.amount || ""}
                                    onChange={(e) => setDirectTransferForm({ ...directTransferForm, amount: Number(e.target.value) })}
                                    placeholder={translate("e.g. 250000")}
                                    className="font-mono text-base font-bold text-ink"
                                />
                            </Field>

                            <Field label={translate("Transfer Purpose / Narration")}>
                                <Input
                                    value={directTransferForm.notes}
                                    onChange={(e) => setDirectTransferForm({ ...directTransferForm, notes: e.target.value })}
                                    placeholder={translate("e.g. Internal settlement / Customer book transfer")}
                                />
                            </Field>

                            {/* Tariff Calculation Breakdown */}
                            {directTransferForm.amount > 0 && (
                                <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-indigo-950 flex items-center gap-1.5">
 {translate("Standard Tariff Fee Applied:")}</span>
                                        <span className="font-mono font-bold text-accent bg-paper-2 px-2 py-0.5 rounded border border-indigo-200">
                                            {calculatedInternalFee?.fee_definition_code || "INTERNAL_TRANSFER_FEE"}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-indigo-100 text-[11px]">
                                        <div>
                                            <span className="text-muted block">{translate("Transfer Principal:")}</span>
                                            <span className="font-bold text-ink">{Number(directTransferForm.amount).toLocaleString()} {directTransferForm.currency_code}</span>
                                        </div>
                                        <div>
                                            <span className="text-muted block">{translate("Tariff + Tax Fee:")}</span>
                                            <span className="font-bold text-accent font-mono">
                                                {isCalculatingInternalFee ? translate("Calculating...") : `${Number(calculatedInternalFee?.total_fee || 0).toLocaleString()} ${directTransferForm.currency_code}`}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-muted block">{translate("Total Source Debit:")}</span>
                                            <span className="font-black text-ink font-mono">
                                                {(Number(directTransferForm.amount) + Number(calculatedInternalFee?.total_fee || 0)).toLocaleString()} {directTransferForm.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                    {calculatedInternalFee?.calculation_breakdown && (
                                        <p className="text-[10px] text-accent/90 font-mono">
                                            {translate("Rule:")}{' '}{calculatedInternalFee.calculation_breakdown}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                                <Button variant="ghost" onClick={() => setShowNewOrderModal(false)}>
                                    {translate("Cancel")}</Button>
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
                                    {directTransferMut.isPending ? translate("Executing Transfer...") : translate("Execute Internal Transfer")}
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
                            <Field label={translate("Source Debit Account *")}>
                                <Select
                                    required
                                    value={orderForm.account_id}
                                    onChange={(e) => setOrderForm({ ...orderForm, account_id: e.target.value })}
                                >
                                    <option value="">{translate("-- Select Source Account * --")}</option>
                                    {accounts.map((a) => (
                                        <option key={a.id} value={a.id}>
                                            {a.account_number} ({a.account_type_code}{translate(") · Avail:")}{' '}{Number(a.available_balance || 0).toLocaleString()} {a.currency_code}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <Field label={translate("Interbank Payment Rail *")}>
                                    <div className="p-2.5 bg-emerald-50/80 border border-emerald-300 rounded-lg flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <div>
                                                <p className="text-xs font-bold text-ink leading-tight">{translate("RSwitch eCash")}</p>
                                                <p className="text-[10px] text-emerald-700 font-semibold font-mono">{translate("National Interbank Switch · T+0")}</p>
                                            </div>
                                        </div>
                                        <span className="text-[10px]  font-bold px-2 py-0.5 rounded bg-emerald-600 text-white shadow-xs">
                                            {translate("National Rail")}</span>
                                    </div>
                                </Field>

                                <Field label={translate("Remittance Amount (RWF) *")}>
                                    <Input
                                        type="number"
                                        required
                                        min="1"
                                        step="any"
                                        value={orderForm.amount || ""}
                                        onChange={(e) => setOrderForm({ ...orderForm, amount: Number(e.target.value) })}
                                        placeholder={translate("e.g. 500000")}
                                        className="font-mono text-base font-bold text-ink"
                                    />
                                </Field>
                            </div>

                            <div className="p-3.5 bg-paper-3 rounded-xl border border-rule space-y-3">
                                <div className="flex items-center justify-between">
                                    <p className="text-xs font-bold text-ink  flex items-center gap-1.5">
 {translate("Beneficiary Destination Details (RSwitch eCash)")}</p>
                                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">{translate("RSwitch Interbank")}</span>
                                </div>

                                <Field label={translate("Beneficiary Legal Name / Company *")}>
                                    <Input
                                        required
                                        value={orderForm.beneficiary_name}
                                        onChange={(e) => setOrderForm({ ...orderForm, beneficiary_name: e.target.value })}
                                        placeholder={translate("e.g. Rwanda Energy Group (REG) / John Doe")}
                                    />
                                </Field>

                                <div className="space-y-2">
                                    <Field label={translate("Destination Bank / Institution (RSwitch Network) *")}>
                                        <Input
                                            required
                                            list="rwanda-banks-datalist"
                                            value={orderForm.beneficiary_bank || ""}
                                            onChange={(e) => setOrderForm({ ...orderForm, beneficiary_bank: e.target.value })}
                                            placeholder={translate("Select or type bank name (e.g. Bank of Kigali, Equity, BPR...)")}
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
                                        <span className="text-[10px] text-muted font-semibold  mr-0.5">{translate("Quick Pick:")}</span>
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
                                                        ? "bg-indigo-50 text-accent border-indigo-300 font-semibold"
                                                        : "bg-paper-2 hover:bg-paper-3 text-ink-2 border-rule"
                                                }`}
                                            >
                                                {b.replace(" Plc", "").replace(" Rwanda", "")}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <Field label={translate("Beneficiary Account Number / Phone / IBAN *")}>
                                    <Input
                                        required
                                        value={orderForm.beneficiary_account || ""}
                                        onChange={(e) => setOrderForm({ ...orderForm, beneficiary_account: e.target.value })}
                                        placeholder={translate("e.g. 00040-0694827-21 or 0788123456")}
                                        className="font-mono"
                                    />
                                </Field>
                            </div>

                            <Field label={translate("Payment Reference / Narration")}>
                                <Input
                                    value={orderForm.external_reference || ""}
                                    onChange={(e) => setOrderForm({ ...orderForm, external_reference: e.target.value })}
                                    placeholder={translate("e.g. Supplier Invoice #9842 / School Fees")}
                                />
                            </Field>

                            {/* Tariff Calculation Breakdown */}
                            {orderForm.amount > 0 && (
                                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold text-emerald-950 flex items-center gap-1.5">
 {translate("Interbank Clearing Tariff Applied:")}</span>
                                        <span className="font-mono font-bold text-emerald-800 bg-paper-2 px-2 py-0.5 rounded border border-emerald-200">
                                            {calculatedExternalFee?.fee_definition_code || "INTERBANK_RSWITCH_TRANSFER"}
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-emerald-100 text-[11px]">
                                        <div>
                                            <span className="text-muted block">{translate("Transfer Principal:")}</span>
                                            <span className="font-bold text-ink">{Number(orderForm.amount).toLocaleString()} {orderForm.currency_code}</span>
                                        </div>
                                        <div>
                                            <span className="text-muted block">{translate("Tariff + Tax Fee:")}</span>
                                            <span className="font-bold text-emerald-800 font-mono">
                                                {isCalculatingExternalFee ? translate("Calculating...") : `${Number(calculatedExternalFee?.total_fee || 0).toLocaleString()} ${orderForm.currency_code}`}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-muted block">{translate("Total Customer Debit:")}</span>
                                            <span className="font-black text-ink font-mono">
                                                {(Number(orderForm.amount) + Number(calculatedExternalFee?.total_fee || 0)).toLocaleString()} {orderForm.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                    {calculatedExternalFee?.calculation_breakdown && (
                                        <p className="text-[10px] text-emerald-700/90 font-mono">
                                            {translate("Rule:")}{' '}{calculatedExternalFee.calculation_breakdown}
                                        </p>
                                    )}
                                </div>
                            )}

                            <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                                <Button variant="ghost" onClick={() => setShowNewOrderModal(false)}>
                                    {translate("Cancel")}</Button>
                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={createOrderMut.isPending || !orderForm.account_id || !orderForm.beneficiary_name || orderForm.amount <= 0}
                                >
                                    {createOrderMut.isPending ? translate("Creating Order...") : translate("Create Draft Order")}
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
                        <div className="flex justify-between items-center p-3 bg-paper-3 rounded-xl border border-rule">
                            <div>
                                <p className="text-[10px]  font-bold text-muted">{translate("Order Status")}</p>
                                <div className="mt-1">{renderStatusBadge(viewOrderDetails.status_code)}</div>
                            </div>
                            <div className="text-right">
                                <p className="text-[10px]  font-bold text-muted">{translate("Remittance Amount")}</p>
                                <p className="text-base font-black font-mono text-ink">
                                    {Number(viewOrderDetails.amount).toLocaleString()} {viewOrderDetails.currency_code}
                                </p>
                            </div>
                        </div>

                        <div className="p-3 bg-indigo-50/60 rounded-xl border border-indigo-200 grid grid-cols-3 gap-2 text-xs">
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Remittance Principal:")}</span>
                                <span className="font-bold text-ink">{Number(viewOrderDetails.amount).toLocaleString()} {viewOrderDetails.currency_code}</span>
                            </div>
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Applied Tariff Fee:")}</span>
                                <span className="font-bold text-accent font-mono">
                                    {Number(viewOrderDetails.fee_amount || 0).toLocaleString()} {viewOrderDetails.currency_code}
                                </span>
                            </div>
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Total Account Debit:")}</span>
                                <span className="font-black text-ink font-mono">
                                    {(Number(viewOrderDetails.amount) + Number(viewOrderDetails.fee_amount || 0)).toLocaleString()} {viewOrderDetails.currency_code}
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 p-3 bg-paper-2 rounded-xl border border-rule">
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Beneficiary Name")}</span>
                                <span className="font-bold text-ink">{viewOrderDetails.beneficiary_name}</span>
                            </div>
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Destination Bank")}</span>
                                <span className="font-bold text-ink">{viewOrderDetails.beneficiary_bank || "—"}</span>
                            </div>
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Account / Phone")}</span>
                                <span className="font-mono font-semibold">{viewOrderDetails.beneficiary_account || "—"}</span>
                            </div>
                            <div>
                                <span className="text-muted block text-[10px] ">{translate("Reference")}</span>
                                <span className="font-mono">{viewOrderDetails.external_reference || "—"}</span>
                            </div>
                        </div>

                        {viewOrderDetails.failure_reason && (
                            <div className="p-3 bg-red-50 text-red-700 rounded-xl border border-red-200 text-xs">
                                <span className="font-bold block">{translate("Failure Reason:")}</span>
                                <span>{viewOrderDetails.failure_reason}</span>
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                            {viewOrderDetails.status_code === "DRAFT" && canCreateOrder && (
                                <Button
                                    variant="primary"
                                    onClick={() => submitOrderMut.mutate(viewOrderDetails.id)}
                                    disabled={submitOrderMut.isPending}
                                >
                                    {translate("Submit for Checker Approval")}</Button>
                            )}
                            {(viewOrderDetails.status_code === "SUBMITTED" || viewOrderDetails.status_code === "PENDING_APPROVAL") && canApproveOrder && (
                                viewOrderDetails.created_by === user?.id ? (
                                    <div className="flex items-center gap-2 bg-amber-50 text-amber-900 border border-amber-200 px-3 py-1.5 rounded-lg text-xs font-semibold">
                                        <span>{translate("Dual-Control Enforced: You created this order. Another authorized supervisor must verify and settle it.")}</span>
                                    </div>
                                ) : (
                                    <>
                                        <Button
                                            variant="danger"
                                            onClick={() => setFailOrderTarget(viewOrderDetails)}
                                        >
                                            {translate("Reject Order")}</Button>
                                        <Button
                                            className="!bg-emerald-600 hover:!bg-emerald-700 text-white"
                                            onClick={() => completeOrderMut.mutate({ orderId: viewOrderDetails.id })}
                                            disabled={completeOrderMut.isPending}
                                        >
                                            {translate("Approve & Settle Now")}</Button>
                                    </>
                                )
                            )}
                            <Button variant="ghost" onClick={() => setViewOrderDetails(null)}>
                                {translate("Close")}</Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal 4: Reject / Fail Order Reason */}
            {failOrderTarget && (
                <Modal open={!!failOrderTarget} title={translate("Reject Payment Order")} onClose={() => setFailOrderTarget(null)}>
                    <div className="space-y-4">
                        <p className="text-xs text-ink-2">
                            {translate("Please provide a mandatory audit justification for rejecting payment order #")}{failOrderTarget.order_number}:
                        </p>
                        <Field label={translate("Rejection Reason *")}>
                            <Input
                                required
                                value={failReason}
                                onChange={(e) => setFailReason(e.target.value)}
                                placeholder={translate("e.g. Beneficiary account mismatch / Insufficient KYC documentation")}
                            />
                        </Field>
                        <div className="flex justify-end gap-2 pt-2">
                            <Button variant="ghost" onClick={() => setFailOrderTarget(null)}>
                                {translate("Cancel")}</Button>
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
                                {translate("Confirm Rejection")}</Button>
                        </div>
                    </div>
                </Modal>
            )}

            {transferRejectTarget && (
                <Modal
                    open={!!transferRejectTarget}
                    title={translate("Reject Transfer")}
                    onClose={() => setTransferRejectTarget(null)}
                >
                    <div className="space-y-4">
                        <p className="text-xs text-ink-2">{translate("Enter a reason for rejecting this transfer.")}</p>
                        <Field label={translate("Rejection Reason *")}>
                            <Input value={transferRejectReason} onChange={(event) => setTransferRejectReason(event.target.value)} required />
                        </Field>
                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => setTransferRejectTarget(null)}>{translate("Cancel")}</Button>
                            <Button
                                variant="danger"
                                disabled={!transferRejectReason.trim() || rejectTransferMut.isPending}
                                onClick={() => rejectTransferMut.mutate({
                                    transferId: transferRejectTarget.id,
                                    reason: transferRejectReason,
                                })}
                            >
                                {translate("Confirm Rejection")}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {standingOrderRejectTarget && (
                <Modal
                    open={!!standingOrderRejectTarget}
                    title={translate("Reject Standing Order")}
                    onClose={() => setStandingOrderRejectTarget(null)}
                >
                    <div className="space-y-4">
                        <p className="text-xs text-ink-2">{translate("Enter a reason for rejecting this standing order.")}</p>
                        <Field label={translate("Rejection Reason *")}>
                            <Input value={standingOrderRejectReason} onChange={(event) => setStandingOrderRejectReason(event.target.value)} required />
                        </Field>
                        <div className="flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => setStandingOrderRejectTarget(null)}>{translate("Cancel")}</Button>
                            <Button
                                variant="danger"
                                disabled={!standingOrderRejectReason.trim() || rejectStandingOrderMut.isPending}
                                onClick={() => rejectStandingOrderMut.mutate({
                                    orderId: standingOrderRejectTarget.id,
                                    reason: standingOrderRejectReason,
                                })}
                            >
                                {translate("Confirm Rejection")}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal 5: Add Payment Channel */}
            <Modal open={showNewChannelModal} title={translate("Configure New Payment Channel")} onClose={() => setShowNewChannelModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createChannelMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Channel Code *")}>
                            <Input
                                required
                                value={channelForm.code || ""}
                                onChange={(e) => setChannelForm({ ...channelForm, code: e.target.value.toUpperCase() })}
                                placeholder={translate("e.g. RTGS_RWA")}
                            />
                        </Field>
                        <Field label={translate("Channel Standard *")}>
                            <Select
                                required
                                value={channelForm.channel_code}
                                onChange={(e) => setChannelForm({ ...channelForm, channel_code: e.target.value })}
                            >
                                <option value="RTGS">{translate("RTGS (High-Value Real-Time)")}</option>
                                <option value="SWIFT">{translate("SWIFT (Cross-Border Remittance)")}</option>
                                <option value="ACH">{translate("ACH (Automated Clearing House)")}</option>
                                <option value="MOBILE_MONEY">{translate("Mobile Money (MNO API)")}</option>
                                <option value="CARD">{translate("Card Network (Visa / Mastercard)")}</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Channel Display Name *")}>
                        <Input
                            required
                            value={channelForm.name || ""}
                            onChange={(e) => setChannelForm({ ...channelForm, name: e.target.value })}
                            placeholder={translate("e.g. BNR Real Time Gross Settlement")}
                        />
                    </Field>

                    <Field label={translate("Description")}>
                        <Input
                            value={channelForm.description || ""}
                            onChange={(e) => setChannelForm({ ...channelForm, description: e.target.value })}
                            placeholder={translate("e.g. National interbank real-time gross settlement")}
                        />
                    </Field>

                    <div className="grid grid-cols-3 gap-3 p-3 bg-paper-3 rounded-xl border border-rule text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.is_instant}
                                onChange={(e) => setChannelForm({ ...channelForm, is_instant: e.target.checked })}
                                className="rounded text-accent"
                            />
                            <span>{translate("Instant Settlement")}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.is_cross_border}
                                onChange={(e) => setChannelForm({ ...channelForm, is_cross_border: e.target.checked })}
                                className="rounded text-accent"
                            />
                            <span>{translate("Cross-Border")}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={channelForm.requires_approval}
                                onChange={(e) => setChannelForm({ ...channelForm, requires_approval: e.target.checked })}
                                className="rounded text-accent"
                            />
                            <span>{translate("Require Checker")}</span>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                        <Button variant="ghost" onClick={() => setShowNewChannelModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={createChannelMut.isPending || !channelForm.code || !channelForm.name}>
                            {translate("Save Payment Channel")}</Button>
                    </div>
                </form>
            </Modal>

            {/* Modal 6: Add Provider */}
            <Modal open={showNewProviderModal} title={translate("Register Payment Provider")} onClose={() => setShowNewProviderModal(false)}>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createProviderMut.mutate();
                    }}
                    className="space-y-4"
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Provider Code *")}>
                            <Input
                                required
                                value={providerForm.code || ""}
                                onChange={(e) => setProviderForm({ ...providerForm, code: e.target.value.toUpperCase() })}
                                placeholder={translate("e.g. BK_RWA")}
                            />
                        </Field>
                        <Field label={translate("Provider Category *")}>
                            <Select
                                required
                                value={providerForm.provider_type_code}
                                onChange={(e) => setProviderForm({ ...providerForm, provider_type_code: e.target.value })}
                            >
                                <option value="COMMERCIAL_BANK">{translate("Commercial Bank")}</option>
                                <option value="CENTRAL_BANK">{translate("Central Bank")}</option>
                                <option value="MNO">{translate("Mobile Network Operator (MNO)")}</option>
                                <option value="PSP">{translate("Payment Service Provider (PSP)")}</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label={translate("Provider Official Name *")}>
                        <Input
                            required
                            value={providerForm.name || ""}
                            onChange={(e) => setProviderForm({ ...providerForm, name: e.target.value })}
                            placeholder={translate("e.g. Bank of Kigali Plc")}
                        />
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("SWIFT / BIC Code")}>
                            <Input
                                value={providerForm.swift_bic || ""}
                                onChange={(e) => setProviderForm({ ...providerForm, swift_bic: e.target.value.toUpperCase() })}
                                placeholder={translate("e.g. BKIGRWRW")}
                                className="font-mono"
                            />
                        </Field>
                        <Field label={translate("Country Code")}>
                            <Input
                                value={providerForm.country_code || "RWA"}
                                onChange={(e) => setProviderForm({ ...providerForm, country_code: e.target.value.toUpperCase() })}
                                maxLength={3}
                                className="font-mono"
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                        <Button variant="ghost" onClick={() => setShowNewProviderModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button type="submit" variant="primary" disabled={createProviderMut.isPending || !providerForm.code || !providerForm.name}>
                            {translate("Register Provider")}</Button>
                    </div>
                </form>
            </Modal>

            {/* Modal: Direct Internal Account-to-Account Transfer */}
            <Modal
                open={showDirectTransferModal}
                title={translate("Direct Internal Account Transfer")}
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
                            <span>{transferError}</span>
                            <button type="button" onClick={() => setTransferError(null)} className="text-rose-600 hover:text-rose-900 font-medium cursor-pointer">{translate("Dismiss")}</button>
                        </div>
                    )}

                    {/* Source Account Number Field */}
                    <div className="space-y-2">
                        <Field label={translate("Source Account (Debit), Search by Account #, Name, ID, or Client # *")}>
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
                                placeholder={translate("Type account digits, client name, national ID, or client ID...")}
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
                                        <p className="text-ink-2">
                                            {translate("Holder:")}{' '}<strong className="text-ink">{resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-muted  block">{translate("Available Balance")}</span>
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
                                    <span>{translate("Account number")}{' '}<strong>"{directFromAccountInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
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
                                            <span className="text-[11px] font-bold text-indigo-900  tracking-wide flex items-center gap-1.5">
                                                <span> {translate("Client's Other Accounts (1-Click Fill)")}</span>
                                                <span className="font-normal text-accent font-sans text-xs">
                                                    ({resolvedDirectFromAcc.client_id ? clientMap.get(resolvedDirectFromAcc.client_id) : translate("")})
                                                </span>
                                            </span>
                                            <span className="text-[10px] text-accent font-medium">{translate("1-Click Pair")}</span>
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
                                                                ? "bg-accent text-white border-accent shadow-xs"
                                                                : "bg-paper-2 text-indigo-900 border-indigo-200 hover:bg-indigo-100/60"
                                                        }`}
                                                    >
                                                        <span>{sib.account_type_code}</span>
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
                        <Field label={translate("Destination Account (Credit), Search by Account #, Name, ID, or Client # *")}>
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
                                placeholder={translate("Type destination account digits, client name, national ID...")}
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
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-accent text-[10px] font-bold">
                                                     {translate("Same Client")}</span>
                                            )}
                                        </div>
                                        <p className="text-ink-2">
                                            {translate("Beneficiary:")}{' '}<strong className="text-ink">{resolvedDirectToAcc.client_id ? clientMap.get(resolvedDirectToAcc.client_id) || "Internal Client" : translate("Standard Account")}</strong>
                                        </p>
                                        {resolvedDirectFromAcc?.id === resolvedDirectToAcc.id && (
                                            <p className="text-rose-600 font-semibold text-[11px] pt-1">{translate("Source and Destination accounts cannot be the same.")}</p>
                                        )}
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-muted  block">{translate("Current Balance")}</span>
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
                                    <span>{translate("Account number")}{' '}<strong>"{directToAccountInput}"</strong> {translate("not found. Check digits or paste full account number.")}</span>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </div>

                    {/* Transfer Amount & Currency */}
                    <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-3">
                            <div className="col-span-2">
                                <Field label={translate("Transfer Amount *")}>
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
                                        placeholder={translate("0.00")}
                                    />
                                </Field>
                            </div>
                            <div>
                                <Field label={translate("Currency")}>
                                    <Input
                                        readOnly
                                        value={directTransferForm.currency_code}
                                        className="bg-paper-3 font-mono font-bold text-center"
                                    />
                                </Field>
                            </div>
                        </div>

                        {/* Quick Percentage Buttons */}
                        {selectedDirectFromAcc && (
                            <div className="flex items-center gap-2 text-xs">
                                <span className="text-muted font-medium">{translate("Quick Amount:")}</span>
                                {[0.25, 0.5, 0.75, 1.0].map((pct) => {
                                    const avail = Number(selectedDirectFromAcc.balance?.available_balance || 0);
                                    const amt = Math.floor(avail * pct);
                                    return (
                                        <button
                                            key={pct}
                                            type="button"
                                            disabled={avail <= 0}
                                            onClick={() => setDirectTransferForm({ ...directTransferForm, amount: amt })}
                                            className="px-2 py-0.5 rounded bg-paper-3 hover:bg-slate-200 text-ink-2 font-semibold text-[11px] transition disabled:opacity-40"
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
                        {directTransferForm.amount > 0 && selectedDirectFromAcc && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="p-3 bg-paper-3/90 rounded-xl border border-rule/90 space-y-2 text-xs overflow-hidden shadow-2xs"
                            >
                                <div className="flex justify-between items-center text-ink-2">
                                    <span>{translate("Transfer Amount:")}</span>
                                    <span className="font-mono font-semibold text-ink">
                                        {Number(directTransferForm.amount).toLocaleString()} {directTransferForm.currency_code}
                                    </span>
                                </div>
                                <div className="flex justify-between items-center text-ink-2">
                                    <span className="flex items-center gap-1">
                                        <span>{translate("Internal Transfer Fee:")}</span>
                                        {isCalculatingInternalFee && <Spinner size="sm" />}
                                    </span>
                                    <span className="font-mono font-semibold text-ink">
                                        {calculatedInternalFee?.total_fee
                                            ? `${Number(calculatedInternalFee.total_fee).toLocaleString()} ${directTransferForm.currency_code}`
                                            : translate("0.00 RWF (Free)")}
                                    </span>
                                </div>
                                <div className="pt-2 border-t border-rule flex justify-between items-center font-bold text-ink">
                                    <span>{translate("Total Source Deduction:")}</span>
                                    <span className="font-mono text-accent">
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
                                        <div className="mt-2 pt-2 border-t border-rule grid grid-cols-2 gap-2 text-[11px]">
                                            <div className={`p-2 rounded-lg ${isInsufficient ? "bg-red-50 text-red-800 border border-red-200" : "bg-paper-2 text-ink-2 border border-rule/70"}`}>
                                                <span className="block font-semibold">{translate("Source Account After:")}</span>
                                                <span className="font-mono font-bold">
                                                    {(srcBal - totalDed).toLocaleString()} {resolvedDirectFromAcc.currency_code}
                                                </span>
                                                {isInsufficient && (
                                                    <span className="block text-[10px] text-red-600 font-bold mt-0.5">{translate("Insufficient Funds")}</span>
                                                )}
                                            </div>
                                            {destAcc && (
                                                <div className="p-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                                                    <span className="block font-semibold">{translate("Destination After:")}</span>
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
                    <Field label={translate("Transfer Narrative / Memo")}>
                        <Input
                            value={directTransferForm.notes}
                            onChange={(e) => setDirectTransferForm({ ...directTransferForm, notes: e.target.value })}
                            placeholder={translate("e.g. Current to Savings internal transfer")}
                        />
                    </Field>

                    {/* Action Buttons */}
                    <div className="flex justify-end gap-2 pt-3 border-t border-rule">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setShowDirectTransferModal(false);
                                setTransferError(null);
                            }}
                        >
                            {translate("Cancel")}</Button>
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
                            {directTransferMut.isPending ? translate("Submitting...") : translate("Submit for Approval")}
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
