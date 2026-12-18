import React, { useState, useMemo, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { TellerAPI } from "../api/teller";
import { ChequesAPI, type ChequeBook, type ChequeLeaf } from "../api/cheques";
import { InstitutionAPI } from "../api/institution";
import { AccountAPI } from "../api/accounts";
import { ClientAPI } from "../api/clients";
import { CurrenciesAPI } from "../api/currencies";
import { feesApi, type FeeDefinition, type FeeCalculationResponse } from "../api/fees";
import { getClientMedia, fetchClientMedia } from "../utils/clientMedia";
import { Card, Button, Input, Select, Field, Badge, Modal } from "../components/ui";
import { useAuth, useBalancePrivacy } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import type {
    TellerDrawer,
    TellerSession,
    TellerTransaction,
    CashDenomination,
    VaultTransfer,
    TellerVault,
    Account,
    Client,
    StaffUserDetailResponse,
} from "../api/types";

// Standard Counter Cash Denominations: 5000, 2000, 1000, 500, 100, 50, 20, 10, 5
const CASH_DENOMINATIONS = [
    { value: 5000, label: "5,000", isNote: true, color: "bg-indigo-50 border-indigo-200 text-indigo-900" },
    { value: 2000, label: "2,000", isNote: true, color: "bg-teal-50 border-teal-200 text-teal-900" },
    { value: 1000, label: "1,000", isNote: true, color: "bg-sky-50 border-sky-200 text-sky-900" },
    { value: 500, label: "500", isNote: true, color: "bg-amber-50 border-amber-200 text-amber-900" },
    { value: 100, label: "100", isNote: false, color: "bg-slate-50 border-slate-200 text-slate-800" },
    { value: 50, label: "50", isNote: false, color: "bg-slate-50 border-slate-200 text-slate-800" },
    { value: 20, label: "20", isNote: false, color: "bg-slate-50 border-slate-200 text-slate-800" },
    { value: 10, label: "10", isNote: false, color: "bg-slate-50 border-slate-200 text-slate-800" },
    { value: 5, label: "5", isNote: false, color: "bg-slate-50 border-slate-200 text-slate-800" },
] as const;

const calculateGreedyBreakdown = (targetAmount: number): Record<number, number> => {
    let remainder = Math.round(Number(targetAmount) || 0);
    const breakdown: Record<number, number> = {
        5000: 0, 2000: 0, 1000: 0, 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0,
    };
    if (remainder <= 0) return breakdown;
    for (const d of CASH_DENOMINATIONS) {
        if (remainder >= d.value) {
            const count = Math.floor(remainder / d.value);
            breakdown[d.value] = count;
            remainder -= count * d.value;
        }
    }
    return breakdown;
};

interface DenominationBreakdownInputProps {
    currencyCode: string;
    targetAmount: number;
    quantities: Record<number, number>;
    onChange: (quantities: Record<number, number>) => void;
    onSyncAmount?: (total: number) => void;
    title?: string;
    subtitle?: string;
    formatMoney: (val?: number | string | null) => string;
}

const DenominationBreakdownInput: React.FC<DenominationBreakdownInputProps> = ({
    currencyCode,
    targetAmount,
    quantities,
    onChange,
    onSyncAmount,
    title = "💵 Physical Cash & Denomination Breakdown (Mandatory)",
    subtitle = "Specify note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) quantities for physical verification.",
    formatMoney,
}) => {
    const totalCounted = React.useMemo(() => {
        return Object.entries(quantities).reduce((acc, [val, q]) => acc + (Number(val) * (Number(q) || 0)), 0);
    }, [quantities]);

    const totalPieces = React.useMemo(() => {
        return Object.values(quantities).reduce((acc, q) => acc + (Number(q) || 0), 0);
    }, [quantities]);

    const handleSetQty = (value: number, qty: number) => {
        const next = { ...quantities, [value]: Math.max(0, qty) };
        onChange(next);
    };

    const handleAutoFill = () => {
        if (targetAmount <= 0) return;
        const auto = calculateGreedyBreakdown(targetAmount);
        onChange(auto);
    };

    const handleClear = () => {
        onChange({ 5000: 0, 2000: 0, 1000: 0, 500: 0, 100: 0, 50: 0, 20: 0, 10: 0, 5: 0 });
    };

    const isMatch = targetAmount > 0 && totalCounted === targetAmount;
    const variance = targetAmount - totalCounted;

    const notes = CASH_DENOMINATIONS.filter((d) => d.isNote);
    const coins = CASH_DENOMINATIONS.filter((d) => !d.isNote);

    const [showCoins, setShowCoins] = React.useState<boolean>(() => {
        return coins.some((c) => (quantities[c.value] || 0) > 0);
    });

    React.useEffect(() => {
        if (coins.some((c) => (quantities[c.value] || 0) > 0)) {
            setShowCoins(true);
        }
    }, [quantities, coins]);

    const renderDenomCard = (d: typeof CASH_DENOMINATIONS[number]) => {
        const qty = quantities[d.value] || 0;
        const subtotal = qty * d.value;
        const isSelected = qty > 0;

        return (
            <div
                key={d.value}
                className={`p-2 sm:p-2.5 rounded-xl border transition-all flex flex-col justify-between ${isSelected
                    ? "bg-white border-indigo-500 shadow-xs ring-2 ring-indigo-500/15"
                    : "bg-white/80 border-slate-200/90 hover:border-slate-300 hover:bg-white"
                    }`}
            >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                    <span className="font-extrabold text-xs text-slate-900 tracking-tight">
                        {d.label} <span className="text-[10px] font-semibold text-slate-400">{currencyCode}</span>
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${d.isNote
                        ? (isSelected ? "bg-indigo-100 text-indigo-800 border border-indigo-200" : "bg-slate-100 text-slate-600 border border-slate-200")
                        : (isSelected ? "bg-amber-100 text-amber-800 border border-amber-200" : "bg-slate-100 text-slate-500 border border-slate-200")
                        }`}>
                        {d.isNote ? "Note" : "Coin"}
                    </span>
                </div>

                {/* Stepper Inputs */}
                <div className={`flex items-center bg-white border rounded-lg overflow-hidden transition-all shadow-2xs ${isSelected ? "border-indigo-400" : "border-slate-300"
                    }`}>
                    <button
                        type="button"
                        onClick={() => handleSetQty(d.value, qty - 1)}
                        disabled={qty <= 0}
                        className="w-8 h-7 text-sm font-bold text-slate-600 hover:bg-slate-100 active:bg-slate-200 disabled:opacity-20 disabled:pointer-events-none flex items-center justify-center border-r border-slate-200 cursor-pointer select-none transition"
                        aria-label={`Decrease ${d.label}`}
                    >
                        −
                    </button>
                    <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={qty === 0 ? "" : qty}
                        onChange={(e) => {
                            const parsed = parseInt(e.target.value, 10);
                            handleSetQty(d.value, isNaN(parsed) ? 0 : Math.max(0, parsed));
                        }}
                        className="w-full min-w-0 text-center text-xs font-mono font-black py-0 h-7 border-none outline-none text-slate-900 bg-transparent tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                        type="button"
                        onClick={() => handleSetQty(d.value, qty + 1)}
                        className="w-8 h-7 text-sm font-bold text-indigo-700 hover:bg-indigo-50 active:bg-indigo-100 flex items-center justify-center border-l border-slate-200 cursor-pointer select-none transition"
                        aria-label={`Increase ${d.label}`}
                    >
                        +
                    </button>
                </div>

                {/* Subtotal line */}
                <div className="flex items-center justify-between text-[11px] mt-1.5 pt-1 border-t border-slate-100">
                    <span className="text-[10px] text-slate-400 font-medium">Subtotal</span>
                    <span className={`font-mono text-[11px] font-bold ${isSelected ? "text-indigo-900" : "text-slate-400"
                        }`}>
                        {isSelected ? `= ${formatMoney(subtotal)}` : "0"}
                    </span>
                </div>
            </div>
        );
    };

    return (
        <div className="border border-slate-200/90 rounded-2xl p-3 sm:p-3.5 bg-gradient-to-br from-slate-50/90 via-white to-indigo-50/30 space-y-2.5 shadow-xs">
            {/* Header with Title and Quick Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-slate-900">{title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            Required by CBS Policy
                        </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                    {targetAmount > 0 && (
                        <button
                            type="button"
                            onClick={handleAutoFill}
                            className="px-3 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                            title="Automatically decompose amount into standard notes"
                        >
                            <span>⚡</span>
                            <span>Auto-Breakdown</span>
                        </button>
                    )}
                    {totalPieces > 0 && (
                        <button
                            type="button"
                            onClick={handleClear}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition cursor-pointer"
                            title="Reset all note counters"
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            {/* Banknotes Section */}
            <div className="space-y-1">
                <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <span>💵</span> Banknotes (5,000 · 2,000 · 1,000 · 500)
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">Standard bills</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {notes.map(renderDenomCard)}
                </div>
            </div>

            {/* Coins Section (Expandable) */}
            <div className="space-y-1 pt-0.5 border-t border-slate-200/60">
                <div className="flex items-center justify-between">
                    <button
                        type="button"
                        onClick={() => setShowCoins(!showCoins)}
                        className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-700 hover:text-indigo-600 transition cursor-pointer select-none"
                    >
                        <span>🪙</span>
                        <span>Coins (100 · 50 · 20 · 10 · 5)</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-slate-200/70 text-slate-600 ml-1">
                            {showCoins ? "▲ Hide Coins" : "▼ Show Coins (5)"}
                        </span>
                    </button>
                    <span className="text-[10px] text-slate-400 font-medium">Small change & fractional currency</span>
                </div>
                {showCoins && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-1 animate-fade-in">
                        {coins.map(renderDenomCard)}
                    </div>
                )}
            </div>

            {/* Reconciliation Verification Bar */}
            <div className={`p-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-all ${isMatch
                ? "bg-emerald-50/90 border-emerald-300 text-emerald-950 shadow-xs"
                : totalCounted === 0
                    ? "bg-amber-50/90 border-amber-300 text-amber-950"
                    : "bg-rose-50/90 border-rose-300 text-rose-950"
                }`}>
                <div className="flex items-start sm:items-center gap-2">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold shadow-2xs ${isMatch
                        ? "bg-emerald-600 text-white"
                        : totalCounted === 0
                            ? "bg-amber-500 text-white"
                            : "bg-rose-600 text-white"
                        }`}>
                        {isMatch ? "✓" : totalCounted === 0 ? "!" : "✕"}
                    </div>
                    <div>
                        <div className="font-extrabold flex items-center gap-2">
                            <span>
                                {isMatch
                                    ? `Physical Cash Verified: Exactly ${formatMoney(totalCounted)} ${currencyCode}`
                                    : totalCounted === 0
                                        ? "Denomination counts required before confirmation"
                                        : `Variance: Counted ${formatMoney(totalCounted)} vs Target ${formatMoney(targetAmount)} ${currencyCode}`}
                            </span>
                            {totalPieces > 0 && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-black/5 text-slate-700">
                                    {totalPieces} {totalPieces === 1 ? "piece" : "pieces"}
                                </span>
                            )}
                        </div>
                        <div className="text-[11px] opacity-85 mt-0.5">
                            {isMatch ? (
                                "Physical note breakdown is fully reconciled with the transaction voucher amount."
                            ) : targetAmount > 0 ? (
                                variance > 0
                                    ? `Under-counted by ${formatMoney(variance)} ${currencyCode}. Please specify remaining notes.`
                                    : `Over-counted by ${formatMoney(Math.abs(variance))} ${currencyCode}. Please adjust note quantities.`
                            ) : (
                                "Enter quantities for notes (5000, 2000, 1000, 500) and coins (100, 50, 20, 10, 5)."
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0 self-end sm:self-center">
                    {onSyncAmount && totalCounted > 0 && totalCounted !== targetAmount && (
                        <button
                            type="button"
                            onClick={() => onSyncAmount(totalCounted)}
                            className="px-2.5 py-1 text-[11px] font-bold bg-white text-slate-800 hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer"
                            title="Set transaction amount equal to counted notes"
                        >
                            ⚡ Set Amount to {formatMoney(totalCounted)}
                        </button>
                    )}
                    <div className="text-right bg-white/90 px-2.5 py-0.5 rounded-lg border border-black/10 shadow-2xs">
                        <span className="text-[9px] text-slate-400 block uppercase font-bold tracking-tight">Total Counted</span>
                        <span className="font-mono font-black text-sm text-slate-900">
                            {formatMoney(totalCounted)} <span className="text-xs font-bold text-slate-500">{currencyCode}</span>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const TellerPage: React.FC = () => {
    const { user } = useAuth();
    const { formatBalance, isMasked } = useBalancePrivacy();
    const {
        hasFinancialGLAccount,
        checkFinancialOperationAllowed,
        isAdmin,
        isSupervisorOrManager,
        canViewOtherVaults,
        canDeposit,
        canWithdraw,
        canFX,
        canVaultTransfer,
        canViewJournal,
        canReverseTransaction,
        canApproveShift,
        canOpenShift,
        canCloseShift,
    } = usePermissions();
    const queryClient = useQueryClient();

    const isSupervisor = Boolean(isAdmin || isSupervisorOrManager || canViewOtherVaults);

    // Context Filters
    const [selectedInstId, setSelectedInstId] = useState<string>("");
    const [selectedBranchId, setSelectedBranchId] = useState<string>("");
    const [selectedDrawerId, setSelectedDrawerId] = useState<string>("");

    // Shift Journal Supervisory & Timeline Scope Filters
    const [journalScope, setJournalScope] = useState<"ALL_TELLERS" | "SELECTED_DRAWER">(() =>
        isSupervisor ? "ALL_TELLERS" : "SELECTED_DRAWER"
    );
    const [journalShiftScope, setJournalShiftScope] = useState<"ALL_SHIFTS" | "ACTIVE_SHIFT">("ALL_SHIFTS");
    const [journalTxnTypeFilter, setJournalTxnTypeFilter] = useState<string>("ALL");
    const [journalStatusFilter, setJournalStatusFilter] = useState<string>("ALL");
    const [journalSearchQuery, setJournalSearchQuery] = useState<string>("");

    // Align journalScope when isSupervisor status resolves
    React.useEffect(() => {
        if (!isSupervisor && journalScope === "ALL_TELLERS") {
            setJournalScope("SELECTED_DRAWER");
        }
    }, [isSupervisor, journalScope]);

    // Client Lookup State
    const [clientSearchQuery, setClientSearchQuery] = useState<string>("");
    const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
    const [isWalkIn, setIsWalkIn] = useState<boolean>(false);

    // Active Operations Tab (synced with ?tab= & ?method= from sidebar sub-items)
    const [searchParams] = useSearchParams();
    const urlTab = (searchParams.get("tab") || "").toUpperCase();
    const urlMethod = (searchParams.get("method") || "").toUpperCase();
    const [activeTab, setActiveTab] = useState<"DEPOSIT" | "WITHDRAWAL" | "FX" | "VAULT_TRANSFER" | "JOURNAL">(() =>
        ["DEPOSIT", "WITHDRAWAL", "FX", "VAULT_TRANSFER", "JOURNAL"].includes(urlTab)
            ? (urlTab as "DEPOSIT" | "WITHDRAWAL" | "FX" | "VAULT_TRANSFER" | "JOURNAL")
            : "DEPOSIT"
    );

    useEffect(() => {
        if (["DEPOSIT", "WITHDRAWAL", "FX", "VAULT_TRANSFER", "JOURNAL"].includes(urlTab)) {
            setActiveTab(urlTab as "DEPOSIT" | "WITHDRAWAL" | "FX" | "VAULT_TRANSFER" | "JOURNAL");
        }
        if (urlMethod === "CASH" || urlMethod === "CHEQUE") {
            setWithdrawMethod(urlMethod);
        }
    }, [urlTab, urlMethod]);

    // Modals
    const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);
    const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
    const [showVaultTransferModal, setShowVaultTransferModal] = useState(false);
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [rejectTransferItem, setRejectTransferItem] = useState<VaultTransfer | null>(null);
    const [rejectReason, setRejectReason] = useState("");
    const [vaultFilter, setVaultFilter] = useState<"ALL" | "REQUESTED" | "APPROVED" | "COMPLETED" | "REJECTED">("ALL");
    const [showDenomCalcModal, setShowDenomCalcModal] = useState(false);
    const [showReceiptModal, setShowReceiptModal] = useState(false);
    const [receiptTxn, setReceiptTxn] = useState<TellerTransaction | null>(null);
    const [showReverseModal, setShowReverseModal] = useState(false);
    const [reversingTxn, setReversingTxn] = useState<TellerTransaction | null>(null);
    const [reversalReason, setReversalReason] = useState("");
    const [selectedSupervisorId, setSelectedSupervisorId] = useState("");
    const [reversalModalMode, setReversalModalMode] = useState<"REQUEST" | "REVIEW" | "DIRECT_SUPERVISOR">("REQUEST");
    const [reversalSupervisorNotes, setReversalSupervisorNotes] = useState("");

    const openReversalModal = (txn: TellerTransaction) => {
        setReversingTxn(txn);
        setSelectedSupervisorId("");
        if (txn.reversal_status === "PENDING_APPROVAL") {
            setReversalModalMode("REVIEW");
            setReversalReason(txn.reversal_reason || "");
            setReversalSupervisorNotes("");
        } else if (isSupervisor) {
            setReversalModalMode("DIRECT_SUPERVISOR");
            setReversalReason("");
            setReversalSupervisorNotes("");
        } else {
            setReversalModalMode("REQUEST");
            setReversalReason("");
            setReversalSupervisorNotes("");
        }
        setShowReverseModal(true);
    };

    // Counter Security PIN State & Workstation Access Gate
    const [unlockedDrawers, setUnlockedDrawers] = useState<Record<string, boolean>>(() => {
        try {
            const initial: Record<string, boolean> = {};
            for (let i = 0; i < sessionStorage.length; i++) {
                const key = sessionStorage.key(i);
                if (key && key.startsWith("teller_unlocked_")) {
                    const drawerId = key.replace("teller_unlocked_", "");
                    if (sessionStorage.getItem(key) === "true") {
                        initial[drawerId] = true;
                    }
                }
            }
            return initial;
        } catch (e) {
            return {};
        }
    });
    const [deskUnlockPin, setDeskUnlockPin] = useState("");
    const [deskUnlockError, setDeskUnlockError] = useState("");
    const [showDeskUnlockPassword, setShowDeskUnlockPassword] = useState(false);
    const [isVerifyingDeskUnlock, setIsVerifyingDeskUnlock] = useState(false);

    const [showPinModal, setShowPinModal] = useState(false);
    const [pinForm, setPinForm] = useState({
        current_pin: "",
        new_pin: "",
        confirm_pin: "",
        enable_pin_auth: true,
    });
    const [showPinPassword, setShowPinPassword] = useState(false);
    const [pinError, setPinError] = useState("");
    const [counterPin, setCounterPin] = useState("");
    const [showTxPin, setShowTxPin] = useState(false);

    // Form States
    const [openShiftForm, setOpenShiftForm] = useState({
        session_number: "",
        opening_balance: 0,
        notes: "",
    });

    const [closeShiftForm, setCloseShiftForm] = useState({
        counted_balance: 0,
        notes: "",
    });

    const [depositForm, setDepositForm] = useState({
        account_id: "",
        amount: "",
        reference_number: "",
        description: "Cash Deposit at Teller Counter",
    });

    const [withdrawForm, setWithdrawForm] = useState({
        account_id: "",
        amount: "",
        reference_number: "",
        description: "Cash Withdrawal at Teller Counter",
    });
    const [withdrawMethod, setWithdrawMethod] = useState<"CASH" | "CHEQUE">("CASH");
    const [chequeLeafId, setChequeLeafId] = useState("");
    const [chequeLeafNumber, setChequeLeafNumber] = useState("");
    const [chequePayeeName, setChequePayeeName] = useState("");
    const [chequeValidating, setChequeValidating] = useState(false);

    const [fxForm, setFxForm] = useState({
        client_name: "",
        client_id_number: "",
        from_currency: "USD",
        to_currency: "RWF",
        from_amount: "",
        fx_rate: "1350.00",
        description: "Foreign Currency Counter Exchange",
    });

    const [isFetchingFxRate, setIsFetchingFxRate] = useState(false);
    const [fxRateSource, setFxRateSource] = useState<string>("System Default");
    const [fxLastUpdated, setFxLastUpdated] = useState<Date | null>(null);

    const [vaultTransferForm, setVaultTransferForm] = useState({
        vault_id: "",
        direction: "VAULT_TO_DRAWER" as "VAULT_TO_DRAWER" | "DRAWER_TO_VAULT",
        amount: "",
        transfer_number: "",
        reason: "Daily Till Cash Float Replenishment",
    });

    // Denomination breakdown state (map of denomId -> quantity)
    const [denomQuantities, setDenomQuantities] = useState<Record<string, number>>({});

    // Transaction-level Cash Denominations breakdown states (5000, 2000, 1000, 500, 100, 50, 20, 10, 5)
    const [showCashDenomModal, setShowCashDenomModal] = useState<boolean>(false);
    const [pendingCashTxn, setPendingCashTxn] = useState<{
        type: "DEPOSIT" | "WITHDRAWAL" | "FX";
        account_id?: string;
        account_number?: string;
        client_name?: string;
        amount: number;
        currency_code: string;
        reference_number: string;
        description: string;
        fee_amount?: number;
        fees?: any[];
        fx_rate?: number;
        fx_amount?: number;
        fx_currency_code?: string;
        cheque_info?: {
            cheque_leaf_id?: string;
            account_id: string;
            leaf_number: string;
            payee_name: string;
        };
    } | null>(null);
    const [modalDenomCounts, setModalDenomCounts] = useState<Record<number, number>>({});

    const modalDenomTotal = useMemo(() => {
        return Object.entries(modalDenomCounts).reduce((acc, [val, q]) => acc + (Number(val) * (Number(q) || 0)), 0);
    }, [modalDenomCounts]);

    // Vault Transfer Cash Handover & Receipt Modal states
    const [showTransferReceiptModal, setShowTransferReceiptModal] = useState<boolean>(false);
    const [selectedTransferForReceipt, setSelectedTransferForReceipt] = useState<VaultTransfer | null>(null);
    const [transferDenomCounts, setTransferDenomCounts] = useState<Record<number, number>>({});

    const transferDenomTotal = useMemo(() => {
        return Object.entries(transferDenomCounts).reduce((acc, [val, q]) => acc + (Number(val) * (Number(q) || 0)), 0);
    }, [transferDenomCounts]);

    // Toast & Error UI feedback states
    const [actionError, setActionError] = useState<{ title?: string; message: string } | null>(null);
    const [actionSuccess, setActionSuccess] = useState<string | null>(null);

    const extractErrorMessage = (err: any): string => {
        if (!err) return "An unexpected error occurred.";
        if (typeof err === "string") return err;
        const detail = err?.response?.data?.detail;
        if (detail) {
            if (typeof detail === "string") return detail;
            if (Array.isArray(detail)) {
                return detail
                    .map((d: any) => `${d.loc ? d.loc.filter((x: any) => x !== "body").join(".") + ": " : ""}${d.msg}`)
                    .join("; ");
            }
            if (typeof detail === "object") return JSON.stringify(detail);
        }
        const message = err?.response?.data?.message || err?.message;
        if (message) return message;
        return "Operation failed. Please check the transaction inputs and try again.";
    };

    // Formatting helpers
    const formatMoney = (val?: number | string | null) => {
        return formatBalance(val);
    };

    // ─────────────────────── QUERIES ───────────────────────
    // 1. Institutions
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: () => InstitutionAPI.list(),
    });

    React.useEffect(() => {
        if (!selectedInstId) {
            if (user?.institution_id) {
                setSelectedInstId(user.institution_id);
            } else if (institutions.length > 0) {
                setSelectedInstId(institutions[0].id);
            }
        }
    }, [institutions, selectedInstId, user?.institution_id]);

    // 2. Branches
    const { data: branches = [] } = useQuery({
        queryKey: ["branches", selectedInstId],
        queryFn: () => (selectedInstId ? InstitutionAPI.listBranches(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    React.useEffect(() => {
        if (branches.length > 0 && (!selectedBranchId || !branches.some((b) => b.id === selectedBranchId))) {
            setSelectedBranchId(branches[0].id);
        }
    }, [branches, selectedBranchId]);

    // 3. Teller Drawers for branch
    const { data: rawDrawers = [] } = useQuery({
        queryKey: ["tellerDrawers", selectedBranchId],
        queryFn: () => (selectedBranchId ? TellerAPI.listDrawers({ branch_id: selectedBranchId, active_only: false }) : Promise.resolve([])),
        enabled: !!selectedBranchId,
    });

    const drawers = useMemo(() => {
        if (canViewOtherVaults) return rawDrawers;
        const myDrawers = rawDrawers.filter(
            (d) => d.assigned_user_id === user?.id || (user?.gl_account_id && d.gl_account_id === user.gl_account_id)
        );
        return myDrawers.length > 0 ? myDrawers : rawDrawers;
    }, [rawDrawers, canViewOtherVaults, user?.id, user?.gl_account_id]);

    const drawerMap = useMemo(() => {
        const map = new Map<string, TellerDrawer>();
        rawDrawers.forEach((d) => map.set(d.id, d));
        return map;
    }, [rawDrawers]);

    React.useEffect(() => {
        if (drawers.length > 0) {
            // Prioritize drawer assigned directly to current logged-in user or their COA
            const myAssignedDrawer = drawers.find(
                (d) => d.assigned_user_id === user?.id || (user?.gl_account_id && d.gl_account_id === user.gl_account_id)
            );
            if (myAssignedDrawer && selectedDrawerId !== myAssignedDrawer.id) {
                setSelectedDrawerId(myAssignedDrawer.id);
            } else if (!selectedDrawerId || !drawers.some((d) => d.id === selectedDrawerId)) {
                setSelectedDrawerId(drawers[0].id);
            }
        }
    }, [drawers, selectedDrawerId, user?.id, user?.gl_account_id]);

    const activeDrawer = useMemo(() => drawers.find((d) => d.id === selectedDrawerId), [drawers, selectedDrawerId]);

    const isMyDrawer = useMemo(() => {
        if (!activeDrawer || !user) return false;
        if (activeDrawer.assigned_user_id) {
            return activeDrawer.assigned_user_id === user.id;
        }
        const myAssigned = drawers.find((d) => d.assigned_user_id === user.id);
        return !myAssigned;
    }, [activeDrawer, user, drawers]);

    // 4. Branch Vaults
    const { data: vaults = [] } = useQuery({
        queryKey: ["tellerVaults", selectedBranchId],
        queryFn: () => (selectedBranchId ? TellerAPI.listVaults({ branch_id: selectedBranchId, active_only: true }) : Promise.resolve([])),
        enabled: !!selectedBranchId,
    });

    React.useEffect(() => {
        if (vaults.length > 0 && !vaultTransferForm.vault_id) {
            setVaultTransferForm((prev) => ({ ...prev, vault_id: vaults[0].id }));
        }
    }, [vaults, vaultTransferForm.vault_id]);

    // 5. Active Shift / Sessions for selected drawer
    const { data: sessions = [] } = useQuery({
        queryKey: ["tellerSessions", selectedDrawerId],
        queryFn: () => (selectedDrawerId ? TellerAPI.listSessions({ drawer_id: selectedDrawerId, limit: 10 }) : Promise.resolve([])),
        enabled: !!selectedDrawerId,
    });

    const currentSession = useMemo(() => sessions.find((s) => s.status === "OPEN"), [sessions]);
    const pendingOpenSession = useMemo(() => sessions.find((s) => s.status === "PENDING_OPEN"), [sessions]);
    const pendingCloseSession = useMemo(() => sessions.find((s) => s.status === "PENDING_CLOSE"), [sessions]);

    // 6. Denominations for drawer currency
    const drawerCurrency = activeDrawer?.currency_code || "RWF";
    const { data: denominations = [] } = useQuery({
        queryKey: ["denominations", drawerCurrency],
        queryFn: () => TellerAPI.listDenominations({ currency_code: drawerCurrency, active_only: true }),
    });

    // 6.5 Staff / Users for Maker-Checker
    const { data: institutionUsers = [] } = useQuery({
        queryKey: ["institutionUsers", selectedInstId],
        queryFn: () => (selectedInstId ? InstitutionAPI.listUsers(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    // 7. Customers & Accounts
    const { data: clients = [] } = useQuery({
        queryKey: ["clients", selectedInstId],
        queryFn: () => (selectedInstId ? ClientAPI.list({ institution_id: selectedInstId, limit: 500 }) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    const getClientDisplayName = React.useCallback((c?: Client | null): string => {
        if (!c) return "Walk-in Customer";
        const f = (c.f_name || (c as any).first_name || "").trim();
        const m = (c.middle_name || "").trim();
        const l = (c.l_name || (c as any).last_name || "").trim();
        const isCorp = (c.client_type_code || (c as any).client_type || "").toUpperCase() === "CORPORATE";
        if (isCorp) {
            return f || (c as any).company_name || c.client_number || "Corporate Client";
        }
        const full = [f, m, l].filter(Boolean).join(" ");
        return full || f || (c as any).company_name || c.client_number || "Client";
    }, []);

    const isAccountOwnedByClient = React.useCallback((a: Account, clientId: string): boolean => {
        if (!clientId) return false;
        if ((a as any).client_id === clientId || (a as any).primary_client_id === clientId) return true;
        if (a.holders && Array.isArray(a.holders)) {
            return a.holders.some((h) => h.client_id === clientId && !h.removed_at);
        }
        return false;
    }, []);

    const getAccountPrimaryClientId = React.useCallback((a: Account): string | null => {
        if ((a as any).client_id) return (a as any).client_id;
        if ((a as any).primary_client_id) return (a as any).primary_client_id;
        if (a.holders && Array.isArray(a.holders) && a.holders.length > 0) {
            const primary = a.holders.find((h) => h.holder_role_code === "PRIMARY" && !h.removed_at);
            return primary?.client_id || a.holders[0].client_id || null;
        }
        return null;
    }, []);

    const clientMap = useMemo(() => {
        const map = new Map<string, string>();
        clients.forEach((c) => {
            map.set(c.id, getClientDisplayName(c));
        });
        return map;
    }, [clients, getClientDisplayName]);

    const { data: accounts = [] } = useQuery({
        queryKey: ["accounts", selectedInstId],
        queryFn: () => (selectedInstId ? AccountAPI.list({ institution_id: selectedInstId, limit: 500 }) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    // Account products for validating product types
    const { data: accountProducts = [] } = useQuery({
        queryKey: ["accountProducts", selectedInstId],
        queryFn: () => (selectedInstId ? AccountAPI.listProducts(selectedInstId) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    const productMap = useMemo(() => {
        const map = new Map<string, AccountProduct>();
        accountProducts.forEach((p) => map.set(p.id, p));
        return map;
    }, [accountProducts]);

    // 8. Transactions Query & Dynamic Journal Scope (All Tellers vs Selected Till Drawer)
    const effectiveDrawerId = isSupervisor && journalScope === "ALL_TELLERS" ? undefined : selectedDrawerId;
    const effectiveSessionId = journalShiftScope === "ACTIVE_SHIFT" && currentSession?.id && effectiveDrawerId ? currentSession.id : undefined;

    const { data: rawTransactions = [], isLoading: isLoadingTransactions } = useQuery({
        queryKey: [
            "tellerTransactions",
            selectedBranchId,
            journalScope,
            effectiveDrawerId,
            journalShiftScope,
            effectiveSessionId,
        ],
        queryFn: () => {
            if (!selectedBranchId && !effectiveDrawerId) return Promise.resolve([]);
            return TellerAPI.listTransactions({
                branch_id: selectedBranchId || undefined,
                drawer_id: effectiveDrawerId,
                session_id: effectiveSessionId,
                limit: 200,
            });
        },
        enabled: !!(selectedBranchId || effectiveDrawerId),
    });

    const transactions = useMemo(() => {
        let list = rawTransactions;
        if (journalStatusFilter && journalStatusFilter !== "ALL") {
            if (journalStatusFilter === "PENDING_APPROVAL") {
                list = list.filter((t) => t.reversal_status === "PENDING_APPROVAL");
            } else if (journalStatusFilter === "REVERSED") {
                list = list.filter((t) => t.status === "REVERSED" || t.reversal_status === "APPROVED");
            } else if (journalStatusFilter === "COMPLETED") {
                list = list.filter((t) => t.status === "COMPLETED" && t.reversal_status !== "PENDING_APPROVAL");
            }
        }
        if (journalTxnTypeFilter && journalTxnTypeFilter !== "ALL") {
            list = list.filter((t) => t.transaction_type?.toUpperCase() === journalTxnTypeFilter.toUpperCase());
        }
        if (journalSearchQuery.trim()) {
            const q = journalSearchQuery.toLowerCase().trim();
            list = list.filter((t) => {
                const ref = (t.reference_number || "").toLowerCase();
                const desc = (t.description || "").toLowerCase();
                const dName = (t.drawer_name || drawerMap.get(t.drawer_id)?.name || "").toLowerCase();
                const dCode = (t.drawer_code || drawerMap.get(t.drawer_id)?.code || "").toLowerCase();
                const teller = (t.teller_name || "").toLowerCase();
                const amt = String(t.amount || "");
                return ref.includes(q) || desc.includes(q) || dName.includes(q) || dCode.includes(q) || teller.includes(q) || amt.includes(q);
            });
        }
        return list;
    }, [rawTransactions, journalStatusFilter, journalTxnTypeFilter, journalSearchQuery, drawerMap]);

    // 9. Vault Transfers
    const { data: vaultTransfers = [] } = useQuery({
        queryKey: ["vaultTransfers", selectedDrawerId],
        queryFn: () => (selectedDrawerId ? TellerAPI.listVaultTransfers({ drawer_id: selectedDrawerId, limit: 30 }) : Promise.resolve([])),
        enabled: !!selectedDrawerId,
    });

    // 10. Currencies list for FX
    const { data: currencies = [] } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrenciesAPI.list({ is_active: true }),
    });

    // 11. Chart of Accounts (COA)
    const { data: glAccounts = [] } = useQuery({
        queryKey: ["glAccounts", selectedInstId],
        queryFn: () => (selectedInstId ? GLAPI.listAccounts({ institution_id: selectedInstId }) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    // 12. Staff Users (for Teller Drawer & Vault Custodian Assignment details)
    const { data: staffUsers = [] } = useQuery({
        queryKey: ["staffUsers", selectedInstId],
        queryFn: () => (selectedInstId ? InstitutionAPI.listStaffUsers({ institution_id: selectedInstId, is_active: true }) : Promise.resolve([])),
        enabled: !!selectedInstId,
    });

    const staffUserMap = useMemo(() => {
        const map = new Map<string, StaffUserDetailResponse>();
        staffUsers.forEach((u) => map.set(u.id, u));
        return map;
    }, [staffUsers]);

    const drawerCoa = useMemo(() => {
        if (!activeDrawer) return null;
        return (
            glAccounts.find((g) => g.id === activeDrawer.gl_account_id) ||
            glAccounts.find((g) => g.code === `1010-${activeDrawer.code}` || g.code === activeDrawer.code) ||
            null
        );
    }, [glAccounts, activeDrawer]);

    const targetPayoutCurrency = activeDrawer?.currency_code || fxForm.to_currency || "RWF";

    const fetchLiveRate = React.useCallback(async (base: string, target: string) => {
        if (!base || !target) return;
        if (base === target) {
            setFxForm((prev) => ({ ...prev, fx_rate: "1.0000", to_currency: target }));
            setFxRateSource("1:1 Base Parity");
            setFxLastUpdated(new Date());
            return;
        }

        setIsFetchingFxRate(true);
        try {
            // 1. Check local system configured rate
            let rateData = await CurrenciesAPI.getRate(base, target).catch(() => null);
            if (rateData?.rate) {
                const numericRate = Number(rateData.rate);
                if (!isNaN(numericRate) && numericRate > 0) {
                    setFxForm((prev) => ({ ...prev, fx_rate: numericRate.toFixed(4), to_currency: target }));
                    setFxRateSource("Core Banking Configured Rate");
                    setFxLastUpdated(new Date(rateData.effective_date || Date.now()));
                    setIsFetchingFxRate(false);
                    return;
                }
            }

            // 2. Fetch live market rates from API
            const liveResult = await CurrenciesAPI.getLiveRates(base).catch(() => null);
            if (liveResult?.conversion_rates && liveResult.conversion_rates[target]) {
                const rateVal = Number(liveResult.conversion_rates[target]);
                if (!isNaN(rateVal) && rateVal > 0) {
                    setFxForm((prev) => ({ ...prev, fx_rate: rateVal.toFixed(4), to_currency: target }));
                    setFxRateSource("ExchangeRate-API (Live Market)");
                    setFxLastUpdated(new Date());
                    setIsFetchingFxRate(false);
                    return;
                }
            }

            // 3. Fallback convert API
            const convertResult = await CurrenciesAPI.convert({
                from_currency: base,
                to_currency: target,
                amount: "1",
            }).catch(() => null);

            if (convertResult?.exchange_rate) {
                const numRate = Number(convertResult.exchange_rate);
                if (!isNaN(numRate) && numRate > 0) {
                    setFxForm((prev) => ({ ...prev, fx_rate: numRate.toFixed(4), to_currency: target }));
                    setFxRateSource("Live Converted Rate");
                    setFxLastUpdated(new Date());
                }
            }
        } catch (err) {
            console.error("Failed to fetch live FX rate:", err);
        } finally {
            setIsFetchingFxRate(false);
        }
    }, []);

    // Sync drawer currency with fx to_currency
    React.useEffect(() => {
        if (activeDrawer?.currency_code && fxForm.to_currency !== activeDrawer.currency_code) {
            setFxForm((prev) => ({ ...prev, to_currency: activeDrawer.currency_code }));
        }
    }, [activeDrawer?.currency_code]);

    // Automatically fetch rate when Tab is FX, or currency pair changes
    React.useEffect(() => {
        if (activeTab === "FX" && fxForm.from_currency && targetPayoutCurrency) {
            fetchLiveRate(fxForm.from_currency, targetPayoutCurrency);
        }
    }, [activeTab, fxForm.from_currency, targetPayoutCurrency, fetchLiveRate]);

    // ─────────────────────── CLIENT SEARCH & VERIFICATION ───────────────────────
    const isDepositEligibleAccount = (a: Account) => {
        const type = (a.account_type_code || "").toUpperCase();

        // Strict exclusion of loan, borrowing, credit, and receivable accounts
        if (
            type === "LOAN" ||
            type.includes("LOAN") ||
            type.includes("CREDIT") ||
            type.includes("BORROW") ||
            type.includes("MORTGAGE") ||
            type.includes("RECEIVABLE") ||
            type === "OVERDRAFT_LOAN"
        ) {
            return false;
        }

        // Check associated product if available
        const prod = a.product || (a.account_product_id ? productMap.get(a.account_product_id) : null);
        if (prod) {
            const prodType = (prod.account_type_code || "").toUpperCase();
            const prodName = (prod.name || "").toUpperCase();
            const prodCode = (prod.code || "").toUpperCase();

            if (
                prodType === "LOAN" ||
                prodType.includes("LOAN") ||
                prodType.includes("CREDIT") ||
                prodType.includes("BORROW") ||
                prodType.includes("MORTGAGE") ||
                prodType.includes("RECEIVABLE") ||
                prodName.includes("LOAN") ||
                prodName.includes("CREDIT") ||
                prodName.includes("BORROW") ||
                prodName.includes("MORTGAGE") ||
                prodCode.includes("LOAN") ||
                prodCode.includes("CREDIT") ||
                prodCode.includes("LND")
            ) {
                return false;
            }
        }

        // Account status check (exclude CLOSED / TERMINATED)
        const status = (a.status_code || "").toUpperCase();
        if (status === "CLOSED" || status === "TERMINATED" || status === "BLOCKED_ALL") {
            return false;
        }

        return true;
    };

    const isWithdrawalEligibleAccount = (a: Account) => {
        if (!isDepositEligibleAccount(a)) return false;
        const type = (a.account_type_code || "").toUpperCase();
        return type === "CURRENT" || type === "CHECKING";
    };

    const eligibleDepositAccounts = useMemo(() => {
        return accounts.filter(isDepositEligibleAccount);
    }, [accounts, productMap]);

    const eligibleWithdrawalAccounts = useMemo(() => {
        return accounts.filter(isWithdrawalEligibleAccount);
    }, [accounts, productMap]);

    const searchedClients = useMemo(() => {
        if (!clientSearchQuery.trim()) return [];
        const q = clientSearchQuery.toLowerCase().trim();
        return clients.filter((c) => {
            const fullName = getClientDisplayName(c).toLowerCase();
            const fName = (c.f_name || (c as any).first_name || "").toLowerCase();
            const lName = (c.l_name || (c as any).last_name || "").toLowerCase();
            const clientNum = (c.client_number || "").toLowerCase();
            const phone = (c.phone || "").toLowerCase();
            const nationalId = (c.national_identity || (c as any).national_id || "").toLowerCase();
            const email = (c.email || "").toLowerCase();
            // Check if matches any account number belonging to client
            const hasMatchingAccount = accounts.some(
                (a) => isAccountOwnedByClient(a, c.id) && (a.account_number || "").toLowerCase().includes(q)
            );
            return (
                fullName.includes(q) ||
                fName.includes(q) ||
                lName.includes(q) ||
                clientNum.includes(q) ||
                phone.includes(q) ||
                nationalId.includes(q) ||
                email.includes(q) ||
                hasMatchingAccount
            );
        });
    }, [clients, accounts, clientSearchQuery, getClientDisplayName, isAccountOwnedByClient]);

    const selectedClient = useMemo(() => {
        if (!selectedClientId) return null;
        return clients.find((c) => c.id === selectedClientId) || null;
    }, [clients, selectedClientId]);

    const clientAccounts = useMemo(() => {
        if (!selectedClientId) return [];
        return eligibleDepositAccounts.filter((a) => isAccountOwnedByClient(a, selectedClientId));
    }, [eligibleDepositAccounts, selectedClientId, isAccountOwnedByClient]);

    const clientWithdrawalAccounts = useMemo(() => {
        if (!selectedClientId) return [];
        return eligibleWithdrawalAccounts.filter((a) => isAccountOwnedByClient(a, selectedClientId));
    }, [eligibleWithdrawalAccounts, selectedClientId, isAccountOwnedByClient]);

    const clientMedia = useMemo(() => {
        if (!selectedClient) return null;
        const utilsMedia = getClientMedia(selectedClient.id);
        const photo = selectedClient.photo_url || (selectedClient as any).photo || utilsMedia?.photoUrl || null;
        const signature = selectedClient.signature_url || (selectedClient as any).signature || utilsMedia?.signatureUrl || null;
        return { photoUrl: photo, signatureUrl: signature };
    }, [selectedClient]);

    // Handle Client Selection
    const handleSelectClient = (client: Client) => {
        setSelectedClientId(client.id);
        setIsWalkIn(false);
        setClientSearchQuery("");
        fetchClientMedia(client.id);
        // Pre-select first eligible deposit/CASA account and withdrawal CURRENT account
        const clientAccs = eligibleDepositAccounts.filter((a) => isAccountOwnedByClient(a, client.id));
        const clientWithdrawAccs = clientAccs.filter(isWithdrawalEligibleAccount);
        if (clientAccs.length > 0) {
            setDepositForm((prev) => ({ ...prev, account_id: clientAccs[0].id }));
            setWithdrawForm((prev) => ({ ...prev, account_id: clientWithdrawAccs[0]?.id || "" }));
        }
        const clientName = getClientDisplayName(client);
        setFxForm((prev) => ({
            ...prev,
            client_name: clientName,
            client_id_number: client.national_identity || client.client_number || "",
        }));
    };

    const handleClearClient = () => {
        setSelectedClientId(null);
        setIsWalkIn(false);
        setDepositForm((prev) => ({ ...prev, account_id: "" }));
        setWithdrawForm((prev) => ({ ...prev, account_id: "" }));
    };

    const handleProceedAsWalkIn = () => {
        setSelectedClientId(null);
        setIsWalkIn(true);
        setClientSearchQuery("");
    };

    // Quick action from client account card
    const handleActionOnAccount = (acc: Account, action: "DEPOSIT" | "WITHDRAWAL") => {
        if (action === "DEPOSIT") {
            setDepositForm((prev) => ({ ...prev, account_id: acc.id }));
            setActiveTab("DEPOSIT");
        } else {
            const accType = (acc.account_type_code || "").toUpperCase();
            if (accType !== "CURRENT" && accType !== "CHECKING") {
                setActionError({
                    title: "Direct Cash Withdrawal Restricted",
                    message: `Direct cash withdrawals are strictly permitted from CURRENT accounts only. Account #${acc.account_number} is a ${acc.account_type_code} account. To withdraw funds, please transfer them to the client's Current account first.`
                });
                return;
            }
            setWithdrawForm((prev) => ({ ...prev, account_id: acc.id }));
            setActiveTab("WITHDRAWAL");
        }
    };

    // ─────────────────────── MUTATIONS ───────────────────────
    const setDrawerPinMutation = useMutation({
        mutationFn: (payload: { current_pin?: string; new_pin: string; enable_pin_auth: boolean }) => {
            if (!activeDrawer) throw new Error("Drawer not selected");
            return TellerAPI.setDrawerPin(activeDrawer.id, payload);
        },
        onSuccess: (data, variables) => {
            setActionError(null);
            setActionSuccess(data.message || "Counter Security PIN configured successfully!");
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            if (activeDrawer) {
                setUnlockedDrawers((prev) => ({ ...prev, [activeDrawer.id]: true }));
                try {
                    sessionStorage.setItem(`teller_unlocked_${activeDrawer.id}`, "true");
                    sessionStorage.setItem(`teller_pin_${activeDrawer.id}`, variables.new_pin);
                } catch (e) { }
                setCounterPin(variables.new_pin);
            }
            setShowPinModal(false);
            setPinForm({ current_pin: "", new_pin: "", confirm_pin: "", enable_pin_auth: true });
            setPinError("");
        },
        onError: (err: any) => {
            setPinError(extractErrorMessage(err));
        },
    });

    const isDeskLocked = useMemo(() => {
        if (!activeDrawer) return false;
        // Do not lock workstation if the current user is only viewing another staff member's drawer (supervision / view-only mode)
        if (!isMyDrawer) return false;
        // Do not lock workstation if user did not set a PIN or if PIN enforcement is disabled
        const hasPinEnforced = Boolean(
            activeDrawer.has_pin && activeDrawer.is_pin_required
        );
        if (!hasPinEnforced) return false;
        return !unlockedDrawers[activeDrawer.id];
    }, [activeDrawer, isMyDrawer, unlockedDrawers]);

    // Hydrate saved PIN on drawer change
    React.useEffect(() => {
        if (activeDrawer?.id) {
            try {
                const savedPin = sessionStorage.getItem(`teller_pin_${activeDrawer.id}`);
                if (savedPin) {
                    setCounterPin(savedPin);
                }
            } catch (err) { }
        }
    }, [activeDrawer?.id]);

    const handleUnlockDesk = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!activeDrawer) return;
        if (!deskUnlockPin.trim()) {
            setDeskUnlockError("Please enter your Counter Authorization PIN.");
            return;
        }
        setIsVerifyingDeskUnlock(true);
        setDeskUnlockError("");
        try {
            const res = await TellerAPI.verifyDrawerPin(activeDrawer.id, { pin: deskUnlockPin.trim() });
            if (res.valid) {
                setUnlockedDrawers((prev) => ({ ...prev, [activeDrawer.id]: true }));
                try {
                    sessionStorage.setItem(`teller_unlocked_${activeDrawer.id}`, "true");
                    sessionStorage.setItem(`teller_pin_${activeDrawer.id}`, deskUnlockPin.trim());
                } catch (err) {
                    console.error("Session storage write error", err);
                }
                setCounterPin(deskUnlockPin.trim());
                setDeskUnlockPin("");
                setDeskUnlockError("");
                setActionSuccess(`✨ Desk unlocked successfully. Welcome to ${activeDrawer.name}!`);
            } else {
                setDeskUnlockError("Incorrect Counter Authorization PIN. Please check your PIN and try again.");
            }
        } catch (err: any) {
            setDeskUnlockError(extractErrorMessage(err) || "Failed to verify PIN. Please try again.");
        } finally {
            setIsVerifyingDeskUnlock(false);
        }
    };

    const handleLockDesk = () => {
        if (!activeDrawer) return;
        setUnlockedDrawers((prev) => {
            const next = { ...prev };
            delete next[activeDrawer.id];
            return next;
        });
        try {
            sessionStorage.removeItem(`teller_unlocked_${activeDrawer.id}`);
            sessionStorage.removeItem(`teller_pin_${activeDrawer.id}`);
        } catch (err) {
            console.error("Session storage remove error", err);
        }
        setCounterPin("");
        setDeskUnlockPin("");
        setDeskUnlockError("");
    };

    const openShiftMutation = useMutation({
        mutationFn: (payload: { session_number: string; opening_balance: number; notes?: string; counter_pin?: string }) => {
            const check = checkFinancialOperationAllowed("open a teller session or operate cash drawers");
            if (!check.allowed) {
                setActionError({ title: "Financial Permission Required", message: check.message });
                throw new Error(check.message);
            }
            if (!activeDrawer || !selectedBranchId) throw new Error("Drawer or Branch not selected");
            return TellerAPI.openSession({
                drawer_id: activeDrawer.id,
                teller_user_id: user?.id || activeDrawer.assigned_user_id || "00000000-0000-0000-0000-000000000000",
                branch_id: selectedBranchId,
                session_number: payload.session_number,
                currency_code: activeDrawer.currency_code,
                opening_balance: payload.opening_balance,
                opened_by: user?.id,
                notes: payload.notes,
                auto_approve: isAdmin || canViewOtherVaults,
                counter_pin: payload.counter_pin || counterPin || undefined,
            });
        },
        onSuccess: async (createdSess) => {
            setActionError(null);
            if (createdSess.status === "OPEN") {
                setActionSuccess("✨ Teller working shift opened and active.");
            } else {
                setActionSuccess("⚡ Shift opening request submitted. Awaiting supervisor authorization.");
            }
            const items = Object.entries(denomQuantities)
                .filter(([_, q]) => q > 0)
                .map(([denomination_id, quantity]) => ({ denomination_id, quantity }));
            if (items.length > 0) {
                await TellerAPI.recordDenominationCounts(createdSess.id, {
                    count_type: "OPENING",
                    counts: items,
                    counted_by: user?.id,
                });
            }
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            setShowOpenShiftModal(false);
            setDenomQuantities({});
        },
        onError: (err: any) => {
            setActionError({
                title: "Failed to Open/Request Teller Shift",
                message: extractErrorMessage(err),
            });
        },
    });

    const approveOpenShiftMutation = useMutation({
        mutationFn: (sessionId: string) =>
            TellerAPI.approveOpenSession(sessionId, { approved_by: user?.id }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✨ Teller shift opening approved. Till is now OPEN and accepting transactions.");
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Shift Opening Approval Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const rejectOpenShiftMutation = useMutation({
        mutationFn: ({ sessionId, reason }: { sessionId: string; reason: string }) =>
            TellerAPI.rejectOpenSession(sessionId, { rejected_by: user?.id, reason }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("Shift opening request rejected.");
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Opening Rejection Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const closeShiftMutation = useMutation({
        mutationFn: (payload: { counted_balance: number; notes?: string; counter_pin?: string }) => {
            const targetSession = currentSession || pendingCloseSession;
            if (!targetSession) throw new Error("No active open session to close");
            return TellerAPI.closeSession(targetSession.id, {
                counted_balance: payload.counted_balance,
                notes: payload.notes,
                closed_by: user?.id,
                auto_approve: isAdmin || canViewOtherVaults,
                counter_pin: payload.counter_pin || counterPin || undefined,
            });
        },
        onSuccess: async (closedSess) => {
            setActionError(null);
            if (closedSess.status === "PENDING_CLOSE") {
                setActionSuccess("🔒 Shift close request & cash count submitted for supervisor verification.");
            } else {
                setActionSuccess("✅ Teller shift closed, balanced, and locked.");
            }
            if (currentSession) {
                const items = Object.entries(denomQuantities)
                    .filter(([_, q]) => q > 0)
                    .map(([denomination_id, quantity]) => ({ denomination_id, quantity }));
                if (items.length > 0) {
                    await TellerAPI.recordDenominationCounts(currentSession.id, {
                        count_type: "CLOSING",
                        counts: items,
                        counted_by: user?.id,
                    });
                }
            }
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            setShowCloseShiftModal(false);
            setDenomQuantities({});
        },
        onError: (err: any) => {
            setActionError({
                title: "Failed to Close/Request Shift Close",
                message: extractErrorMessage(err),
            });
        },
    });

    const approveCloseShiftMutation = useMutation({
        mutationFn: (sessionId: string) =>
            TellerAPI.approveCloseSession(sessionId, { approved_by: user?.id }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✨ Teller shift close approved and locked in General Ledger.");
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Shift Close Approval Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const rejectCloseShiftMutation = useMutation({
        mutationFn: ({ sessionId, reason }: { sessionId: string; reason: string }) =>
            TellerAPI.rejectCloseSession(sessionId, { rejected_by: user?.id, reason }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("Shift close request rejected. Till returned to OPEN status for recount.");
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Close Rejection Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const postTxnMutation = useMutation({
        mutationFn: async (payload: {
            transaction_type: string;
            direction: "IN" | "OUT";
            amount: number;
            account_id?: string;
            reference_number: string;
            description?: string;
            fee_amount?: number;
            fees?: any[];
            fx_rate?: number;
            fx_amount?: number;
            fx_currency_code?: string;
            counter_pin?: string;
            denominations?: Record<string, number>;
            cheque_info?: {
                cheque_leaf_id?: string;
                account_id: string;
                leaf_number: string;
                payee_name: string;
            };
        }) => {
            const check = checkFinancialOperationAllowed("post teller cash transactions");
            if (!check.allowed) {
                setActionError({ title: "Financial Permission Required", message: check.message });
                throw new Error(check.message);
            }
            if (!isMyDrawer) {
                const msg = "Unauthorized: You are inspecting another staff member's till drawer. Transactions must be executed by the assigned cashier.";
                setActionError({ title: "Unauthorized Drawer Operation", message: msg });
                throw new Error(msg);
            }
            if (!currentSession || !activeDrawer) throw new Error("No active shift open for this drawer");
            if (payload.cheque_info) {
                await ChequesAPI.validateLeaf({
                    cheque_leaf_id: payload.cheque_info.cheque_leaf_id || undefined,
                    account_id: payload.cheque_info.account_id,
                    leaf_number: payload.cheque_info.leaf_number,
                });
            }
            const txn = await TellerAPI.postTransaction({
                session_id: currentSession.id,
                drawer_id: activeDrawer.id,
                reference_number: payload.reference_number,
                transaction_type: payload.transaction_type,
                direction: payload.direction,
                amount: payload.amount,
                currency_code: activeDrawer.currency_code,
                account_id: payload.account_id || undefined,
                client_id: selectedClientId || undefined,
                description: payload.description,
                fee_amount: payload.fee_amount,
                fees: payload.fees,
                fx_rate: payload.fx_rate,
                fx_amount: payload.fx_amount,
                fx_currency_code: payload.fx_currency_code,
                counter_pin: payload.counter_pin || counterPin || undefined,
                denominations: payload.denominations,
            });
            if (payload.cheque_info) {
                await ChequesAPI.encashLeaf({
                    cheque_leaf_id: payload.cheque_info.cheque_leaf_id || undefined,
                    account_id: payload.cheque_info.account_id,
                    leaf_number: payload.cheque_info.leaf_number,
                    payee_name: payload.cheque_info.payee_name || "Counter Cash / Self",
                    amount: payload.amount,
                    reference_number: payload.reference_number,
                });
            }
            return txn;
        },
        onSuccess: (createdTxn, variables) => {
            setActionError(null);
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["accounts"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            queryClient.invalidateQueries({ queryKey: ["glAccounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-accounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-summary"] });
            queryClient.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            queryClient.invalidateQueries({ queryKey: ["gl-ledger"] });
            queryClient.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            const feeAmt = createdTxn.fee_amount !== undefined && createdTxn.fee_amount !== null
                ? Number(createdTxn.fee_amount)
                : (variables.fee_amount ? Number(variables.fee_amount) : 0);
            setReceiptTxn({
                ...createdTxn,
                fee_amount: feeAmt,
                denominations: createdTxn.denominations || variables.denominations,
            });
            setShowReceiptModal(true);

            // Close verification modal and reset denomination counts
            setShowCashDenomModal(false);
            setPendingCashTxn(null);
            setModalDenomCounts({});

            // Check if transaction caused drawer to exceed max holding
            const postTxnBalance = drawerBalance + (createdTxn.direction === "IN" ? Number(createdTxn.amount) : -Number(createdTxn.amount));
            const maxHoldingLimit = activeDrawer?.max_balance ? Number(activeDrawer.max_balance) : null;
            if (maxHoldingLimit && maxHoldingLimit > 0 && postTxnBalance > maxHoldingLimit) {
                const excess = postTxnBalance - maxHoldingLimit;
                setActionError({
                    title: "⚠️ Till Holding Limit Exceeded — Cash Skim Prompt",
                    message: `This transaction brought physical cash to ${formatMoney(postTxnBalance)} ${activeDrawer?.currency_code}, which exceeds your maximum holding threshold of ${formatMoney(maxHoldingLimit)} ${activeDrawer?.currency_code} by ${formatMoney(excess)} ${activeDrawer?.currency_code}. Please perform a cash skim to the master vault safe.`,
                });
            }

            setDepositForm({ account_id: depositForm.account_id, amount: "", reference_number: "", description: "Cash Deposit at Teller Counter" });
            setWithdrawForm({
                account_id: withdrawForm.account_id,
                amount: "",
                reference_number: "",
                description: withdrawMethod === "CHEQUE" ? "Cheque Withdrawal at Teller Counter" : "Cash Withdrawal at Teller Counter",
            });
            setChequeLeafId("");
            setChequeLeafNumber("");
            setChequePayeeName("");
            queryClient.invalidateQueries({ queryKey: ["teller-cheque-books"] });
            queryClient.invalidateQueries({ queryKey: ["teller-cheque-leaves"] });
            setFxForm({
                client_name: "",
                client_id_number: "",
                from_currency: "USD",
                to_currency: targetPayoutCurrency,
                from_amount: "",
                fx_rate: fxForm.fx_rate,
                description: "Foreign Currency Counter Exchange",
            });
            fetchLiveRate("USD", targetPayoutCurrency);
        },
        onError: (err: any) => {
            setActionError({
                title: "Transaction Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const reverseTxnMutation = useMutation({
        mutationFn: (payload: { txnId: string; reason: string; supervisor_id?: string; counter_pin?: string }) =>
            TellerAPI.reverseTransaction(payload.txnId, {
                reason: payload.reason,
                reversed_by: user?.id,
                supervisor_id: payload.supervisor_id,
                counter_pin: payload.counter_pin || counterPin || undefined,
            }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Transaction reversed successfully. Customer account balance, till cash balance, and General Ledger updated.");
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["accounts"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            queryClient.invalidateQueries({ queryKey: ["glAccounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-accounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-summary"] });
            queryClient.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            queryClient.invalidateQueries({ queryKey: ["gl-ledger"] });
            queryClient.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalSupervisorNotes("");
            setSelectedSupervisorId("");
        },
        onError: (err: any) => {
            setActionError({
                title: "Transaction Reversal Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const requestReversalMutation = useMutation({
        mutationFn: (payload: { txnId: string; reason: string; supervisor_id?: string; counter_pin?: string }) =>
            TellerAPI.requestReversal(payload.txnId, {
                reason: payload.reason,
                supervisor_id: payload.supervisor_id,
                counter_pin: payload.counter_pin || counterPin || undefined,
            }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Reversal request submitted successfully. A supervisor notification has been dispatched for dual-control approval.");
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalSupervisorNotes("");
            setSelectedSupervisorId("");
        },
        onError: (err: any) => {
            setActionError({
                title: "Reversal Request Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const approveReversalMutation = useMutation({
        mutationFn: (payload: { txnId: string; notes?: string; counter_pin?: string }) =>
            TellerAPI.approveReversal(payload.txnId, {
                supervisor_notes: payload.notes,
                counter_pin: payload.counter_pin || counterPin || undefined,
            }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Transaction reversal approved & executed. Customer account balance, till drawer, and General Ledger successfully updated.");
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["accounts"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
            queryClient.invalidateQueries({ queryKey: ["glAccounts"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalSupervisorNotes("");
            setSelectedSupervisorId("");
        },
        onError: (err: any) => {
            setActionError({
                title: "Reversal Approval Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const rejectReversalMutation = useMutation({
        mutationFn: (payload: { txnId: string; reason: string }) =>
            TellerAPI.rejectReversal(payload.txnId, {
                reason: payload.reason,
            }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("Transaction reversal request has been rejected.");
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalSupervisorNotes("");
            setSelectedSupervisorId("");
        },
        onError: (err: any) => {
            setActionError({
                title: "Reversal Rejection Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    // Multi-Stage Vault Transfer Mutations (Request -> Approval -> Transfer)
    const requestVaultTransferMutation = useMutation({
        mutationFn: (payload: {
            vault_id: string;
            direction: "VAULT_TO_DRAWER" | "DRAWER_TO_VAULT";
            amount: number;
            transfer_number: string;
            reason?: string;
            counter_pin?: string;
        }) => {
            if (!activeDrawer) throw new Error("Drawer not selected");
            return TellerAPI.createVaultTransfer({
                vault_id: payload.vault_id,
                drawer_id: activeDrawer.id,
                session_id: currentSession?.id,
                transfer_number: payload.transfer_number,
                direction: payload.direction,
                amount: payload.amount,
                currency_code: activeDrawer.currency_code,
                reason: payload.reason,
                auto_execute: false,
                requested_by: user?.id,
                counter_pin: payload.counter_pin || counterPin || undefined,
            });
        },
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Vault transfer requested. Awaiting approval.");
            queryClient.invalidateQueries({ queryKey: ["vaultTransfers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerVaults"] });
            setShowVaultTransferModal(false);
            setVaultTransferForm({
                vault_id: vaults[0]?.id || "",
                direction: "VAULT_TO_DRAWER",
                amount: "",
                transfer_number: "",
                reason: "Till Cash Float Replenishment Request",
            });
        },
        onError: (err: any) => {
            setActionError({
                title: "Transfer Request Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const approveVaultTransferMutation = useMutation({
        mutationFn: ({ transferId, notes }: { transferId: string; notes?: string }) => {
            return TellerAPI.approveVaultTransfer(transferId, {
                approved_by: user?.id,
                notes,
            });
        },
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Vault transfer request approved. Ready for physical handover.");
            queryClient.invalidateQueries({ queryKey: ["vaultTransfers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerVaults"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Approval Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const rejectVaultTransferMutation = useMutation({
        mutationFn: ({ transferId, rejectionReason }: { transferId: string; rejectionReason: string }) => {
            return TellerAPI.rejectVaultTransfer(transferId, {
                rejected_by: user?.id,
                rejection_reason: rejectionReason,
            });
        },
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✅ Vault transfer request rejected.");
            queryClient.invalidateQueries({ queryKey: ["vaultTransfers"] });
            setShowRejectModal(false);
            setRejectTransferItem(null);
            setRejectReason("");
        },
        onError: (err: any) => {
            setActionError({
                title: "Rejection Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    const executeVaultTransferMutation = useMutation({
        mutationFn: ({ transferId, notes, denominations, counter_pin }: {
            transferId: string;
            notes?: string;
            denominations?: Record<string, number>;
            counter_pin?: string;
        }) => {
            return TellerAPI.executeVaultTransfer(transferId, {
                executed_by: user?.id,
                notes,
                denominations,
                counter_pin,
            });
        },
        onSuccess: () => {
            setActionError(null);
            setActionSuccess("✨ Physical cash transfer settled, notes/coins verified, and posted to General Ledger.");
            window.scrollTo({ top: 0, behavior: "smooth" });
            setShowTransferReceiptModal(false);
            setSelectedTransferForReceipt(null);
            setTransferDenomCounts({});
            queryClient.invalidateQueries({ queryKey: ["vaultTransfers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerDrawers"] });
            queryClient.invalidateQueries({ queryKey: ["tellerVaults"] });
            queryClient.invalidateQueries({ queryKey: ["tellerSessions"] });
            queryClient.invalidateQueries({ queryKey: ["glAccounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-accounts"] });
            queryClient.invalidateQueries({ queryKey: ["gl-summary"] });
            queryClient.invalidateQueries({ queryKey: ["gl-trial-balance"] });
            queryClient.invalidateQueries({ queryKey: ["gl-ledger"] });
            queryClient.invalidateQueries({ queryKey: ["gl-journal-entries"] });
            queryClient.invalidateQueries({ queryKey: ["my-till"] });
            queryClient.invalidateQueries({ queryKey: ["myTill"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Transfer Handover Execution Failed",
                message: extractErrorMessage(err),
            });
            window.scrollTo({ top: 0, behavior: "smooth" });
        },
    });

    const cancelVaultTransferMutation = useMutation({
        mutationFn: (transferId: string) => {
            return TellerAPI.cancelVaultTransfer(transferId, { user_id: user?.id });
        },
        onSuccess: () => {
            setActionError(null);
            queryClient.invalidateQueries({ queryKey: ["vaultTransfers"] });
        },
        onError: (err: any) => {
            setActionError({
                title: "Cancellation Failed",
                message: extractErrorMessage(err),
            });
        },
    });

    // ─────────────────────── HELPER DERIVED VALUES ───────────────────────
    const pendingRequestsCount = useMemo(() => vaultTransfers.filter(vt => vt.status === "REQUESTED" || vt.status === "PENDING").length, [vaultTransfers]);
    const approvedReadyCount = useMemo(() => vaultTransfers.filter(vt => vt.status === "APPROVED").length, [vaultTransfers]);

    // Dynamically filter workstation tabs based strictly on user RBAC permissions
    const availableTabs = useMemo(() => {
        const tabs: Array<{
            key: "DEPOSIT" | "WITHDRAWAL" | "FX" | "VAULT_TRANSFER" | "JOURNAL";
            label: string;
            badge: string;
            badgeColor?: string;
        }> = [];

        if (canDeposit) {
            tabs.push({ key: "DEPOSIT", label: "💰 Cash Deposit", badge: "Cash IN" });
        }
        if (canWithdraw) {
            tabs.push({ key: "WITHDRAWAL", label: "💸 Cash Withdrawal", badge: "Cash OUT" });
        }
        if (canFX) {
            tabs.push({ key: "FX", label: "💱 Foreign Currency FX", badge: "Counter Exchange" });
        }
        if (canVaultTransfer) {
            tabs.push({
                key: "VAULT_TRANSFER",
                label: "🏦 Vault Transfers",
                badge: pendingRequestsCount > 0 ? `⏳ ${pendingRequestsCount} Pending` : approvedReadyCount > 0 ? `🚀 ${approvedReadyCount} Ready` : `${vaultTransfers.length}`,
                badgeColor: pendingRequestsCount > 0 ? "bg-amber-100 text-amber-900 border border-amber-300 font-bold" : approvedReadyCount > 0 ? "bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold" : undefined,
            });
        }
        if (canViewJournal) {
            tabs.push({ key: "JOURNAL", label: "📜 Shift Journal", badge: `${transactions.length} Txns` });
        }
        return tabs;
    }, [canDeposit, canWithdraw, canFX, canVaultTransfer, canViewJournal, pendingRequestsCount, approvedReadyCount, vaultTransfers.length, transactions.length]);

    // Automatically align activeTab to the first accessible permitted tab
    React.useEffect(() => {
        if (availableTabs.length > 0 && !availableTabs.some((t) => t.key === activeTab)) {
            setActiveTab(availableTabs[0].key);
        }
    }, [availableTabs, activeTab]);

    // Active in-flight Cash Skim and Float Refill detection
    const pendingSkimTransfer = useMemo(() => {
        if (!activeDrawer) return null;
        return vaultTransfers.find(
            (vt) =>
                vt.drawer_id === activeDrawer.id &&
                vt.direction === "DRAWER_TO_VAULT" &&
                ["REQUESTED", "PENDING", "APPROVED"].includes(vt.status?.toUpperCase())
        ) || null;
    }, [vaultTransfers, activeDrawer]);

    const pendingRefillTransfer = useMemo(() => {
        if (!activeDrawer) return null;
        return vaultTransfers.find(
            (vt) =>
                vt.drawer_id === activeDrawer.id &&
                vt.direction === "VAULT_TO_DRAWER" &&
                ["REQUESTED", "PENDING", "APPROVED"].includes(vt.status?.toUpperCase())
        ) || null;
    }, [vaultTransfers, activeDrawer]);

    const filteredVaultTransfers = useMemo(() => {
        if (vaultFilter === "ALL") return vaultTransfers;
        if (vaultFilter === "REQUESTED") return vaultTransfers.filter((vt) => vt.status === "REQUESTED" || vt.status === "PENDING");
        if (vaultFilter === "APPROVED") return vaultTransfers.filter((vt) => vt.status === "APPROVED");
        if (vaultFilter === "COMPLETED") return vaultTransfers.filter((vt) => vt.status === "COMPLETED" || vt.status === "EXECUTED");
        if (vaultFilter === "REJECTED") return vaultTransfers.filter((vt) => vt.status === "REJECTED" || vt.status === "CANCELLED");
        return vaultTransfers;
    }, [vaultTransfers, vaultFilter]);

    const calculatedDenomTotal = useMemo(() => {
        let sum = 0;
        denominations.forEach((d) => {
            const qty = denomQuantities[d.id] || 0;
            sum += Number(d.denomination) * qty;
        });
        return sum;
    }, [denominations, denomQuantities]);

    const selectedDepositAcc = useMemo(() => accounts.find((a) => a.id === depositForm.account_id), [accounts, depositForm.account_id]);
    const selectedWithdrawAcc = useMemo(() => accounts.find((a) => a.id === withdrawForm.account_id), [accounts, withdrawForm.account_id]);
    const isWithdrawAccountNonCurrent = Boolean(
        selectedWithdrawAcc && !["CURRENT", "CHECKING"].includes((selectedWithdrawAcc.account_type_code || "").toUpperCase())
    );

    const withdrawAvailableBalance = Number(selectedWithdrawAcc?.balance?.available_balance ?? selectedWithdrawAcc?.balance?.current_balance ?? 0);
    const drawerBalance = Number(activeDrawer?.balance || 0);

    // Maximum Holding & Skim Calculations
    const maxHolding = activeDrawer?.max_balance ? Number(activeDrawer.max_balance) : null;
    const isExceedingHolding = maxHolding !== null && maxHolding > 0 && drawerBalance > maxHolding;
    const excessHoldingAmount = isExceedingHolding ? drawerBalance - maxHolding! : 0;

    const handleTriggerSkim = (amount?: number) => {
        if (pendingSkimTransfer) {
            setActionError({
                title: "Cash Skim Already Initiated",
                message: `A cash skim request (#${pendingSkimTransfer.transfer_number} for ${formatMoney(pendingSkimTransfer.amount)} ${activeDrawer?.currency_code}) is already initiated and currently '${pendingSkimTransfer.status}'. Multiple requests on an already initiated movement are blocked under CBS policy.`,
            });
            return;
        }
        const skimAmt = amount && amount > 0 ? amount : excessHoldingAmount > 0 ? excessHoldingAmount : drawerBalance;
        setVaultTransferForm({
            vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
            direction: "DRAWER_TO_VAULT",
            amount: skimAmt.toString(),
            transfer_number: generateRef("SKIM"),
            reason: `Excess Holding Limit Cash Skim (${formatMoney(skimAmt)} ${activeDrawer?.currency_code}) to Vault Safe`,
        });
        setShowVaultTransferModal(true);
    };

    const handleOpenTransferReceipt = (vt: VaultTransfer) => {
        // Dual-control enforcement: Maker cannot be Checker / Initiator cannot accept
        if (vt.direction === "DRAWER_TO_VAULT" && vt.requested_by && user?.id && vt.requested_by === user.id) {
            toast.error("Dual-Control Violation: You initiated this cash skim request. An independent supervisor must verify and accept the cash into vault safe.");
            return;
        }
        if (vt.direction === "VAULT_TO_DRAWER" && vt.approved_by && user?.id && vt.approved_by === user.id) {
            toast.error("Dual-Control Violation: You approved and handed over this cash float. The receiving cashier must count and confirm receipt into their drawer.");
            return;
        }
        setSelectedTransferForReceipt(vt);
        const initialCounts = calculateGreedyBreakdown(Number(vt.amount));
        setTransferDenomCounts(initialCounts);
        setShowTransferReceiptModal(true);
    };

    const depositAmt = parseFloat(depositForm.amount) || 0;
    const withdrawAmt = parseFloat(withdrawForm.amount) || 0;

    // 13. Universal Fee Tariff Definitions & Dynamic Withdrawal Fee Calculation
    const { data: feeDefinitions = [] } = useQuery({
        queryKey: ["fees", "definitions", selectedInstId],
        queryFn: () => feesApi.getDefinitions({ is_active: true }),
        enabled: !!selectedInstId,
    });

    const [waiveWithdrawFee, setWaiveWithdrawFee] = useState(false);
    const [waiveDepositFee, setWaiveDepositFee] = useState(false);

    // Helpers to strictly discriminate between deposit and withdrawal fee tariffs
    const isWithdrawalFee = (f: any) => {
        if (!f) return false;
        const code = (f.code || "").toUpperCase();
        const name = (f.name || "").toUpperCase();
        return (
            code.includes("WITHDRAW") ||
            code.includes("CASH_OUT") ||
            code === "WC" ||
            code.startsWith("WDL") ||
            name.includes("WITHDRAW") ||
            name.includes("RETRAIT") ||
            name.includes("CASH OUT")
        );
    };

    const isDepositFee = (f: any) => {
        if (!f || isWithdrawalFee(f)) return false;
        const code = (f.code || "").toUpperCase();
        const name = (f.name || "").toUpperCase();
        return (
            code.includes("DEPOSIT") ||
            code.includes("CASH_IN") ||
            code === "DC" ||
            code.startsWith("DEP") ||
            name.includes("DEPOSIT") ||
            name.includes("VERSEMENT") ||
            name.includes("CASH IN")
        );
    };

    const depositFeeDef = useMemo(() => {
        if (!selectedDepositAcc) return null;
        const curr = (selectedDepositAcc.currency_code || activeDrawer?.currency_code || "RWF").toUpperCase();
        // 1. Currency-matched active deposit fee tariff
        const currMatch = feeDefinitions.find(
            (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && isDepositFee(f)
        );
        if (currMatch) return currMatch;

        // 2. Any active deposit fee tariff
        const anyMatch = feeDefinitions.find(
            (f) => f.is_active && isDepositFee(f)
        );
        if (anyMatch) return anyMatch;

        // Never fall back to withdrawal or non-deposit fees; return null (deposit is free / zero-fee)
        return null;
    }, [feeDefinitions, selectedDepositAcc, activeDrawer]);

    const { data: calculatedDepositFee, isLoading: isCalculatingDepositFee } = useQuery({
        queryKey: ["fees", "calculate", depositFeeDef?.id, depositAmt, selectedDepositAcc?.currency_code],
        queryFn: async () => {
            if (depositAmt <= 0 || !depositFeeDef) return null;
            return feesApi.calculate({
                fee_definition_id: depositFeeDef.id,
                fee_definition_code: depositFeeDef.code,
                amount: depositAmt,
                currency_code: selectedDepositAcc?.currency_code || activeDrawer?.currency_code || "RWF",
                category_code: depositFeeDef.category_code || "TELLER_CASH",
            });
        },
        enabled: depositAmt > 0 && !!depositFeeDef,
    });

    const appliedDepositFeeAmount = (!waiveDepositFee && calculatedDepositFee && depositFeeDef)
        ? Math.max(0, Number(calculatedDepositFee.total_fee || 0))
        : 0;

    const withdrawFeeDef = useMemo(() => {
        if (!selectedWithdrawAcc) return null;
        const curr = (selectedWithdrawAcc.currency_code || activeDrawer?.currency_code || "RWF").toUpperCase();
        return (
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && isWithdrawalFee(f)
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && isWithdrawalFee(f)
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && f.category_code === "TELLER_CASH" && !isDepositFee(f)
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && (f.currency_code || "").toUpperCase() === curr && f.category_code === "TRANSACTION"
            ) ||
            feeDefinitions.find(
                (f) => f.is_active && f.category_code === "TRANSACTION"
            ) ||
            null
        );
    }, [feeDefinitions, selectedWithdrawAcc, activeDrawer]);

    const { data: calculatedWithdrawFee, isLoading: isCalculatingFee } = useQuery({
        queryKey: ["fees", "calculate", withdrawFeeDef?.id, withdrawAmt, selectedWithdrawAcc?.currency_code],
        queryFn: async () => {
            if (withdrawAmt <= 0 || !withdrawFeeDef) return null;
            return feesApi.calculate({
                fee_definition_id: withdrawFeeDef.id,
                fee_definition_code: withdrawFeeDef.code || "WITHDRAWAL_COUNTER_RWF",
                amount: withdrawAmt,
                currency_code: selectedWithdrawAcc?.currency_code || activeDrawer?.currency_code || "RWF",
                category_code: withdrawFeeDef.category_code || "TELLER_CASH",
            });
        },
        enabled: withdrawAmt > 0 && !!withdrawFeeDef,
    });

    const appliedWithdrawFeeAmount = (!waiveWithdrawFee && calculatedWithdrawFee) ? Number(calculatedWithdrawFee.total_fee) : 0;
    const totalWithdrawAccountDebit = withdrawAmt + appliedWithdrawFeeAmount;

    // Loan Repayment Withdrawal Eligibility Real-time Pre-check
    const { data: withdrawalEligibility, isFetching: checkingEligibility } = useQuery({
        queryKey: ["withdrawal-eligibility", withdrawForm.account_id, withdrawAmt],
        queryFn: () => AccountAPI.checkWithdrawalEligibility(withdrawForm.account_id, withdrawAmt),
        enabled: !!withdrawForm.account_id && activeTab === "WITHDRAWAL",
        staleTime: 5_000,
    });

    const { data: accountActiveChequeBooks = [] } = useQuery<ChequeBook[]>({
        queryKey: ["teller-cheque-books", withdrawForm.account_id],
        queryFn: () => ChequesAPI.listBooks({ account_id: withdrawForm.account_id, status: "ACTIVE" }),
        enabled: !!withdrawForm.account_id && activeTab === "WITHDRAWAL" && withdrawMethod === "CHEQUE",
    });

    const { data: accountUnusedChequeLeaves = [] } = useQuery<ChequeLeaf[]>({
        queryKey: ["teller-cheque-leaves", withdrawForm.account_id],
        queryFn: () => ChequesAPI.listLeaves({ account_id: withdrawForm.account_id, status: "UNUSED" }),
        enabled: !!withdrawForm.account_id && activeTab === "WITHDRAWAL" && withdrawMethod === "CHEQUE",
    });

    const eligibleChequeLeaves = useMemo(() => {
        const activeBookIds = new Set(accountActiveChequeBooks.map((b) => b.id));
        return accountUnusedChequeLeaves.filter((l) => activeBookIds.has(l.cheque_book_id));
    }, [accountActiveChequeBooks, accountUnusedChequeLeaves]);

    const fxFromAmt = parseFloat(fxForm.from_amount) || 0;
    const fxRate = parseFloat(fxForm.fx_rate) || 0;
    const fxCalculatedOut = fxFromAmt * fxRate;

    const generateRef = (prefix: string) => `${prefix}-${Date.now().toString().slice(-6)}`;

    // Drawer Refill Precondition Check (VAULT_TO_DRAWER)
    const drawerRefills = useMemo(() => {
        return (vaultTransfers || []).filter(
            (t) => t.drawer_id === activeDrawer?.id && t.direction === "VAULT_TO_DRAWER"
        );
    }, [vaultTransfers, activeDrawer?.id]);

    const latestRefill = drawerRefills[0];
    const hasApprovedRefill = latestRefill && (latestRefill.status === "APPROVED" || latestRefill.status === "COMPLETED");
    const hasPendingRefill = latestRefill && (latestRefill.status === "REQUESTED" || latestRefill.status === "PENDING");

    const handleOpenShiftClick = () => {
        if (!hasApprovedRefill) {
            if (hasPendingRefill) {
                setActionError({
                    title: "Till Refill Pending Approval",
                    message: `Till refill #${latestRefill.transfer_number} for ${formatMoney(latestRefill.amount)} ${activeDrawer?.currency_code} is still pending supervisor authorization. You must have your till refilled and approved before requesting shift opening.`,
                });
            } else {
                setActionError({
                    title: "Till Refill Required",
                    message: "Before requesting shift opening, you must first request a till refill (Vault-to-Till cash float transfer) from the branch vault custodian and have it approved.",
                });
                setVaultTransferForm({
                    vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
                    direction: "VAULT_TO_DRAWER",
                    amount: "",
                    transfer_number: generateRef("VR"),
                    reason: "Till Initial Cash Float Refill",
                });
                setShowVaultTransferModal(true);
            }
            return;
        }

        setOpenShiftForm({
            session_number: `SESS-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${(sessions.length + 1).toString().padStart(3, "0")}`,
            opening_balance: Number(activeDrawer?.balance || latestRefill?.amount || 0),
            notes: `Opening shift with approved vault float refill #${latestRefill?.transfer_number || ""}`.trim(),
        });
        setDenomQuantities({});
        setShowOpenShiftModal(true);
    };

    const handleCloseShiftClick = () => {
        const expected = currentSession
            ? Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out)
            : drawerBalance;

        if (drawerBalance > 0 || expected > 0) {
            setActionError({
                title: "Till Balance Remaining — Vault Transfer Required",
                message: `Till drawer '${activeDrawer?.name}' currently holds ${formatMoney(drawerBalance)} ${activeDrawer?.currency_code}. Shift cannot be closed while the till still has balance. Please repatriate all cash back to the branch vault safe first.`,
            });
            setVaultTransferForm({
                vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
                direction: "DRAWER_TO_VAULT",
                amount: drawerBalance > 0 ? drawerBalance.toString() : expected.toString(),
                transfer_number: generateRef("VS"),
                reason: "End-of-Shift Cash Return to Vault Safe",
            });
            setShowVaultTransferModal(true);
            return;
        }

        setCloseShiftForm({
            counted_balance: 0,
            notes: "End-of-shift cash drawer balancing and lock (Zero Balance)",
        });
        setDenomQuantities({});
        setShowCloseShiftModal(true);
    };

    return (
        <div className="p-3 sm:p-5 lg:p-6 w-full max-w-[1600px] mx-auto space-y-5">
            {/* ═══════════════════ REAL-TIME ERROR & SUCCESS FEEDBACK BANNER ═══════════════════ */}
            {actionError && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start justify-between shadow-md animate-fade-in">
                    <div className="flex items-start gap-3">
                        <span className="text-2xl flex-shrink-0">⚠️</span>
                        <div className="space-y-0.5">
                            <h4 className="text-sm font-black text-rose-900 tracking-tight">
                                {actionError.title || "Operation Failed"}
                            </h4>
                            <p className="text-xs text-rose-700 font-medium whitespace-pre-wrap leading-relaxed">
                                {actionError.message}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="p-1.5 rounded-lg hover:bg-rose-100 text-rose-500 hover:text-rose-900 transition flex-shrink-0 cursor-pointer"
                        title="Dismiss notification"
                    >
                        ✕
                    </button>
                </div>
            )}

            {actionSuccess && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start justify-between shadow-sm animate-fade-in">
                    <div className="flex items-center gap-3">
                        <span className="text-xl flex-shrink-0">✨</span>
                        <p className="text-xs font-bold text-emerald-900">{actionSuccess}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActionSuccess(null)}
                        className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-600 hover:text-emerald-900 transition flex-shrink-0 cursor-pointer"
                        title="Dismiss notification"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* ═══════════════════ TOP HEADER & CONTEXT BAR ═══════════════════ */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="text-2xl">🏧</span>
                        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">Teller Workstation & Cash Counter</h1>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Client verification, cash deposits, withdrawals, FX exchange, and till balancing.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                    <div className="w-48">
                        <Select
                            value={selectedBranchId}
                            onChange={(e) => {
                                setSelectedBranchId(e.target.value);
                                setSelectedDrawerId("");
                            }}
                            className="text-xs py-1.5 font-medium"
                        >
                            {branches.map((b) => (
                                <option key={b.id} value={b.id}>
                                    🏢 {b.name} ({b.code})
                                </option>
                            ))}
                            {branches.length === 0 && <option value="">No Branches</option>}
                        </Select>
                    </div>

                    {!canViewOtherVaults ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs font-bold shadow-xs">
                            <span className="text-sm">🔒</span>
                            <div className="flex flex-col">
                                <span className="text-[10px] text-indigo-500 font-medium uppercase tracking-wider">Your Assigned Till</span>
                                <span className="truncate max-w-[170px]">{activeDrawer ? `${activeDrawer.name} (${activeDrawer.code})` : "My Till Drawer"}</span>
                            </div>
                        </div>
                    ) : (
                        <div className="w-56">
                            <Select
                                value={selectedDrawerId}
                                onChange={(e) => setSelectedDrawerId(e.target.value)}
                                className="text-xs py-1.5 font-bold text-indigo-900 bg-indigo-50/50 border-indigo-200"
                            >
                                {drawers.map((d) => (
                                    <option key={d.id} value={d.id}>
                                        {d.name} ({d.code}) — {d.currency_code}
                                    </option>
                                ))}
                                {drawers.length === 0 && <option value="">No Till Drawers Found</option>}
                            </Select>
                        </div>
                    )}

                    {isMyDrawer && activeDrawer && Boolean(activeDrawer.has_pin && activeDrawer.is_pin_required) && !isDeskLocked && (
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={handleLockDesk}
                            className="text-xs py-1.5 px-3 bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 font-bold border border-slate-300 hover:border-rose-200 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                            title="Lock teller desk workstation"
                        >
                            <span>🔒</span>
                            <span>Lock Desk</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="opening shifts, accepting deposits, paying withdrawals, or requesting cash transfers" />

            {/* ═══════════════════ COUNTER WORKSTATION ACCESS GATE / PIN LOCK SCREEN ═══════════════════ */}
            {isDeskLocked && activeDrawer ? (
                <div className="flex flex-col items-center justify-center py-10 px-4 animate-fade-in">
                    <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden relative">
                        <div className="h-2.5 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-800" />

                        <div className="p-8 space-y-6">
                            <div className="text-center space-y-2">
                                <div className="w-16 h-16 bg-gradient-to-tr from-indigo-600 to-violet-600 text-white rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-indigo-200 text-2xl animate-pulse">
                                    🔐
                                </div>
                                <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                                    Counter Workstation Locked
                                </h2>
                                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                                    Please enter your Counter Authorization PIN or Password to unlock this till desk and perform cash operations.
                                </p>
                            </div>

                            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Target Cash Till</span>
                                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                        <span>🏧</span>
                                        <span>{activeDrawer.name} ({activeDrawer.code})</span>
                                    </div>
                                    {activeDrawer.assigned_user_id && (
                                        <div className="text-[11px] text-slate-500">
                                            Cashier: <strong className="text-slate-700">{staffUserMap.get(activeDrawer.assigned_user_id)?.employee_name || staffUserMap.get(activeDrawer.assigned_user_id)?.username || "Assigned"}</strong>
                                        </div>
                                    )}
                                </div>
                                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-extrabold">
                                    {activeDrawer.currency_code}
                                </span>
                            </div>

                            {deskUnlockError && (
                                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                                    <span className="text-base flex-shrink-0">⚠️</span>
                                    <span>{deskUnlockError}</span>
                                </div>
                            )}

                            <form onSubmit={handleUnlockDesk} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                                        <span>Authorization PIN / Password</span>
                                        <button
                                            type="button"
                                            onClick={() => setShowDeskUnlockPassword((prev) => !prev)}
                                            className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                                        >
                                            {showDeskUnlockPassword ? "Hide" : "Show"}
                                        </button>
                                    </label>
                                    <input
                                        type={showDeskUnlockPassword ? "text" : "password"}
                                        autoFocus
                                        value={deskUnlockPin}
                                        onChange={(e) => {
                                            setDeskUnlockPin(e.target.value);
                                            if (deskUnlockError) setDeskUnlockError("");
                                        }}
                                        placeholder="Enter PIN / Password"
                                        className="w-full px-4 py-3 text-center tracking-widest text-lg font-mono font-black rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-slate-50/50 transition"
                                    />
                                </div>

                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={!deskUnlockPin.trim() || isVerifyingDeskUnlock}
                                    className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-black text-sm shadow-md rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    {isVerifyingDeskUnlock ? (
                                        <>
                                            <span className="animate-spin text-sm">⌛</span>
                                            <span>Verifying Authorization...</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>Unlock Workstation</span>
                                            <span>🔓</span>
                                        </>
                                    )}
                                </Button>
                            </form>

                            {/* <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                                <span>Secured by CBS Cash Guard</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setPinForm({
                                            current_pin: "",
                                            new_pin: "",
                                            confirm_pin: "",
                                            enable_pin_auth: true,
                                        });
                                        setPinError("");
                                        setShowPinModal(true);
                                    }}
                                    className="text-indigo-600 hover:underline font-semibold cursor-pointer"
                                >
                                    Configure PIN ⚙️
                                </button>
                            </div> */}
                        </div>
                    </div>
                </div>
            ) : (
                <>

                    {/* ═══════════════════ TILL HOLDING LIMIT EXCEEDED / SKIM ALERT BANNER ═══════════════════ */}
                    {isExceedingHolding && (
                        <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-600 via-rose-600 to-rose-700 text-white shadow-lg border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-in">
                            <div className="flex items-start gap-3.5">
                                <span className="text-3xl flex-shrink-0 animate-bounce">🚨</span>
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="px-2 py-0.5 rounded-md bg-white/20 text-white text-[10px] font-black uppercase tracking-wider">
                                            Holding Limit Exceeded
                                        </span>
                                        <h4 className="text-sm font-black tracking-tight">
                                            Cash Skim Required: Till exceeds maximum threshold
                                        </h4>
                                    </div>
                                    <p className="text-xs text-amber-100 font-medium leading-relaxed">
                                        Till <strong>{activeDrawer?.name}</strong> holds <strong>{formatMoney(drawerBalance)} {activeDrawer?.currency_code}</strong>, exceeding maximum limit (<strong>{formatMoney(maxHolding)} {activeDrawer?.currency_code}</strong>) by <strong className="underline text-white font-extrabold">{formatMoney(excessHoldingAmount)} {activeDrawer?.currency_code}</strong>. Under CBS policy, please skim surplus cash to the master vault.
                                    </p>
                                </div>
                            </div>
                            {canVaultTransfer && (
                                <div className="flex items-center gap-2 flex-shrink-0">
                                    <Button
                                        variant="primary"
                                        disabled={Boolean(pendingSkimTransfer) || requestVaultTransferMutation.isPending}
                                        onClick={() => handleTriggerSkim(excessHoldingAmount)}
                                        className={
                                            pendingSkimTransfer
                                                ? "bg-amber-100 text-amber-900 font-bold text-xs shadow-none border border-amber-300 py-2 px-3.5 whitespace-nowrap cursor-not-allowed opacity-90"
                                                : "bg-white hover:bg-amber-50 text-rose-900 font-black text-xs shadow-md border border-white py-2 px-3.5 whitespace-nowrap"
                                        }
                                        title={
                                            pendingSkimTransfer
                                                ? `Cash Skim #${pendingSkimTransfer.transfer_number} (${formatMoney(pendingSkimTransfer.amount)} ${activeDrawer?.currency_code}) is already initiated (${pendingSkimTransfer.status}). Multiple requests are blocked.`
                                                : `Skim excess holding (${formatMoney(excessHoldingAmount)} ${activeDrawer?.currency_code}) to vault`
                                        }
                                    >
                                        {pendingSkimTransfer
                                            ? `⏳ Skim Pending (#${pendingSkimTransfer.transfer_number})`
                                            : `⚡ Skim Excess (${formatMoney(excessHoldingAmount)} ${activeDrawer?.currency_code})`}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══════════════════ HERO TILL & ACTIVE SHIFT STATUS ═══════════════════ */}
                    {activeDrawer && (
                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                            {/* Drawer Till Card (5 cols) */}
                            <div className="xl:col-span-5 min-w-0 bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 text-white p-4 sm:p-5 rounded-2xl shadow-lg border border-slate-700/60 relative overflow-hidden flex flex-col justify-between space-y-4">
                                <div className="relative z-10 space-y-3.5">
                                    {/* Top row: Till Code and Shift Status Badge */}
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 uppercase tracking-wider shadow-inner">
                                                Till #{activeDrawer.code}
                                            </span>
                                            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-white/10 text-slate-200 border border-white/10">
                                                {activeDrawer.currency_code}
                                            </span>
                                        </div>
                                        <span
                                            className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold shadow-xs ${currentSession?.status === "OPEN"
                                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse"
                                                : pendingOpenSession
                                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse"
                                                    : pendingCloseSession
                                                        ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 animate-pulse"
                                                        : "bg-slate-700/50 text-slate-300 border border-slate-600/40"
                                                }`}
                                        >
                                            {currentSession?.status === "OPEN"
                                                ? "🟢 SHIFT ACTIVE"
                                                : pendingOpenSession
                                                    ? "⏳ OPEN APPROVAL PENDING"
                                                    : pendingCloseSession
                                                        ? "⏳ CLOSE APPROVAL PENDING"
                                                        : "⚪ DRAWER CLOSED"}
                                        </span>
                                    </div>

                                    {/* Assigned Teller, Vault & Counter PIN Badges */}
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {activeDrawer.assigned_user_id ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 text-[11px] font-medium">
                                                <span>👤</span>
                                                <span>
                                                    Teller: <strong>{staffUserMap.get(activeDrawer.assigned_user_id)?.employee_name || staffUserMap.get(activeDrawer.assigned_user_id)?.username || "Assigned"}</strong>
                                                    {activeDrawer.assigned_user_id === user?.id && " (You)"}
                                                </span>
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-950/60 text-amber-300 border border-amber-500/40 text-[11px] font-medium">
                                                <span>⚠️</span>
                                                <span>Unassigned Till</span>
                                            </span>
                                        )}

                                        {activeDrawer.vault_id && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950/60 text-indigo-300 border border-indigo-500/40 text-[11px]">
                                                <span>🏦</span>
                                                <span>Vault: {vaults.find((v) => v.id === activeDrawer.vault_id)?.name || "Master Vault"}</span>
                                            </span>
                                        )}

                                        {isMyDrawer && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPinForm({
                                                        current_pin: "",
                                                        new_pin: "",
                                                        confirm_pin: "",
                                                        enable_pin_auth: activeDrawer?.is_pin_required ?? true,
                                                    });
                                                    setPinError("");
                                                    setShowPinModal(true);
                                                }}
                                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold transition border cursor-pointer ${activeDrawer.is_pin_required && activeDrawer.has_pin
                                                    ? "bg-violet-950/70 text-violet-300 border-violet-500/50 hover:bg-violet-900/80"
                                                    : activeDrawer.has_pin
                                                        ? "bg-slate-800/80 text-slate-300 border-slate-600/60 hover:bg-slate-700"
                                                        : "bg-amber-950/60 text-amber-300 border-amber-500/50 hover:bg-amber-900/80"
                                                    }`}
                                                title="Configure Counter Transaction Authorization Password / PIN"
                                            >
                                                <span>{activeDrawer.is_pin_required && activeDrawer.has_pin ? "🔐" : activeDrawer.has_pin ? "🔓" : "⚠️"}</span>
                                                <span>{activeDrawer.is_pin_required && activeDrawer.has_pin ? "PIN Active" : activeDrawer.has_pin ? "PIN Disabled" : "Set PIN"}</span>
                                                <span className="text-[10px] opacity-75 underline ml-0.5">⚙️</span>
                                            </button>
                                        )}
                                    </div>

                                    {/* Physical Cash Display */}
                                    <div className="p-3.5 bg-slate-950/50 rounded-xl border border-slate-700/50">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                                Current Till Physical Cash
                                            </span>
                                            {isExceedingHolding && (
                                                <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white animate-pulse">
                                                    ⚠️ EXCEEDS MAX
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-3xl font-black text-white tracking-tight mt-1">
                                            {formatMoney(drawerBalance)} <span className="text-base font-semibold text-slate-400">{activeDrawer.currency_code}</span>
                                        </div>
                                    </div>

                                    {/* Pending Open Approval Supervisor Banner */}
                                    {pendingOpenSession && (
                                        <div className="p-3 bg-amber-950/80 border border-amber-500/50 rounded-xl text-amber-200 text-xs space-y-2 animate-fade-in">
                                            <div>
                                                <strong className="block font-bold text-amber-100 text-xs">⚡ Shift Opening Pending Approval</strong>
                                                <p className="text-[11px] text-amber-300/90 mt-0.5">
                                                    Session #{pendingOpenSession.session_number} • Starting Float: <strong>{formatMoney(pendingOpenSession.opening_balance)} {pendingOpenSession.currency_code}</strong>
                                                </p>
                                            </div>
                                            {pendingOpenSession.teller_user_id === user?.id || pendingOpenSession.opened_by === user?.id ? (
                                                <div className="p-2 bg-amber-900/60 rounded-lg border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-1.5">
                                                    <span>🔒</span>
                                                    <span><strong>Dual-Control Enforced:</strong> Supervisor verification required.</span>
                                                </div>
                                            ) : canApproveShift && (
                                                <div className="flex items-center gap-2 pt-1 border-t border-amber-500/30">
                                                    <Button
                                                        size="sm"
                                                        variant="primary"
                                                        disabled={approveOpenShiftMutation.isPending}
                                                        onClick={() => approveOpenShiftMutation.mutate(pendingOpenSession.id)}
                                                        className="bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs py-1 flex-1"
                                                    >
                                                        {approveOpenShiftMutation.isPending ? "Approving..." : "✅ Approve Shift Open"}
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="danger"
                                                        disabled={rejectOpenShiftMutation.isPending}
                                                        onClick={() => {
                                                            const reason = prompt("Enter reason for rejecting shift opening request:");
                                                            if (reason) rejectOpenShiftMutation.mutate({ sessionId: pendingOpenSession.id, reason });
                                                        }}
                                                        className="text-xs py-1 font-bold"
                                                    >
                                                        ❌ Reject
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Pending Close Approval Supervisor Banner */}
                                    {pendingCloseSession && (
                                        <div className="p-3 bg-indigo-950/80 border border-indigo-400/50 rounded-xl text-indigo-200 text-xs space-y-2 animate-fade-in">
                                            <div>
                                                <strong className="block font-bold text-indigo-100 text-xs">🔒 Shift Close & Cash Count Pending Verification</strong>
                                                <div className="text-[11px] text-indigo-300 mt-0.5 flex flex-wrap gap-x-3">
                                                    <span>Counted: <strong>{formatMoney(pendingCloseSession.counted_balance)} {pendingCloseSession.currency_code}</strong></span>
                                                    <span>Expected: <strong>{formatMoney(pendingCloseSession.closing_balance)}</strong></span>
                                                    <span className={Number(pendingCloseSession.overage_shortage) !== 0 ? "text-amber-300 font-bold" : "text-emerald-300"}>
                                                        Variance: {formatMoney(pendingCloseSession.overage_shortage)}
                                                    </span>
                                                </div>
                                            </div>
                                            {pendingCloseSession.teller_user_id === user?.id || pendingCloseSession.closed_by === user?.id || pendingCloseSession.opened_by === user?.id ? (
                                                <div className="p-2 bg-indigo-900/60 rounded-lg border border-indigo-400/30 text-[11px] text-indigo-200 flex items-center gap-1.5">
                                                    <span>🔒</span>
                                                    <span><strong>Dual-Control Enforced:</strong> Supervisor sign-off required.</span>
                                                </div>
                                            ) : canApproveShift && (
                                                <div className="flex items-center gap-2 pt-1 border-t border-indigo-500/30">
                                                    <Button
                                                        size="sm"
                                                        variant="primary"
                                                        disabled={approveCloseShiftMutation.isPending}
                                                        onClick={() => approveCloseShiftMutation.mutate(pendingCloseSession.id)}
                                                        className="bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs py-1 flex-1"
                                                    >
                                                        {approveCloseShiftMutation.isPending ? "Approving..." : "✅ Approve & Lock Shift"}
                                                    </Button>
                                                    <Button
                                                        size="sm"
                                                        variant="danger"
                                                        disabled={rejectCloseShiftMutation.isPending}
                                                        onClick={() => {
                                                            const reason = prompt("Enter reason for rejecting shift close:");
                                                            if (reason) rejectCloseShiftMutation.mutate({ sessionId: pendingCloseSession.id, reason });
                                                        }}
                                                        className="text-xs py-1 font-bold"
                                                    >
                                                        ↩️ Reject
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Compact Specs & Dedicated COA */}
                                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-950/40 border border-slate-700/50 text-[11px]">
                                        <div>
                                            <span className="text-[10px] text-slate-400 block font-semibold">Min Float / Max Hold</span>
                                            <span className="font-bold text-slate-200">
                                                {formatMoney(activeDrawer.min_balance)} / {activeDrawer.max_balance ? formatMoney(activeDrawer.max_balance) : "No Limit"}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] text-amber-300 block font-semibold">📖 Till COA Account</span>
                                            <span className="font-mono font-bold text-white truncate block" title={drawerCoa?.name || `Cash in Till - ${activeDrawer.name}`}>
                                                {drawerCoa?.code || `1010-${activeDrawer.code}`}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Float Refill Precondition Status */}
                                    {hasApprovedRefill ? (
                                        <div className="p-2 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-[11px] text-emerald-300 flex items-center gap-2">
                                            <span>✅</span>
                                            <span className="truncate">
                                                Refill #{latestRefill.transfer_number} • <strong>{formatMoney(latestRefill.amount)} {activeDrawer.currency_code}</strong> (Ready)
                                            </span>
                                        </div>
                                    ) : hasPendingRefill ? (
                                        <div className="p-2 bg-amber-950/60 border border-amber-500/40 rounded-xl text-[11px] text-amber-300 flex items-center gap-2">
                                            <span>⏳</span>
                                            <span className="truncate">
                                                Refill #{latestRefill.transfer_number} ({formatMoney(latestRefill.amount)} {activeDrawer.currency_code}) awaits approval
                                            </span>
                                        </div>
                                    ) : null}
                                </div>

                                {/* Action Buttons Toolbar */}
                                {isMyDrawer ? (
                                    <div className="relative z-10 pt-2 space-y-2">
                                        <div className="flex gap-2">
                                            {currentSession?.status === "OPEN" ? (
                                                canCloseShift ? (
                                                    <Button
                                                        variant="danger"
                                                        size="sm"
                                                        onClick={handleCloseShiftClick}
                                                        className="flex-1 font-black shadow-md py-2 text-xs flex items-center justify-center gap-1.5"
                                                    >
                                                        <span>🔒</span>
                                                        <span>End Shift & Reconcile</span>
                                                    </Button>
                                                ) : null
                                            ) : pendingOpenSession ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled
                                                    className="flex-1 font-bold bg-amber-500/20 text-amber-200 border-amber-400/40 text-xs py-2"
                                                >
                                                    ⏳ Opening Approval Pending
                                                </Button>
                                            ) : pendingCloseSession ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled
                                                    className="flex-1 font-bold bg-indigo-500/20 text-indigo-200 border-indigo-400/40 text-xs py-2"
                                                >
                                                    ⏳ Closing Approval Pending
                                                </Button>
                                            ) : canOpenShift ? (
                                                <Button
                                                    variant="primary"
                                                    size="sm"
                                                    onClick={handleOpenShiftClick}
                                                    className="flex-1 font-black bg-emerald-600 hover:bg-emerald-700 shadow-md py-2 text-xs flex items-center justify-center gap-1.5 text-white"
                                                >
                                                    <span>🔑</span>
                                                    <span>Request Shift Open</span>
                                                </Button>
                                            ) : null}
                                        </div>

                                        <div className={`grid ${canVaultTransfer ? "grid-cols-3" : "grid-cols-1"} gap-2`}>
                                            {canVaultTransfer && (
                                                <>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => {
                                                            setVaultTransferForm({
                                                                vault_id: activeDrawer.vault_id || vaults[0]?.id || "",
                                                                direction: "VAULT_TO_DRAWER",
                                                                amount: "",
                                                                transfer_number: generateRef("VR"),
                                                                reason: "Till Cash Float Replenishment Request",
                                                            });
                                                            setShowVaultTransferModal(true);
                                                        }}
                                                        className="bg-indigo-600/70 hover:bg-indigo-600 text-white border-indigo-400/40 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                        title="Request cash float refill from Branch Master Vault"
                                                    >
                                                        <span>⚡</span>
                                                        <span>Refill</span>
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => {
                                                            setVaultTransferForm({
                                                                vault_id: activeDrawer.vault_id || vaults[0]?.id || "",
                                                                direction: "DRAWER_TO_VAULT",
                                                                amount: "",
                                                                transfer_number: generateRef("VS"),
                                                                reason: "Surplus Till Cash Skim to Vault",
                                                            });
                                                            setShowVaultTransferModal(true);
                                                        }}
                                                        className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                        title="Transfer surplus cash back to Master Vault"
                                                    >
                                                        <span>📤</span>
                                                        <span>Skim</span>
                                                    </Button>
                                                </>
                                            )}
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => {
                                                    setDenomQuantities({});
                                                    setShowDenomCalcModal(true);
                                                }}
                                                className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                title="Physical Bill & Coin Counter"
                                            >
                                                <span>💵</span>
                                                <span>Calc</span>
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="relative z-10 pt-2">
                                        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-700/60 text-xs text-slate-300 flex items-center justify-between gap-2 shadow-inner">
                                            <div className="flex items-center gap-2">
                                                <span className="text-amber-400 text-base">🛡️</span>
                                                <div>
                                                    <span className="font-semibold text-white block text-xs">
                                                        Supervision Mode — {activeDrawer.name}
                                                    </span>
                                                    <span className="text-[10px] text-slate-400 block">
                                                        Cashier: <strong className="text-slate-200">{staffUserMap.get(activeDrawer.assigned_user_id || "")?.full_name || "Another Staff Teller"}</strong>
                                                    </span>
                                                </div>
                                            </div>
                                            <span className="text-[10px] font-bold px-2 py-1 rounded bg-indigo-950 text-indigo-300 border border-indigo-500/30">
                                                Supervisor
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Active Shift Analytics Banner (7 cols) */}
                            <div className="xl:col-span-7 min-w-0 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-4">
                                {/* Header Row */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 text-sm font-black shadow-2xs flex-shrink-0">
                                            📊
                                        </div>
                                        <div className="min-w-0">
                                            <span className="font-extrabold text-sm text-slate-900 block leading-tight truncate">
                                                {currentSession ? `Shift Session: ${currentSession.session_number}` : "No Active Working Shift"}
                                            </span>
                                            {currentSession ? (
                                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                                    <span className="inline-flex items-center gap-1 font-mono font-medium text-indigo-700 whitespace-nowrap">
                                                        <span>⏰ Opened:</span>
                                                        <strong>{new Date(currentSession.opened_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
                                                    </span>
                                                    <span>•</span>
                                                    <span className="text-emerald-700 font-semibold whitespace-nowrap">Active Realtime Sync</span>
                                                </div>
                                            ) : (
                                                <span className="text-[11px] text-slate-500">Till counter is locked until shift opening</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex-shrink-0">
                                        <span>👤 Cashier:</span>
                                        <strong className="text-slate-900 font-bold">{user?.username || "Active Teller"}</strong>
                                    </div>
                                </div>

                                {currentSession ? (
                                    <>
                                        {/* Real-Time Mathematical Ledger Reconciliation Strip */}
                                        <div className="p-3.5 rounded-xl bg-gradient-to-r from-slate-50 via-indigo-50/30 to-slate-50 border border-slate-200/80 space-y-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1 flex-shrink-0">
                                                    <span>📐</span>
                                                    <span>Live Till Position Ledger Formula</span>
                                                </span>
                                                {Number(drawerBalance) === Number(Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out)) ? (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-300/60 flex-shrink-0">
                                                        <span>✅</span>
                                                        <span>In Perfect Balance (0.00 Variance)</span>
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold border border-amber-300/60 flex-shrink-0">
                                                        <span>⚠️</span>
                                                        <span>Variance: {formatMoney(Number(drawerBalance) - (Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out)))} {currentSession.currency_code}</span>
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-700 font-medium">
                                                <span className="px-2 py-1 rounded-md bg-white border border-slate-200 shadow-2xs whitespace-nowrap">
                                                    Float: <strong>{formatMoney(currentSession.opening_balance)}</strong>
                                                </span>
                                                <span className="text-emerald-600 font-bold text-sm">+</span>
                                                <span className="px-2 py-1 rounded-md bg-emerald-50/80 border border-emerald-200 text-emerald-800 shadow-2xs whitespace-nowrap">
                                                    In: <strong>{formatMoney(currentSession.total_cash_in)}</strong>
                                                </span>
                                                <span className="text-rose-600 font-bold text-sm">−</span>
                                                <span className="px-2 py-1 rounded-md bg-rose-50/80 border border-rose-200 text-rose-800 shadow-2xs whitespace-nowrap">
                                                    Out: <strong>{formatMoney(currentSession.total_cash_out)}</strong>
                                                </span>
                                                <span className="text-slate-400 font-bold text-sm">=</span>
                                                <span className="px-2.5 py-1 rounded-md bg-indigo-900 text-white font-black shadow-xs whitespace-nowrap">
                                                    Net: {formatMoney(Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out))} {currentSession.currency_code}
                                                </span>
                                            </div>
                                        </div>

                                        {/* 4 KPI Metric Cards */}
                                        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                                            <div className="p-3 bg-slate-50 hover:bg-slate-100/70 transition rounded-xl border border-slate-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-slate-500 text-[11px] gap-1">
                                                    <span className="truncate">Opening Float</span>
                                                    <span className="flex-shrink-0">💼</span>
                                                </div>
                                                <span className="font-black text-slate-900 text-sm block mt-1 truncate">
                                                    {formatMoney(currentSession.opening_balance)} <span className="text-[10px] font-normal text-slate-500">{currentSession.currency_code}</span>
                                                </span>
                                                <span className="text-[10px] text-slate-400 block mt-0.5 truncate">Starting baseline</span>
                                            </div>

                                            <div className="p-3 bg-emerald-50/70 hover:bg-emerald-50 transition rounded-xl border border-emerald-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-emerald-700 text-[11px] font-medium gap-1">
                                                    <span className="truncate">Total Cash In</span>
                                                    <span className="flex-shrink-0">📈</span>
                                                </div>
                                                <span className="font-black text-emerald-800 text-sm block mt-1 truncate">
                                                    +{formatMoney(currentSession.total_cash_in)}
                                                </span>
                                                <span className="text-[10px] text-emerald-600/80 block mt-0.5 truncate">Deposits & receipts</span>
                                            </div>

                                            <div className="p-3 bg-rose-50/70 hover:bg-rose-50 transition rounded-xl border border-rose-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-rose-700 text-[11px] font-medium gap-1">
                                                    <span className="truncate">Total Cash Out</span>
                                                    <span className="flex-shrink-0">📉</span>
                                                </div>
                                                <span className="font-black text-rose-800 text-sm block mt-1 truncate">
                                                    -{formatMoney(currentSession.total_cash_out)}
                                                </span>
                                                <span className="text-[10px] text-rose-600/80 block mt-0.5 truncate">Withdrawals & payouts</span>
                                            </div>

                                            <div className="p-3 bg-indigo-50/70 hover:bg-indigo-50 transition rounded-xl border border-indigo-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-indigo-700 text-[11px] font-medium gap-1">
                                                    <span className="truncate">Txn Volume</span>
                                                    <span className="flex-shrink-0">⚡</span>
                                                </div>
                                                <span className="font-black text-indigo-950 text-sm block mt-1 truncate">
                                                    {currentSession.transaction_count} <span className="text-[10px] font-medium text-indigo-700">txns</span>
                                                </span>
                                                <span className="text-[10px] text-indigo-500 block mt-0.5 truncate">Movements posted</span>
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 space-y-2">
                                        <span className="text-3xl block">🏦</span>
                                        <p className="font-bold text-slate-700 text-sm">Till is currently closed</p>
                                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                                            Click <strong>"Request Shift Open"</strong> on the left to verify starting float and commence counter operations.
                                        </p>
                                    </div>
                                )}

                                {/* Footer Information Row */}
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                                    <span className="inline-flex items-center gap-1 flex-shrink-0">
                                        <span>🏦</span>
                                        <span>Master Vault: <strong>{vaults.length} Vault(s) Online</strong></span>
                                    </span>
                                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 flex-shrink-0">
                                        <span>COA:</span>
                                        <strong>{drawerCoa?.code || `1010-${activeDrawer.code}`}</strong>
                                    </span>
                                    <span className="inline-flex items-center gap-1 flex-shrink-0">
                                        <span>📅 System Date:</span>
                                        <strong>{new Date().toLocaleDateString()}</strong>
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═══════════════════ STEP 1: CLIENT SEARCH & 360 IDENTIFICATION ═══════════════════ */}
                    {(canDeposit || canWithdraw || canFX) && (
                        <div className="bg-white rounded-2xl border border-indigo-100 shadow-sm p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                                <div className="flex items-center gap-2">
                                    <span className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
                                        1
                                    </span>
                                    <div>
                                        <h2 className="text-sm font-extrabold text-slate-900">Customer Identification & KYC Verification</h2>
                                        <p className="text-[11px] text-slate-500">
                                            Search for customer by Name, Account Number, Client ID, or Phone before initiating counter transactions.
                                        </p>
                                    </div>
                                </div>

                                {selectedClient && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs px-2.5 py-1 bg-emerald-100 text-emerald-800 font-bold rounded-lg flex items-center gap-1.5">
                                            <span>✅ Verified:</span>
                                            <span>{getClientDisplayName(selectedClient)}</span>
                                        </span>
                                        <Button variant="ghost" size="sm" onClick={handleClearClient} className="text-xs">
                                            🔄 Switch Client
                                        </Button>
                                    </div>
                                )}

                                {isWalkIn && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs px-2.5 py-1 bg-amber-100 text-amber-800 font-bold rounded-lg">
                                            🚶 Walk-in Non-Account Customer
                                        </span>
                                        <Button variant="ghost" size="sm" onClick={handleClearClient} className="text-xs">
                                            🔎 Find Account Client
                                        </Button>
                                    </div>
                                )}
                            </div>

                            {/* Search Bar when no client selected */}
                            {!selectedClient && !isWalkIn && (
                                <div className="space-y-3">
                                    <div className="flex flex-col sm:flex-row gap-2">
                                        <div className="relative flex-1">
                                            <span className="absolute left-3.5 top-2.5 text-slate-400 text-sm">🔍</span>
                                            <input
                                                type="text"
                                                placeholder="Search by Client Name, Account # (e.g. 1001-...), Client Code, Phone, or National ID..."
                                                value={clientSearchQuery}
                                                onChange={(e) => setClientSearchQuery(e.target.value)}
                                                className="w-full pl-9 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none transition font-medium"
                                            />
                                            {clientSearchQuery && (
                                                <button
                                                    type="button"
                                                    onClick={() => setClientSearchQuery("")}
                                                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
                                                >
                                                    ✕
                                                </button>
                                            )}
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={handleProceedAsWalkIn}
                                            className="whitespace-nowrap text-xs text-slate-600 hover:text-slate-900 border-slate-300"
                                        >
                                            🚶 Proceed as Walk-in Customer
                                        </Button>
                                    </div>

                                    {/* Search Results Dropdown / Grid */}
                                    {clientSearchQuery.trim() && (
                                        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-lg bg-white max-h-72 overflow-y-auto divide-y divide-slate-100">
                                            {searchedClients.map((client) => {
                                                const clientName = getClientDisplayName(client);
                                                const clientAccs = eligibleDepositAccounts.filter((a) => isAccountOwnedByClient(a, client.id));
                                                const photo = client.photo_url || (client as any).photo || getClientMedia(client.id)?.photoUrl || null;

                                                return (
                                                    <div
                                                        key={client.id}
                                                        onClick={() => handleSelectClient(client)}
                                                        className="p-3 hover:bg-indigo-50/70 cursor-pointer transition flex items-center justify-between gap-4"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs overflow-hidden border border-indigo-200 flex-shrink-0">
                                                                {photo ? (
                                                                    <img src={photo} alt="Client" className="w-full h-full object-cover" />
                                                                ) : (
                                                                    clientName.charAt(0).toUpperCase()
                                                                )}
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-bold text-slate-900 text-xs">{clientName}</span>
                                                                    <span className="text-[10px] px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded font-mono font-semibold">
                                                                        {client.client_number}
                                                                    </span>
                                                                    <span className="text-[10px] px-1.5 py-0.2 bg-indigo-50 text-indigo-700 rounded font-semibold">
                                                                        {client.client_type_code || (client as any).client_type || "INDIVIDUAL"}
                                                                    </span>
                                                                </div>
                                                                <div className="text-[11px] text-slate-500 flex items-center gap-3 mt-0.5">
                                                                    <span>Phone: <strong>{client.phone || "N/A"}</strong></span>
                                                                    <span>Accounts: <strong className="text-indigo-700">{clientAccs.length} CASA Accounts</strong></span>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <Button variant="primary" size="sm" className="text-xs font-bold pointer-events-none">
                                                            Select Client ➔
                                                        </Button>
                                                    </div>
                                                );
                                            })}

                                            {searchedClients.length === 0 && (
                                                <div className="p-6 text-center text-slate-400 text-xs">
                                                    No clients found matching <strong>"{clientSearchQuery}"</strong>.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Selected Client 360 Verification Card */}
                            {selectedClient && (
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                                    {/* Customer Photo & Verification (3 cols) */}
                                    <div className="lg:col-span-3 min-w-0 flex flex-col items-center justify-center p-3 bg-white rounded-xl border border-slate-200 space-y-2 text-center">
                                        <div className="w-20 h-20 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xl overflow-hidden border-2 border-indigo-300 shadow-xs">
                                            {clientMedia?.photoUrl ? (
                                                <img src={clientMedia.photoUrl} alt="Client Photo" className="w-full h-full object-cover" />
                                            ) : (
                                                getClientDisplayName(selectedClient).charAt(0).toUpperCase()
                                            )}
                                        </div>
                                        <div>
                                            <h3 className="font-extrabold text-slate-900 text-xs">
                                                {getClientDisplayName(selectedClient)}
                                            </h3>
                                            <span className="text-[10px] text-slate-400 font-mono block">ID: {selectedClient.national_identity || selectedClient.client_number}</span>
                                        </div>

                                        {/* Signature Specimen Preview */}
                                        <div className="w-full pt-1 border-t border-slate-100">
                                            <span className="text-[9px] text-slate-400 block uppercase font-semibold">Signature Specimen</span>
                                            {clientMedia?.signatureUrl ? (
                                                <div className="h-10 bg-slate-50 border border-slate-200 rounded p-0.5 mt-1 flex items-center justify-center overflow-hidden">
                                                    <img src={clientMedia.signatureUrl} alt="Signature" className="max-h-full object-contain" />
                                                </div>
                                            ) : (
                                                <span className="text-[10px] text-amber-600 block mt-0.5 font-medium">⚠️ No Specimen on file</span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Customer Details & Active Accounts List (9 cols) */}
                                    <div className="lg:col-span-9 min-w-0 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                                            <div className="text-xs text-slate-600 space-x-3">
                                                <span>Phone: <strong className="text-slate-800">{selectedClient.phone || "N/A"}</strong></span>
                                                <span>Email: <strong className="text-slate-800">{selectedClient.email || "N/A"}</strong></span>
                                                <span>Branch: <strong className="text-slate-800">{branches.find((b) => b.id === selectedClient.branch_id)?.name || "Main Branch"}</strong></span>
                                            </div>
                                            <Badge color="green">KYC VERIFIED</Badge>
                                        </div>

                                        {/* Client Accounts Portfolio */}
                                        <div>
                                            <span className="text-[11px] font-bold text-slate-700 block mb-1.5 uppercase tracking-wider">
                                                Active Deposit / CASA Accounts ({clientAccounts.length})
                                            </span>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                                {clientAccounts.map((acc) => {
                                                    const bal = Number(acc.balance?.available_balance ?? acc.balance?.current_balance ?? 0);
                                                    const isSelectedDeposit = depositForm.account_id === acc.id;
                                                    const isSelectedWithdraw = withdrawForm.account_id === acc.id;

                                                    return (
                                                        <div
                                                            key={acc.id}
                                                            className={`p-3 bg-white rounded-xl border transition ${isSelectedDeposit || isSelectedWithdraw
                                                                ? "border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs"
                                                                : "border-slate-200 hover:border-slate-300"
                                                                }`}
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-slate-100 text-slate-700 font-mono">
                                                                    {acc.account_type_code}
                                                                </span>
                                                                <span className="text-[10px] font-bold text-slate-400">{acc.currency_code}</span>
                                                            </div>

                                                            <div className="font-mono font-bold text-slate-900 text-xs mt-1">
                                                                {acc.account_number}
                                                            </div>

                                                            <div className="text-slate-500 text-[11px] mt-0.5">
                                                                Avail: <strong className="text-emerald-700 font-extrabold">{formatMoney(bal)} {acc.currency_code}</strong>
                                                            </div>

                                                            {/* Quick Action Buttons */}
                                                            {(canDeposit || canWithdraw) && (
                                                                <div className={`grid ${canDeposit && canWithdraw ? "grid-cols-2" : "grid-cols-1"} gap-1.5 pt-2 mt-2 border-t border-slate-100`}>
                                                                    {canDeposit && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleActionOnAccount(acc, "DEPOSIT")}
                                                                            className="py-1 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold transition text-center"
                                                                        >
                                                                            📥 Deposit
                                                                        </button>
                                                                    )}
                                                                    {canWithdraw && (
                                                                        ["CURRENT", "CHECKING"].includes((acc.account_type_code || "").toUpperCase()) ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleActionOnAccount(acc, "WITHDRAWAL")}
                                                                                className="py-1 px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 text-[10px] font-bold transition text-center"
                                                                            >
                                                                                📤 Withdraw
                                                                            </button>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setActionError({
                                                                                        title: "Direct Cash Withdrawal Restricted",
                                                                                        message: `Account #${acc.account_number} is a ${acc.account_type_code} account. Direct cash withdrawals are strictly permitted from CURRENT accounts only. Please transfer funds to the client's Current account first.`
                                                                                    });
                                                                                }}
                                                                                title="Direct cash withdrawal prohibited on Savings/non-Current accounts. Transfer to Current account first."
                                                                                className="py-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 text-[10px] font-medium transition text-center border border-dashed border-slate-200"
                                                                            >
                                                                                🚫 No Cash Out
                                                                            </button>
                                                                        )
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}

                                                {clientAccounts.length === 0 && (
                                                    <div className="col-span-full p-4 text-center text-slate-400 text-xs bg-white rounded-xl border border-dashed border-slate-200">
                                                        This client does not have any active CASA accounts registered.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══════════════════ STEP 2: COUNTER OPERATIONS WORKSTATION ═══════════════════ */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                        {availableTabs.length === 0 ? (
                            <div className="p-12 text-center bg-slate-50 border-t border-slate-100">
                                <div className="text-4xl mb-3">🔒</div>
                                <h4 className="text-sm font-bold text-slate-800">Counter Operations Access Restricted</h4>
                                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                                    Your account does not currently have permissions assigned for any counter operations (Cash Deposit, Cash Withdrawal, Foreign Currency FX, Vault Transfers, or Shift Journal). Contact your branch administrator to update your role permissions.
                                </p>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center border-b border-slate-200 bg-slate-50/70 px-4 overflow-x-auto">
                                    {availableTabs.map((tab) => (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            onClick={() => setActiveTab(tab.key)}
                                            className={`flex items-center gap-2 py-3 px-4 text-xs font-bold border-b-2 transition whitespace-nowrap ${activeTab === tab.key
                                                ? "border-indigo-600 text-indigo-700 bg-white shadow-xs"
                                                : "border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100/60"
                                                }`}
                                        >
                                            <span>{tab.label}</span>
                                            <span
                                                className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${tab.badgeColor || (activeTab === tab.key ? "bg-indigo-100 text-indigo-800" : "bg-slate-200/80 text-slate-600")
                                                    }`}
                                            >
                                                {tab.badge}
                                            </span>
                                        </button>
                                    ))}
                                </div>

                                <div className="p-6">
                                    {/* ─────────────────── TAB 1: CASH DEPOSIT ─────────────────── */}
                                    {activeTab === "DEPOSIT" && canDeposit && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                            <div className="lg:col-span-7 min-w-0 space-y-4">
                                                <div className="border-b border-slate-100 pb-3">
                                                    <h3 className="font-bold text-slate-900 text-sm">Customer Cash Deposit (Credit CASA Account)</h3>
                                                    <p className="text-xs text-slate-500">
                                                        Accepts physical cash into teller till and immediately credits the customer's account balance.
                                                    </p>
                                                </div>

                                                <Field label="Target Customer Account">
                                                    <Select
                                                        value={depositForm.account_id}
                                                        onChange={(e) => setDepositForm({ ...depositForm, account_id: e.target.value })}
                                                        className="font-medium"
                                                    >
                                                        <option value="">-- Select Target Account to Credit --</option>
                                                        {(selectedClientId ? clientAccounts : eligibleDepositAccounts).map((a) => {
                                                            const holderClientId = getAccountPrimaryClientId(a);
                                                            const clientName = (holderClientId ? clientMap.get(holderClientId) : null) || "Client";
                                                            const bal = Number(a.balance?.available_balance ?? a.balance?.current_balance ?? 0);
                                                            const prod = a.product || (a.account_product_id ? productMap.get(a.account_product_id) : null);
                                                            const prodName = prod ? ` [${prod.name}]` : "";
                                                            return (
                                                                <option key={a.id} value={a.id}>
                                                                    {a.account_number} ({clientName}) — {a.account_type_code}{prodName} • Bal: {formatMoney(bal)} {a.currency_code}
                                                                </option>
                                                            );
                                                        })}
                                                    </Select>
                                                </Field>

                                                <div className="grid grid-cols-2 gap-3">
                                                    <Field label={`Deposit Amount (${activeDrawer?.currency_code || "RWF"})`}>
                                                        <Input
                                                            type="number"
                                                            step="0.01"
                                                            placeholder="0.00"
                                                            value={depositForm.amount}
                                                            onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                                                            className="font-bold text-base text-emerald-800"
                                                        />
                                                    </Field>
                                                    <Field label="Counter Voucher / Slip Ref">
                                                        <div className="flex gap-1.5">
                                                            <Input
                                                                placeholder="e.g. DEP-10492"
                                                                value={depositForm.reference_number}
                                                                onChange={(e) => setDepositForm({ ...depositForm, reference_number: e.target.value })}
                                                                className="font-mono text-xs"
                                                            />
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => setDepositForm({ ...depositForm, reference_number: generateRef("DEP") })}
                                                                className="text-xs whitespace-nowrap"
                                                            >
                                                                Auto
                                                            </Button>
                                                        </div>
                                                    </Field>
                                                </div>

                                                <Field label="Transaction Narrative / Notes">
                                                    <Input
                                                        value={depositForm.description}
                                                        onChange={(e) => setDepositForm({ ...depositForm, description: e.target.value })}
                                                    />
                                                </Field>

                                                {/* ── Dynamic Deposit Tariff & Fee Breakdown Strip ── */}
                                                {selectedDepositAcc && depositAmt > 0 && (
                                                    <div className="p-3.5 rounded-xl border transition-all animate-fade-in bg-slate-50 border-slate-200/90 space-y-2.5">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-sm">🏷️</span>
                                                                <span className="font-extrabold text-xs text-slate-900">
                                                                    {depositFeeDef ? depositFeeDef.name : "Cash Deposit (Zero Fee / Free)"}
                                                                </span>
                                                                {depositFeeDef && (
                                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono font-bold">
                                                                        {depositFeeDef.code}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            <div className="flex items-center gap-2">
                                                                {appliedDepositFeeAmount > 0 ? (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 text-amber-900 border border-amber-300">
                                                                        +{formatMoney(appliedDepositFeeAmount)} {selectedDepositAcc.currency_code} Fee
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                                        {waiveDepositFee ? "Waiver Applied (0.00)" : "Zero Fee / Free"}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {calculatedDepositFee ? (
                                                            <div className="text-[11px] text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200/70 space-y-1">
                                                                <div className="flex justify-between items-center text-slate-700">
                                                                    <span>Tariff Rule Breakdown:</span>
                                                                    <span className="font-medium text-slate-800">{calculatedDepositFee.calculation_breakdown}</span>
                                                                </div>
                                                                <div className="flex justify-between items-center text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                                                                    <span>Base Tariff: <strong>{formatMoney(calculatedDepositFee.base_fee)}</strong></span>
                                                                    <span>Tax / VAT ({depositFeeDef?.tax_percentage || 0}%): <strong>{formatMoney(calculatedDepositFee.tax_amount)}</strong></span>
                                                                    <span>Total Tariff: <strong className="text-slate-900">{formatMoney(calculatedDepositFee.total_fee)} {calculatedDepositFee.currency_code}</strong></span>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="text-[11px] text-emerald-700 bg-emerald-50/70 p-2.5 rounded-lg border border-emerald-200/70 flex items-center justify-between">
                                                                <span className="font-medium">Tariff Policy:</span>
                                                                <span className="font-semibold">Cash deposit operations are free of charge (0.00 {selectedDepositAcc.currency_code} tariff)</span>
                                                            </div>
                                                        )}

                                                        {/* Fee Waiver Concession Checkbox */}
                                                        <div className="flex items-center justify-between pt-1 border-t border-slate-200 text-xs">
                                                            <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={waiveDepositFee}
                                                                    onChange={(e) => setWaiveDepositFee(e.target.checked)}
                                                                    className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 cursor-pointer"
                                                                />
                                                                <span>Waive / Exempt customer from deposit fee (Supervisor discretion)</span>
                                                            </label>
                                                            {waiveDepositFee && (
                                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                                                                    ✨ 100% Waived
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>🔐</span>
                                                                <span>Counter Authorization PIN *</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder="Enter counter security PIN..."
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                                                title={showTxPin ? "Hide PIN" : "Show PIN"}
                                                            >
                                                                {showTxPin ? "👁️" : "🙈"}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="pt-2">
                                                    <Button
                                                        variant="primary"
                                                        disabled={
                                                            !currentSession ||
                                                            currentSession.status !== "OPEN" ||
                                                            !depositForm.account_id ||
                                                            depositAmt <= 0 ||
                                                            postTxnMutation.isPending
                                                        }
                                                        onClick={() => {
                                                            const ref = depositForm.reference_number || generateRef("DEP");
                                                            const initialCounts = calculateGreedyBreakdown(depositAmt);
                                                            setModalDenomCounts(initialCounts);
                                                            setPendingCashTxn({
                                                                type: "DEPOSIT",
                                                                account_id: depositForm.account_id,
                                                                account_number: selectedDepositAcc?.account_number,
                                                                client_name: selectedClient ? getClientDisplayName(selectedClient) : "Counter Customer",
                                                                amount: depositAmt,
                                                                currency_code: activeDrawer?.currency_code || "RWF",
                                                                reference_number: ref,
                                                                description: depositForm.description,
                                                                fee_amount: waiveDepositFee ? 0 : appliedDepositFeeAmount,
                                                                fees: waiveDepositFee ? [] : (appliedDepositFeeAmount > 0 && calculatedDepositFee && depositFeeDef) ? [
                                                                    {
                                                                        fee_type_id: calculatedDepositFee.fee_definition_id,
                                                                        fee_code: calculatedDepositFee.fee_definition_code || depositFeeDef?.code || "DEPOSIT_COUNTER_RWF",
                                                                        fee_name: depositFeeDef?.name || "Over-the-Counter Cash Deposit Processing Fee",
                                                                        amount: calculatedDepositFee.total_fee,
                                                                        currency_code: calculatedDepositFee.currency_code || selectedDepositAcc?.currency_code || activeDrawer?.currency_code || "RWF"
                                                                    }
                                                                ] : [],
                                                            });
                                                            setShowCashDenomModal(true);
                                                        }}
                                                        className="w-full py-2.5 font-bold bg-emerald-600 hover:bg-emerald-700 shadow-sm flex items-center justify-center gap-2"
                                                    >
                                                        <span>📥</span>
                                                        <span>Confirm Cash Deposit of {formatMoney(depositAmt)} {activeDrawer?.currency_code || "RWF"}</span>
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Right: Live Impact Preview */}
                                            <div className="lg:col-span-5 min-w-0 bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-3">
                                                <span className="font-bold text-xs text-slate-800 block border-b border-slate-200 pb-2">
                                                    🔍 Live Impact Preview
                                                </span>

                                                {selectedDepositAcc ? (
                                                    <div className="space-y-2 text-xs">
                                                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                                                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Customer Account</span>
                                                            <div className="font-bold text-slate-900">{selectedDepositAcc.account_number}</div>
                                                            <div className="text-slate-600 text-[11px]">
                                                                Holder: <strong>{clientMap.get(getAccountPrimaryClientId(selectedDepositAcc) || "") || "Account Holder"}</strong>
                                                            </div>
                                                            <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px]">
                                                                <span className="text-slate-500">Current Balance:</span>
                                                                <span className="font-bold text-slate-800">
                                                                    {formatMoney(selectedDepositAcc.balance?.available_balance ?? 0)} {selectedDepositAcc.currency_code}
                                                                </span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-emerald-700 font-bold">
                                                                <span>New Balance:</span>
                                                                <span>
                                                                    {formatMoney(Number(selectedDepositAcc.balance?.available_balance ?? 0) + depositAmt - appliedDepositFeeAmount)}{" "}
                                                                    {selectedDepositAcc.currency_code}
                                                                </span>
                                                            </div>
                                                            {appliedDepositFeeAmount > 0 && (
                                                                <div className="flex justify-between text-[10px] text-amber-600 font-medium">
                                                                    <span>Deposit Fee Deducted:</span>
                                                                    <span>-{formatMoney(appliedDepositFeeAmount)} {selectedDepositAcc.currency_code}</span>
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                                                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Teller Till Physical Cash</span>
                                                            <div className="flex justify-between text-[11px]">
                                                                <span className="text-slate-500">Drawer Before:</span>
                                                                <span className="font-semibold text-slate-800">{formatMoney(drawerBalance)}</span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-emerald-700 font-bold">
                                                                <span>Drawer After (+):</span>
                                                                <span>{formatMoney(drawerBalance + depositAmt)} {activeDrawer?.currency_code}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="py-8 text-center text-slate-400 text-xs">
                                                        Select a customer account in Step 1 or the dropdown to preview balance updates.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 2: CASH WITHDRAWAL ─────────────────── */}
                                    {activeTab === "WITHDRAWAL" && canWithdraw && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                            <div className="lg:col-span-7 min-w-0 space-y-4">
                                                <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-3">
                                                    <div>
                                                        <h3 className="font-bold text-slate-900 text-sm">
                                                            {withdrawMethod === "CHEQUE"
                                                                ? "Customer Cheque Withdrawal (Encash Cheque & Debit CASA)"
                                                                : "Customer Cash Withdrawal (Debit CASA Account)"}
                                                        </h3>
                                                        <p className="text-xs text-slate-500">
                                                            {withdrawMethod === "CHEQUE"
                                                                ? "Validates active issued cheque leaf, stop-payment status, account balance, and till cash before encashing."
                                                                : "Validates account available balance, applicable withdrawal fee tariffs, and till cash holding before dispensing physical cash."}
                                                        </p>
                                                    </div>
                                                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setWithdrawMethod("CASH");
                                                                setWithdrawForm((prev) => ({
                                                                    ...prev,
                                                                    description: "Cash Withdrawal at Teller Counter",
                                                                }));
                                                            }}
                                                            className={`px-3 py-1.5 rounded-md transition ${
                                                                withdrawMethod === "CASH"
                                                                    ? "bg-white text-slate-900 shadow-xs"
                                                                    : "text-slate-600 hover:text-slate-900"
                                                            }`}
                                                        >
                                                            💵 Cash Slip
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setWithdrawMethod("CHEQUE");
                                                                setWithdrawForm((prev) => ({
                                                                    ...prev,
                                                                    description: chequeLeafNumber
                                                                        ? `Cheque Withdrawal at Teller Counter (#${chequeLeafNumber})`
                                                                        : "Cheque Withdrawal at Teller Counter",
                                                                }));
                                                            }}
                                                            className={`px-3 py-1.5 rounded-md transition ${
                                                                withdrawMethod === "CHEQUE"
                                                                    ? "bg-indigo-600 text-white shadow-xs"
                                                                    : "text-slate-600 hover:text-slate-900"
                                                            }`}
                                                        >
                                                            🧾 Withdraw by Cheque
                                                        </button>
                                                    </div>
                                                </div>

                                                <Field label="Customer Source Account (CURRENT Accounts Only)">
                                                    <Select
                                                        value={withdrawForm.account_id}
                                                        onChange={(e) => setWithdrawForm({ ...withdrawForm, account_id: e.target.value })}
                                                        className="font-medium"
                                                    >
                                                        <option value="">-- Select Customer CURRENT Account to Withdraw From --</option>
                                                        {(selectedClientId ? clientWithdrawalAccounts : eligibleWithdrawalAccounts).map((a) => {
                                                            const holderClientId = getAccountPrimaryClientId(a);
                                                            const clientName = (holderClientId ? clientMap.get(holderClientId) : null) || "Client";
                                                            const bal = Number(a.balance?.available_balance ?? a.balance?.current_balance ?? 0);
                                                            const prod = a.product || (a.account_product_id ? productMap.get(a.account_product_id) : null);
                                                            const prodName = prod ? ` [${prod.name}]` : "";
                                                            return (
                                                                <option key={a.id} value={a.id}>
                                                                    {a.account_number} ({clientName}) — {a.account_type_code}{prodName} • Avail: {formatMoney(bal)} {a.currency_code}
                                                                </option>
                                                            );
                                                        })}
                                                    </Select>
                                                </Field>

                                                {selectedClientId && clientWithdrawalAccounts.length === 0 && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
                                                        <div className="flex items-center gap-1.5 font-bold text-amber-900">
                                                            <span>⚠️</span>
                                                            <span>No Active Current Account Found for Client</span>
                                                        </div>
                                                        <p>
                                                            Direct cash withdrawals cannot be made directly from Savings or other non-Current accounts.
                                                            This client holds {clientAccounts.length} other account(s). Please transfer funds from their Savings account to a Current account first before dispensing cash.
                                                        </p>
                                                    </div>
                                                )}

                                                {isWithdrawAccountNonCurrent && (
                                                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-1">
                                                        <div className="flex items-center gap-1.5 font-bold text-rose-900">
                                                            <span>🚫</span>
                                                            <span>Direct Cash Withdrawal Prohibited</span>
                                                        </div>
                                                        <p>
                                                            Account <strong className="font-mono">{selectedWithdrawAcc?.account_number}</strong> is a <strong className="uppercase">{selectedWithdrawAcc?.account_type_code}</strong> account.
                                                            Direct counter cash withdrawals are strictly restricted to <strong>CURRENT (Checking)</strong> accounts.
                                                        </p>
                                                        <p className="text-slate-600 font-normal">
                                                            Please execute an internal transfer from this {selectedWithdrawAcc?.account_type_code} account to the client's Current account first before dispensing cash.
                                                        </p>
                                                    </div>
                                                )}

                                                {withdrawMethod === "CHEQUE" && withdrawForm.account_id && (
                                                    <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-3">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                                                                <span>🧾</span>
                                                                <span>Cheque Encashment Details</span>
                                                            </span>
                                                            <span className="text-[11px] font-medium text-indigo-700">
                                                                {eligibleChequeLeaves.length} unused leaf(ves) in {accountActiveChequeBooks.length} active book(s)
                                                            </span>
                                                        </div>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                            <Field label="Select Issued Cheque Leaf">
                                                                <Select
                                                                    value={chequeLeafId}
                                                                    onChange={(e) => {
                                                                        const id = e.target.value;
                                                                        setChequeLeafId(id);
                                                                        const found = eligibleChequeLeaves.find((l) => l.id === id);
                                                                        if (found) {
                                                                            setChequeLeafNumber(found.leaf_number);
                                                                            setWithdrawForm((prev) => ({
                                                                                ...prev,
                                                                                reference_number: `CHQ-${found.leaf_number}`,
                                                                                description: `Cheque Withdrawal at Teller Counter (#${found.leaf_number})`,
                                                                            }));
                                                                        }
                                                                    }}
                                                                    className="bg-white text-xs font-medium"
                                                                >
                                                                    <option value="">-- Pick Unused Leaf (or type #) --</option>
                                                                    {eligibleChequeLeaves.map((l) => (
                                                                        <option key={l.id} value={l.id}>
                                                                            Cheque #{l.leaf_number} ({l.status})
                                                                        </option>
                                                                    ))}
                                                                </Select>
                                                            </Field>
                                                            <Field label="Cheque Leaf Number *">
                                                                <Input
                                                                    placeholder="e.g. 100001"
                                                                    value={chequeLeafNumber}
                                                                    onChange={(e) => {
                                                                        const num = e.target.value;
                                                                        setChequeLeafNumber(num);
                                                                        setChequeLeafId("");
                                                                        if (num.trim()) {
                                                                            setWithdrawForm((prev) => ({
                                                                                ...prev,
                                                                                reference_number: `CHQ-${num.trim()}`,
                                                                                description: `Cheque Withdrawal at Teller Counter (#${num.trim()})`,
                                                                            }));
                                                                        }
                                                                    }}
                                                                    className="bg-white font-mono text-xs"
                                                                />
                                                            </Field>
                                                            <Field label="Payee / Bearer Name">
                                                                <Input
                                                                    placeholder={selectedClient ? getClientDisplayName(selectedClient) : "Counter Cash / Self"}
                                                                    value={chequePayeeName}
                                                                    onChange={(e) => setChequePayeeName(e.target.value)}
                                                                    className="bg-white text-xs"
                                                                />
                                                            </Field>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="grid grid-cols-2 gap-3">
                                                    <Field label={`Withdrawal Amount (${activeDrawer?.currency_code || "RWF"})`}>
                                                        <Input
                                                            type="number"
                                                            step="0.01"
                                                            placeholder="0.00"
                                                            value={withdrawForm.amount}
                                                            onChange={(e) => setWithdrawForm({ ...withdrawForm, amount: e.target.value })}
                                                            className="font-bold text-base text-rose-800"
                                                        />
                                                    </Field>
                                                    <Field label="Withdrawal Slip / Voucher Ref">
                                                        <div className="flex gap-1.5">
                                                            <Input
                                                                placeholder="e.g. WDL-20491"
                                                                value={withdrawForm.reference_number}
                                                                onChange={(e) => setWithdrawForm({ ...withdrawForm, reference_number: e.target.value })}
                                                                className="font-mono text-xs"
                                                            />
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => setWithdrawForm({ ...withdrawForm, reference_number: generateRef("WDL") })}
                                                                className="text-xs whitespace-nowrap"
                                                            >
                                                                Auto
                                                            </Button>
                                                        </div>
                                                    </Field>
                                                </div>

                                                {/* ── Dynamic Withdrawal Tariff & Fee Breakdown Strip ── */}
                                                {selectedWithdrawAcc && withdrawAmt > 0 && (
                                                    <div className="p-3.5 rounded-xl border transition-all animate-fade-in bg-slate-50 border-slate-200/90 space-y-2.5">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-sm">🏷️</span>
                                                                <span className="font-extrabold text-xs text-slate-900">
                                                                    {withdrawFeeDef ? withdrawFeeDef.name : "Withdrawal Fee Tariff"}
                                                                </span>
                                                                {withdrawFeeDef && (
                                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono font-bold">
                                                                        {withdrawFeeDef.code}
                                                                    </span>
                                                                )}
                                                            </div>

                                                            <div className="flex items-center gap-2">
                                                                {appliedWithdrawFeeAmount > 0 ? (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 text-amber-900 border border-amber-300">
                                                                        +{formatMoney(appliedWithdrawFeeAmount)} {selectedWithdrawAcc.currency_code} Fee
                                                                    </span>
                                                                ) : (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                                        {waiveWithdrawFee ? "Waiver Applied (0.00)" : "Zero Fee / Free"}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {calculatedWithdrawFee && (
                                                            <div className="text-[11px] text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200/70 space-y-1">
                                                                <div className="flex justify-between items-center text-slate-700">
                                                                    <span>Tariff Rule Breakdown:</span>
                                                                    <span className="font-medium text-slate-800">{calculatedWithdrawFee.calculation_breakdown}</span>
                                                                </div>
                                                                <div className="flex justify-between items-center text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                                                                    <span>Base Tariff: <strong>{formatMoney(calculatedWithdrawFee.base_fee)}</strong></span>
                                                                    <span>Tax / VAT ({withdrawFeeDef?.tax_percentage || 0}%): <strong>{formatMoney(calculatedWithdrawFee.tax_amount)}</strong></span>
                                                                    <span>Total Tariff: <strong className="text-slate-900">{formatMoney(calculatedWithdrawFee.total_fee)} {calculatedWithdrawFee.currency_code}</strong></span>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Fee Waiver Concession Checkbox */}
                                                        <div className="flex items-center justify-between pt-1 border-t border-slate-200 text-xs">
                                                            <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={waiveWithdrawFee}
                                                                    onChange={(e) => setWaiveWithdrawFee(e.target.checked)}
                                                                    className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                                                                />
                                                                <span>Waive / Exempt customer from withdrawal fee (Supervisor discretion)</span>
                                                            </label>
                                                            {waiveWithdrawFee && (
                                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                                                                    ✨ 100% Waived
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                <Field label="Withdrawal Purpose / Notes">
                                                    <Input
                                                        value={withdrawForm.description}
                                                        onChange={(e) => setWithdrawForm({ ...withdrawForm, description: e.target.value })}
                                                    />
                                                </Field>

                                                {selectedWithdrawAcc && totalWithdrawAccountDebit > withdrawAvailableBalance && (
                                                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2 font-medium">
                                                        <span>⚠️</span>
                                                        <span>
                                                            Insufficient Account Funds: Available is {formatMoney(withdrawAvailableBalance)}{" "}
                                                            {selectedWithdrawAcc.currency_code}, but required total debit is{" "}
                                                            <strong>{formatMoney(totalWithdrawAccountDebit)} {selectedWithdrawAcc.currency_code}</strong>{" "}
                                                            (Amount: {formatMoney(withdrawAmt)} + Fee: {formatMoney(appliedWithdrawFeeAmount)}).
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Loan Repayment Protection Policy Warning / Advisory */}
                                                {selectedWithdrawAcc && withdrawalEligibility && !withdrawalEligibility.allowed && (
                                                    <div className="p-3.5 bg-rose-50 border-2 border-rose-300 rounded-xl text-xs text-rose-900 space-y-1.5 shadow-xs animate-in fade-in">
                                                        <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                                            <span className="text-sm">🛡️</span>
                                                            <span>Institution Policy: Loan Repayment Protection Active</span>
                                                        </div>
                                                        <p className="leading-relaxed font-medium">
                                                            {withdrawalEligibility.reason}
                                                        </p>
                                                        {withdrawalEligibility.max_allowed_withdrawal !== undefined && (
                                                            <div className="text-[11px] font-bold text-rose-900 bg-rose-100/80 px-2.5 py-1 rounded border border-rose-200 inline-block">
                                                                Max allowed withdrawal: {formatMoney(withdrawalEligibility.max_allowed_withdrawal)} {selectedWithdrawAcc.currency_code}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {selectedWithdrawAcc && withdrawalEligibility && withdrawalEligibility.allowed && (withdrawalEligibility.total_upcoming || 0) > 0 && (
                                                    <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl text-xs text-indigo-900 flex items-start gap-2 shadow-xs">
                                                        <span className="text-sm">ℹ️</span>
                                                        <div className="leading-relaxed">
                                                            <span className="font-bold">Active Loan Installment Advisory: </span>
                                                            Client has an upcoming loan repayment of <strong>{formatMoney(withdrawalEligibility.total_upcoming || 0)} {selectedWithdrawAcc.currency_code}</strong>.
                                                            This withdrawal preserves sufficient funds in compliance with policy.
                                                        </div>
                                                    </div>
                                                )}

                                                {withdrawAmt > drawerBalance && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center gap-2 font-medium">
                                                        <span>⚠️</span>
                                                        <span>
                                                            Insufficient Till Cash: Till holds only {formatMoney(drawerBalance)}{" "}
                                                            {activeDrawer?.currency_code}.
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>🔐</span>
                                                                <span>Counter Authorization PIN *</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder="Enter counter security PIN..."
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                                                title={showTxPin ? "Hide PIN" : "Show PIN"}
                                                            >
                                                                {showTxPin ? "👁️" : "🙈"}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="pt-2">
                                                    <Button
                                                        variant="primary"
                                                        disabled={
                                                            !currentSession ||
                                                            currentSession.status !== "OPEN" ||
                                                            !withdrawForm.account_id ||
                                                            withdrawAmt <= 0 ||
                                                            isWithdrawAccountNonCurrent ||
                                                            totalWithdrawAccountDebit > withdrawAvailableBalance ||
                                                            withdrawAmt > drawerBalance ||
                                                            postTxnMutation.isPending ||
                                                            chequeValidating ||
                                                            (withdrawMethod === "CHEQUE" && !chequeLeafNumber.trim()) ||
                                                            (withdrawalEligibility && !withdrawalEligibility.allowed)
                                                        }
                                                        onClick={async () => {
                                                            if (withdrawMethod === "CHEQUE") {
                                                                setChequeValidating(true);
                                                                try {
                                                                    const validated = await ChequesAPI.validateLeaf({
                                                                        cheque_leaf_id: chequeLeafId || undefined,
                                                                        account_id: withdrawForm.account_id,
                                                                        leaf_number: chequeLeafNumber.trim(),
                                                                    });
                                                                    setChequeLeafId(validated.id);
                                                                    setChequeLeafNumber(validated.leaf_number);
                                                                } catch (err: any) {
                                                                    setActionError({
                                                                        title: "Cheque Validation Failed",
                                                                        message: extractErrorMessage(err),
                                                                    });
                                                                    setChequeValidating(false);
                                                                    return;
                                                                }
                                                                setChequeValidating(false);
                                                            }
                                                            const ref = withdrawForm.reference_number || (withdrawMethod === "CHEQUE" ? `CHQ-${chequeLeafNumber.trim()}` : generateRef("WDL"));
                                                            const initialCounts = calculateGreedyBreakdown(withdrawAmt);
                                                            setModalDenomCounts(initialCounts);
                                                            setPendingCashTxn({
                                                                type: "WITHDRAWAL",
                                                                account_id: withdrawForm.account_id,
                                                                account_number: selectedWithdrawAcc?.account_number,
                                                                client_name: selectedClient ? getClientDisplayName(selectedClient) : "Counter Customer",
                                                                amount: withdrawAmt,
                                                                currency_code: activeDrawer?.currency_code || "RWF",
                                                                reference_number: ref,
                                                                description: withdrawForm.description,
                                                                fee_amount: waiveWithdrawFee ? 0 : appliedWithdrawFeeAmount,
                                                                fees: waiveWithdrawFee ? [] : (appliedWithdrawFeeAmount > 0 && calculatedWithdrawFee && withdrawFeeDef) ? [
                                                                    {
                                                                        fee_type_id: calculatedWithdrawFee.fee_definition_id,
                                                                        fee_code: calculatedWithdrawFee.fee_definition_code || withdrawFeeDef?.code || "WITHDRAWAL_COUNTER_RWF",
                                                                        fee_name: withdrawFeeDef?.name || "Over-the-Counter Cash Withdrawal Fee",
                                                                        amount: calculatedWithdrawFee.total_fee,
                                                                        currency_code: calculatedWithdrawFee.currency_code || selectedWithdrawAcc?.currency_code || activeDrawer?.currency_code || "RWF"
                                                                    }
                                                                ] : [],
                                                                cheque_info: withdrawMethod === "CHEQUE" ? {
                                                                    cheque_leaf_id: chequeLeafId || undefined,
                                                                    account_id: withdrawForm.account_id,
                                                                    leaf_number: chequeLeafNumber.trim(),
                                                                    payee_name: chequePayeeName.trim() || (selectedClient ? getClientDisplayName(selectedClient) : "Counter Cash / Self"),
                                                                } : undefined,
                                                            });
                                                            setShowCashDenomModal(true);
                                                        }}
                                                        className={`w-full py-2.5 font-bold shadow-sm flex items-center justify-center gap-2 ${
                                                            isWithdrawAccountNonCurrent || (withdrawalEligibility && !withdrawalEligibility.allowed)
                                                                ? "bg-slate-400 hover:bg-slate-400 cursor-not-allowed opacity-80 text-white"
                                                                : "bg-rose-600 hover:bg-rose-700 text-white"
                                                        }`}
                                                    >
                                                        {isWithdrawAccountNonCurrent ? (
                                                            <>
                                                                <span>🚫</span>
                                                                <span>Withdrawals Prohibited: Current Accounts Only</span>
                                                            </>
                                                        ) : withdrawalEligibility && !withdrawalEligibility.allowed ? (
                                                            <>
                                                                <span>🛡️</span>
                                                                <span>Blocked by Policy (Loan Repayment Required)</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <span>📤</span>
                                                                <span>
                                                                    Confirm Cash Withdrawal of {formatMoney(withdrawAmt)} {activeDrawer?.currency_code || "RWF"}
                                                                    {appliedWithdrawFeeAmount > 0 && ` (+${formatMoney(appliedWithdrawFeeAmount)} Fee)`}
                                                                </span>
                                                            </>
                                                        )}
                                                    </Button>
                                                </div>
                                            </div>

                                            <div className="lg:col-span-5 min-w-0 bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-3">
                                                <span className="font-bold text-xs text-slate-800 block border-b border-slate-200 pb-2">
                                                    🔍 Live Impact Preview
                                                </span>

                                                {selectedWithdrawAcc ? (
                                                    <div className="space-y-2 text-xs">
                                                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1.5">
                                                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Customer Account</span>
                                                            <div className="font-bold text-slate-900">{selectedWithdrawAcc.account_number}</div>
                                                            <div className="text-slate-600 text-[11px]">
                                                                Holder: <strong>{clientMap.get(getAccountPrimaryClientId(selectedWithdrawAcc) || "") || "Account Holder"}</strong>
                                                            </div>

                                                            <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px]">
                                                                <span className="text-slate-500">Available Balance:</span>
                                                                <span className="font-bold text-slate-800">
                                                                    {formatMoney(withdrawAvailableBalance)} {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-slate-600">
                                                                <span>Cash Dispensed (-):</span>
                                                                <span className="font-semibold">{formatMoney(withdrawAmt)} {selectedWithdrawAcc.currency_code}</span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-amber-700">
                                                                <span>Withdrawal Tariff Fee (-):</span>
                                                                <span className="font-bold">{appliedWithdrawFeeAmount > 0 ? `+${formatMoney(appliedWithdrawFeeAmount)}` : "0.00 (Waived/Free)"} {selectedWithdrawAcc.currency_code}</span>
                                                            </div>

                                                            <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px] text-rose-700 font-extrabold">
                                                                <span>Total Account Debit:</span>
                                                                <span>
                                                                    -{formatMoney(totalWithdrawAccountDebit)} {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-slate-900 font-black pt-1 border-t border-slate-100">
                                                                <span>Remaining Balance:</span>
                                                                <span>
                                                                    {formatMoney(Math.max(0, withdrawAvailableBalance - totalWithdrawAccountDebit))}{" "}
                                                                    {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                                                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Teller Till Physical Cash</span>
                                                            <div className="flex justify-between text-[11px]">
                                                                <span className="text-slate-500">Drawer Before:</span>
                                                                <span className="font-semibold text-slate-800">{formatMoney(drawerBalance)}</span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-rose-700 font-bold">
                                                                <span>Drawer After (-):</span>
                                                                <span>{formatMoney(Math.max(0, drawerBalance - withdrawAmt))} {activeDrawer?.currency_code}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="py-8 text-center text-slate-400 text-xs">
                                                        Select an account in Step 1 to verify signature and available balance.
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 3: FOREIGN CURRENCY FX ─────────────────── */}
                                    {activeTab === "FX" && canFX && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                            <div className="lg:col-span-7 min-w-0 space-y-4">
                                                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                                    <div>
                                                        <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                                                            <span>💱</span> Foreign Currency Cash Exchange (Bureau de Change)
                                                        </h3>
                                                        <p className="text-xs text-slate-500 mt-0.5">
                                                            Execute over-the-counter currency conversion (e.g. Receive foreign cash, Pay local {targetPayoutCurrency} cash).
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => fetchLiveRate(fxForm.from_currency, targetPayoutCurrency)}
                                                            disabled={isFetchingFxRate}
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 border border-indigo-200 rounded-lg transition-all shadow-2xs cursor-pointer disabled:opacity-50"
                                                            title="Fetch Real-Time Exchange Rate from Market"
                                                        >
                                                            <span className={isFetchingFxRate ? "animate-spin" : ""}>🔄</span>
                                                            <span>{isFetchingFxRate ? "Syncing..." : "Live Rate"}</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-3">
                                                    <Field label="Customer Full Name">
                                                        <Input
                                                            placeholder="e.g. John Doe / Walk-in"
                                                            value={fxForm.client_name}
                                                            onChange={(e) => setFxForm({ ...fxForm, client_name: e.target.value })}
                                                        />
                                                    </Field>
                                                    <Field label="Passport / National ID">
                                                        <Input
                                                            placeholder="e.g. PC1948201 / 11998800123"
                                                            value={fxForm.client_id_number}
                                                            onChange={(e) => setFxForm({ ...fxForm, client_id_number: e.target.value })}
                                                        />
                                                    </Field>
                                                </div>

                                                <div className="grid grid-cols-3 gap-3">
                                                    <Field label="Received Currency">
                                                        <Select
                                                            value={fxForm.from_currency}
                                                            onChange={(e) => {
                                                                const newBase = e.target.value;
                                                                setFxForm({ ...fxForm, from_currency: newBase });
                                                                fetchLiveRate(newBase, targetPayoutCurrency);
                                                            }}
                                                        >
                                                            {currencies.length > 0 ? (
                                                                currencies.map((c) => (
                                                                    <option key={c.code} value={c.code}>
                                                                        {c.code} - {c.name}
                                                                    </option>
                                                                ))
                                                            ) : (
                                                                <>
                                                                    <option value="USD">USD - US Dollar</option>
                                                                    <option value="EUR">EUR - Euro</option>
                                                                    <option value="GBP">GBP - British Pound</option>
                                                                    <option value="KES">KES - Kenyan Shilling</option>
                                                                    <option value="UGX">UGX - Ugandan Shilling</option>
                                                                    <option value="TZS">TZS - Tanzanian Shilling</option>
                                                                    <option value="RWF">RWF - Rwandan Franc</option>
                                                                </>
                                                            )}
                                                        </Select>
                                                    </Field>

                                                    <Field label="Exchange Rate">
                                                        <div className="relative">
                                                            <Input
                                                                type="number"
                                                                step="0.0001"
                                                                value={fxForm.fx_rate}
                                                                onChange={(e) => {
                                                                    setFxForm({ ...fxForm, fx_rate: e.target.value });
                                                                    setFxRateSource("Custom Teller Input");
                                                                }}
                                                                className="font-bold text-indigo-700 pr-8"
                                                            />
                                                            {isFetchingFxRate && (
                                                                <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                                                                    <span className="inline-block w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </Field>

                                                    <Field label="Paid Out Currency">
                                                        <Input disabled value={targetPayoutCurrency} className="font-bold bg-slate-100 text-slate-800" />
                                                    </Field>
                                                </div>

                                                {/* Live Rate Metadata Pill */}
                                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-lg text-xs">
                                                    <div className="flex items-center gap-1.5 text-slate-600">
                                                        <span className="relative flex h-2 w-2">
                                                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                                                        </span>
                                                        <span className="font-semibold text-slate-700">Source:</span>
                                                        <span className="font-mono text-slate-900 font-medium">{fxRateSource}</span>
                                                    </div>
                                                    {fxRate > 0 && (
                                                        <div className="flex items-center gap-3 font-mono text-[11px] text-slate-500">
                                                            <span>1 {fxForm.from_currency} = {formatMoney(fxRate)} {targetPayoutCurrency}</span>
                                                            <span className="text-slate-300">|</span>
                                                            <span>1 {targetPayoutCurrency} = {(1 / fxRate).toFixed(6)} {fxForm.from_currency}</span>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="space-y-1.5">
                                                    <div className="grid grid-cols-2 gap-3">
                                                        <Field label={`Received Amount (${fxForm.from_currency})`}>
                                                            <Input
                                                                type="number"
                                                                step="0.01"
                                                                placeholder="0.00"
                                                                value={fxForm.from_amount}
                                                                onChange={(e) => setFxForm({ ...fxForm, from_amount: e.target.value })}
                                                                className="font-bold text-base text-emerald-800"
                                                            />
                                                        </Field>

                                                        <Field label={`Calculated Payout (${targetPayoutCurrency})`}>
                                                            <Input
                                                                disabled
                                                                value={formatMoney(fxCalculatedOut)}
                                                                className="font-extrabold text-base bg-slate-100 text-slate-900"
                                                            />
                                                        </Field>
                                                    </div>

                                                    {/* Quick Amount Preset Chips */}
                                                    <div className="flex items-center gap-1.5 pt-1">
                                                        <span className="text-[11px] text-slate-400 font-medium mr-1">Presets:</span>
                                                        {[20, 50, 100, 200, 500, 1000].map((amt) => (
                                                            <button
                                                                key={amt}
                                                                type="button"
                                                                onClick={() => setFxForm({ ...fxForm, from_amount: amt.toString() })}
                                                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-all cursor-pointer ${Number(fxForm.from_amount) === amt
                                                                    ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                                                                    : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-600"
                                                                    }`}
                                                            >
                                                                ${amt}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {fxCalculatedOut > drawerBalance && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs flex items-center gap-2">
                                                        <span className="text-base">⚠️</span>
                                                        <div>
                                                            <strong>Insufficient Till Cash:</strong> Payout amount ({formatMoney(fxCalculatedOut)} {targetPayoutCurrency}) exceeds available cash drawer balance ({formatMoney(drawerBalance)} {targetPayoutCurrency}). Request float replenishment from vault first.
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>🔐</span>
                                                                <span>Counter Authorization PIN *</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder="Enter counter security PIN..."
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                                                title={showTxPin ? "Hide PIN" : "Show PIN"}
                                                            >
                                                                {showTxPin ? "👁️" : "🙈"}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="pt-2">
                                                    <Button
                                                        variant="primary"
                                                        disabled={
                                                            !currentSession ||
                                                            currentSession.status !== "OPEN" ||
                                                            fxFromAmt <= 0 ||
                                                            fxCalculatedOut <= 0 ||
                                                            fxCalculatedOut > drawerBalance ||
                                                            postTxnMutation.isPending
                                                        }
                                                        onClick={() => {
                                                            const ref = generateRef("FX");
                                                            const roundedPayout = Math.round(fxCalculatedOut);
                                                            const initialBreakdown = calculateGreedyBreakdown(roundedPayout);
                                                            setModalDenomCounts(initialBreakdown);
                                                            setPendingCashTxn({
                                                                type: "FX",
                                                                amount: fxCalculatedOut,
                                                                currency_code: targetPayoutCurrency,
                                                                reference_number: ref,
                                                                fx_rate: fxRate,
                                                                fx_amount: fxFromAmt,
                                                                fx_currency_code: fxForm.from_currency,
                                                                client_name: fxForm.client_name || "Walk-in Customer",
                                                                description: `FX Exchange: Received ${fxFromAmt} ${fxForm.from_currency} @ ${fxRate} | Paid ${fxCalculatedOut} ${targetPayoutCurrency} | Client: ${fxForm.client_name || "Walk-in"} (${fxForm.client_id_number || "N/A"})`,
                                                            });
                                                            setShowCashDenomModal(true);
                                                        }}
                                                        className="w-full py-2.5 font-bold bg-indigo-600 hover:bg-indigo-700 shadow-sm"
                                                    >
                                                        💱 Execute FX Exchange (Pay {formatMoney(fxCalculatedOut)} ${targetPayoutCurrency})
                                                    </Button>
                                                </div>
                                            </div>

                                            <div className="lg:col-span-5 min-w-0 bg-indigo-50/60 p-4 rounded-xl border border-indigo-100 space-y-3 text-xs">
                                                <span className="font-bold text-indigo-900 block border-b border-indigo-200/60 pb-2">
                                                    💱 Exchange Conversion Voucher Preview
                                                </span>
                                                <div className="p-3 bg-white rounded-lg border border-indigo-100 space-y-2.5 shadow-2xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Customer Cash In:</span>
                                                        <strong className="text-emerald-700 font-bold font-mono text-sm">
                                                            {formatMoney(fxFromAmt)} {fxForm.from_currency}
                                                        </strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Live Rate Applied:</span>
                                                        <span className="font-mono font-semibold text-slate-800">
                                                            1 {fxForm.from_currency} = {formatMoney(fxRate)} {targetPayoutCurrency}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-500">Rate Source:</span>
                                                        <span className="text-[11px] font-medium text-indigo-700">{fxRateSource}</span>
                                                    </div>
                                                    <div className="flex justify-between pt-2 border-t border-slate-100">
                                                        <span className="text-slate-700 font-semibold">Net Payout to Client:</span>
                                                        <strong className="text-indigo-900 text-base font-black font-mono">
                                                            {formatMoney(fxCalculatedOut)} {targetPayoutCurrency}
                                                        </strong>
                                                    </div>
                                                </div>

                                                <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
                                                    <span className="text-[10px] text-slate-400 uppercase font-semibold">Teller Till Physical Cash Impact</span>
                                                    <div className="flex justify-between text-[11px]">
                                                        <span className="text-slate-500">Till Balance Before:</span>
                                                        <span className="font-semibold text-slate-800">{formatMoney(drawerBalance)} {targetPayoutCurrency}</span>
                                                    </div>
                                                    <div className="flex justify-between text-[11px] text-rose-700 font-bold">
                                                        <span>Till Balance After (-):</span>
                                                        <span>{formatMoney(Math.max(0, drawerBalance - fxCalculatedOut))} {targetPayoutCurrency}</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 4: VAULT TRANSFERS ─────────────────── */}
                                    {activeTab === "VAULT_TRANSFER" && canVaultTransfer && (
                                        <div className="space-y-4">
                                            {/* Workflow Header Banner */}
                                            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 rounded-2xl text-white shadow-md border border-slate-700/60 space-y-4">
                                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-700/60">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-2xl">🏦</span>
                                                            <h3 className="font-black text-lg text-white tracking-tight">Vault Transfers & Till Refill Dual-Control Protocol</h3>
                                                        </div>
                                                        <p className="text-xs text-slate-300 mt-1">
                                                            Structured 3-Stage Workflow: <strong>Request</strong> ➔ <strong>Supervisor Approval</strong> ➔ <strong>Physical Handover & Double-Entry Ledger Posting</strong>.
                                                        </p>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <Button
                                                            variant="primary"
                                                            size="sm"
                                                            disabled={Boolean(pendingRefillTransfer) || requestVaultTransferMutation.isPending}
                                                            onClick={() => {
                                                                if (pendingRefillTransfer) return;
                                                                setVaultTransferForm({
                                                                    vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
                                                                    direction: "VAULT_TO_DRAWER",
                                                                    amount: "",
                                                                    transfer_number: generateRef("VR"),
                                                                    reason: "Till Cash Float Refill Request",
                                                                });
                                                                setShowVaultTransferModal(true);
                                                            }}
                                                            className={
                                                                pendingRefillTransfer
                                                                    ? "bg-slate-700 text-slate-300 cursor-not-allowed opacity-80 text-xs font-semibold"
                                                                    : "bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-extrabold shadow-sm text-xs"
                                                            }
                                                            title={
                                                                pendingRefillTransfer
                                                                    ? `Float Refill #${pendingRefillTransfer.transfer_number} is already initiated and ${pendingRefillTransfer.status}. Multiple requests are blocked.`
                                                                    : "Request float refill from vault safe"
                                                            }
                                                        >
                                                            {pendingRefillTransfer
                                                                ? `⏳ Refill Pending (#${pendingRefillTransfer.transfer_number})`
                                                                : "⚡ Request Till Refill"}
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            disabled={Boolean(pendingSkimTransfer) || requestVaultTransferMutation.isPending}
                                                            onClick={() => {
                                                                if (pendingSkimTransfer) return;
                                                                setVaultTransferForm({
                                                                    vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
                                                                    direction: "DRAWER_TO_VAULT",
                                                                    amount: "",
                                                                    transfer_number: generateRef("VS"),
                                                                    reason: "Surplus Till Cash Skim to Vault",
                                                                });
                                                                setShowVaultTransferModal(true);
                                                            }}
                                                            className={
                                                                pendingSkimTransfer
                                                                    ? "bg-white/5 text-slate-400 border-white/10 cursor-not-allowed opacity-80 text-xs font-semibold"
                                                                    : "bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs font-semibold"
                                                            }
                                                            title={
                                                                pendingSkimTransfer
                                                                    ? `Cash Skim #${pendingSkimTransfer.transfer_number} is already initiated and ${pendingSkimTransfer.status}. Multiple requests are blocked.`
                                                                    : "Request surplus till cash skim to vault safe"
                                                            }
                                                        >
                                                            {pendingSkimTransfer
                                                                ? `⏳ Skim Pending (#${pendingSkimTransfer.transfer_number})`
                                                                : "📤 Request Cash Skim"}
                                                        </Button>
                                                    </div>
                                                </div>

                                                {/* 3-Stage Progress Pipeline */}
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            1
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">Stage 1: Request</span>
                                                            <span className="text-[10px] text-slate-400">Cashier requests till float or vault skim</span>
                                                        </div>
                                                    </div>

                                                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-indigo-400/20 text-indigo-300 border border-indigo-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            2
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">Stage 2: Supervisor Approval</span>
                                                            <span className="text-[10px] text-slate-400">Custodian verifies limits & authorizes</span>
                                                        </div>
                                                    </div>

                                                    <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            3
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">Stage 3: Physical Transfer</span>
                                                            <span className="text-[10px] text-slate-400">Cash handed over, balances update & GL posts</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Sub-Filters */}
                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {[
                                                        { key: "ALL", label: "All Transfers", count: vaultTransfers.length },
                                                        {
                                                            key: "REQUESTED",
                                                            label: "⏳ Pending Approval",
                                                            count: pendingRequestsCount,
                                                            activeCls: "bg-amber-500 text-slate-950 border-amber-500",
                                                        },
                                                        {
                                                            key: "APPROVED",
                                                            label: "🚀 Ready for Transfer",
                                                            count: approvedReadyCount,
                                                            activeCls: "bg-indigo-600 text-white border-indigo-600",
                                                        },
                                                        {
                                                            key: "COMPLETED",
                                                            label: "✅ Completed",
                                                            count: vaultTransfers.filter((vt) => vt.status === "COMPLETED" || vt.status === "EXECUTED").length,
                                                            activeCls: "bg-emerald-600 text-white border-emerald-600",
                                                        },
                                                        {
                                                            key: "REJECTED",
                                                            label: "❌ Rejected / Cancelled",
                                                            count: vaultTransfers.filter((vt) => vt.status === "REJECTED" || vt.status === "CANCELLED").length,
                                                            activeCls: "bg-rose-600 text-white border-rose-600",
                                                        },
                                                    ].map((f) => {
                                                        const isSelected = vaultFilter === f.key;
                                                        return (
                                                            <button
                                                                key={f.key}
                                                                type="button"
                                                                onClick={() => setVaultFilter(f.key as any)}
                                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition flex items-center gap-1.5 ${isSelected
                                                                    ? f.activeCls || "bg-indigo-600 text-white border-indigo-600 shadow-2xs"
                                                                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                                                    }`}
                                                            >
                                                                <span>{f.label}</span>
                                                                <span
                                                                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${isSelected ? "bg-black/20 text-inherit" : "bg-slate-200 text-slate-700"
                                                                        }`}
                                                                >
                                                                    {f.count}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                <span className="text-xs text-slate-500 font-medium">
                                                    Showing: <strong>{filteredVaultTransfers.length}</strong> of {vaultTransfers.length}
                                                </span>
                                            </div>

                                            {/* Transfers Table */}
                                            <div className="overflow-x-auto border border-slate-200 rounded-xl">
                                                <table className="w-full text-xs text-left">
                                                    <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                                                        <tr>
                                                            <th className="p-3">Ref #</th>
                                                            <th className="p-3">Type / Movement</th>
                                                            <th className="p-3 text-right">Amount</th>
                                                            <th className="p-3">Source & Destination</th>
                                                            <th className="p-3">Workflow Status</th>
                                                            <th className="p-3">Audit Trail / Approvals</th>
                                                            <th className="p-3 text-center">Dual-Control Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100">
                                                        {filteredVaultTransfers.map((vt) => {
                                                            const v = vaults.find((vault) => vault.id === vt.vault_id);
                                                            const d = drawers.find((drawer) => drawer.id === vt.drawer_id);
                                                            const isPending = vt.status === "REQUESTED" || vt.status === "PENDING";
                                                            const isApproved = vt.status === "APPROVED";
                                                            const isCompleted = vt.status === "COMPLETED" || vt.status === "EXECUTED";
                                                            const isRejected = vt.status === "REJECTED";
                                                            const isCancelled = vt.status === "CANCELLED";

                                                            const requester = staffUserMap.get(vt.requested_by || "");
                                                            const approver = staffUserMap.get(vt.approved_by || "");
                                                            const executor = staffUserMap.get(vt.executed_by || "");

                                                            return (
                                                                <tr key={vt.id} className="hover:bg-slate-50/80 transition">
                                                                    {/* Ref # */}
                                                                    <td className="p-3">
                                                                        <span className="font-mono font-bold text-slate-900 block">{vt.transfer_number}</span>
                                                                        <span className="text-[10px] text-slate-400">
                                                                            {new Date(vt.created_at || vt.transferred_at).toLocaleString([], {
                                                                                month: "short",
                                                                                day: "numeric",
                                                                                hour: "2-digit",
                                                                                minute: "2-digit",
                                                                            })}
                                                                        </span>
                                                                    </td>

                                                                    {/* Direction */}
                                                                    <td className="p-3">
                                                                        <span
                                                                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${vt.direction === "VAULT_TO_DRAWER"
                                                                                ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                                                                                : "bg-indigo-100 text-indigo-900 border border-indigo-300"
                                                                                }`}
                                                                        >
                                                                            <span>{vt.direction === "VAULT_TO_DRAWER" ? "📥" : "📤"}</span>
                                                                            <span>{vt.direction === "VAULT_TO_DRAWER" ? "Vault ➔ Till (Refill)" : "Till ➔ Vault (Skim)"}</span>
                                                                        </span>
                                                                        <span className="text-[10px] text-slate-500 block mt-0.5 truncate max-w-[180px]" title={vt.reason || ""}>
                                                                            {vt.reason || "Cash movement"}
                                                                        </span>
                                                                    </td>

                                                                    {/* Amount */}
                                                                    <td className="p-3 text-right">
                                                                        <strong className="text-sm font-black text-slate-900 block font-mono">
                                                                            {formatMoney(vt.amount)}
                                                                        </strong>
                                                                        <span className="text-[10px] font-bold text-slate-500 uppercase">{vt.currency_code}</span>
                                                                    </td>

                                                                    {/* Source & Destination */}
                                                                    <td className="p-3">
                                                                        <div className="space-y-0.5 text-[11px]">
                                                                            <div>
                                                                                <span className="text-slate-400">Vault: </span>
                                                                                <strong className="text-slate-700">{v ? `${v.name} (${v.code})` : "Master Vault"}</strong>
                                                                            </div>
                                                                            <div>
                                                                                <span className="text-slate-400">Drawer: </span>
                                                                                <strong className="text-slate-700">{d ? `${d.name} (${d.code})` : "Till Drawer"}</strong>
                                                                            </div>
                                                                        </div>
                                                                    </td>

                                                                    {/* Workflow Status */}
                                                                    <td className="p-3">
                                                                        {isPending && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                                                                                <span>⏳</span>
                                                                                <span>PENDING APPROVAL</span>
                                                                            </span>
                                                                        )}
                                                                        {isApproved && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                                                                <span>🚀</span>
                                                                                <span>APPROVED (READY)</span>
                                                                            </span>
                                                                        )}
                                                                        {isCompleted && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                                                                                <span>✅</span>
                                                                                <span>COMPLETED & POSTED</span>
                                                                            </span>
                                                                        )}
                                                                        {isRejected && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
                                                                                <span>❌</span>
                                                                                <span>REJECTED</span>
                                                                            </span>
                                                                        )}
                                                                        {isCancelled && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
                                                                                <span>🚫</span>
                                                                                <span>CANCELLED</span>
                                                                            </span>
                                                                        )}
                                                                    </td>

                                                                    {/* Audit Trail */}
                                                                    <td className="p-3">
                                                                        <div className="space-y-1 text-[10px] text-slate-500">
                                                                            {vt.requested_by && (
                                                                                <div>
                                                                                    <span className="text-slate-400">
                                                                                        {vt.direction === "DRAWER_TO_VAULT" ? "📤 Handed Over by: " : "Requested by: "}
                                                                                    </span>
                                                                                    <strong className="text-slate-800">
                                                                                        {requester?.employee_name || requester?.username || "Staff"}
                                                                                    </strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.approved_by && (
                                                                                <div className="text-indigo-800 font-medium">
                                                                                    <span className="text-indigo-600">
                                                                                        {vt.direction === "VAULT_TO_DRAWER" ? "⚡ Handed Over by: " : "Approved by: "}
                                                                                    </span>
                                                                                    <strong>{approver?.employee_name || approver?.username || "Supervisor"}</strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.executed_by && (
                                                                                <div className="text-emerald-800 font-medium">
                                                                                    <span className="text-emerald-600">📥 Confirmed Received by: </span>
                                                                                    <strong>{executor?.employee_name || executor?.username || "Cashier"}</strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.denominations && Object.keys(vt.denominations).length > 0 && (
                                                                                <div className="mt-1 pt-1 border-t border-slate-200">
                                                                                    <span className="font-bold text-slate-700 block mb-0.5">💵 Verified Notes & Coins:</span>
                                                                                    <div className="flex flex-wrap gap-1">
                                                                                        {Object.entries(vt.denominations)
                                                                                            .filter(([, qty]) => Number(qty) > 0)
                                                                                            .map(([denom, qty]) => (
                                                                                                <span
                                                                                                    key={denom}
                                                                                                    className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold"
                                                                                                >
                                                                                                    {denom}×{qty}
                                                                                                </span>
                                                                                            ))}
                                                                                    </div>
                                                                                </div>
                                                                            )}
                                                                            {isRejected && vt.rejection_reason && (
                                                                                <div className="text-rose-700 bg-rose-50 p-1 rounded border border-rose-200 mt-1 max-w-[200px] truncate" title={vt.rejection_reason}>
                                                                                    <strong>Reason:</strong> {vt.rejection_reason}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </td>

                                                                    {/* Actions */}
                                                                    {/* Actions */}
                                                                    <td className="p-3 text-center">
                                                                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                                                            {/* Step 2: Approve / Handover / Accept for Pending Requests */}
                                                                            {isPending && (
                                                                                <>
                                                                                    {vt.direction === "VAULT_TO_DRAWER" ? (
                                                                                        /* Refill: Supervisor does Cash Handover */
                                                                                        vt.requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed"
                                                                                                title="Dual-Control: You requested this float refill. A supervisor must perform cash handover."
                                                                                            >
                                                                                                🔒 Awaiting Supervisor Handover
                                                                                            </span>
                                                                                        ) : canApproveShift ? (
                                                                                            <>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={approveVaultTransferMutation.isPending}
                                                                                                    onClick={() => {
                                                                                                        if (confirm(`Approve float refill and perform cash handover for ${vt.transfer_number} (${formatMoney(vt.amount)} ${vt.currency_code}) to cashier?`)) {
                                                                                                            approveVaultTransferMutation.mutate({ transferId: vt.id });
                                                                                                        }
                                                                                                    }}
                                                                                                    className="px-2.5 py-1 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white rounded font-bold transition shadow-xs disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                                                                                                    title="Supervisor Dual-Control: Approve & Hand Over Cash from Vault to Teller"
                                                                                                >
                                                                                                    <span>⚡ Approve & Hand Over Cash</span>
                                                                                                </button>

                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={rejectVaultTransferMutation.isPending}
                                                                                                    onClick={() => {
                                                                                                        setRejectTransferItem(vt);
                                                                                                        setRejectReason("");
                                                                                                        setShowRejectModal(true);
                                                                                                    }}
                                                                                                    className="px-2 py-1 text-[11px] bg-rose-50 hover:bg-rose-100 text-rose-700 rounded font-semibold border border-rose-200 transition cursor-pointer"
                                                                                                    title="Reject Transfer Request"
                                                                                                >
                                                                                                    ❌ Reject
                                                                                                </button>
                                                                                            </>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-amber-50 text-amber-700 rounded font-medium border border-amber-200">
                                                                                                ⏳ Awaiting Supervisor Handover
                                                                                            </span>
                                                                                        )
                                                                                    ) : (
                                                                                        /* Skim: Teller has handed over cash; Supervisor must accept & confirm notes/coins received at Vault */
                                                                                        vt.requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed"
                                                                                                title="Dual-Control: You initiated this surplus cash skim. An independent vault supervisor must accept and verify physical cash at the vault safe."
                                                                                            >
                                                                                                🔒 Dual-Control: Initiator cannot accept
                                                                                            </span>
                                                                                        ) : canApproveShift ? (
                                                                                            <>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={executeVaultTransferMutation.isPending}
                                                                                                    onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                    className="px-2.5 py-1 text-[11px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                    title="Supervisor: Accept surplus cash at vault safe and verify physical notes/coins received"
                                                                                                >
                                                                                                    <span>📥 Accept at Vault & Verify Notes</span>
                                                                                                </button>

                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={rejectVaultTransferMutation.isPending}
                                                                                                    onClick={() => {
                                                                                                        setRejectTransferItem(vt);
                                                                                                        setRejectReason("");
                                                                                                        setShowRejectModal(true);
                                                                                                    }}
                                                                                                    className="px-2 py-1 text-[11px] bg-rose-50 hover:bg-rose-100 text-rose-700 rounded font-semibold border border-rose-200 transition cursor-pointer"
                                                                                                    title="Reject Skim Request"
                                                                                                >
                                                                                                    ❌ Reject
                                                                                                </button>
                                                                                            </>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-amber-50 text-amber-800 rounded font-semibold border border-amber-200 flex items-center gap-1">
                                                                                                <span>📤 Handed Over</span>
                                                                                                <span className="font-normal text-slate-500">— Awaiting Vault Receipt</span>
                                                                                            </span>
                                                                                        )
                                                                                    )}

                                                                                    <button
                                                                                        type="button"
                                                                                        disabled={cancelVaultTransferMutation.isPending}
                                                                                        onClick={() => {
                                                                                            if (confirm(`Cancel transfer request ${vt.transfer_number}?`)) {
                                                                                                cancelVaultTransferMutation.mutate(vt.id);
                                                                                            }
                                                                                        }}
                                                                                        className="px-2 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-600 rounded transition cursor-pointer"
                                                                                        title="Cancel Request"
                                                                                    >
                                                                                        Cancel
                                                                                    </button>
                                                                                </>
                                                                            )}

                                                                            {/* Step 3: Physical Transfer Execution / Receipt Confirmation for Approved Refill */}
                                                                            {isApproved && (
                                                                                <>
                                                                                    {vt.direction === "VAULT_TO_DRAWER" ? (
                                                                                        /* Refill: Teller receives into drawer and verifies notes/coins */
                                                                                        vt.approved_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed"
                                                                                                title="Dual-Control: You approved and handed over this cash float. The receiving cashier must count and confirm receipt into their drawer."
                                                                                            >
                                                                                                🔒 Dual-Control: Approver cannot confirm receipt
                                                                                            </span>
                                                                                        ) : (isMyDrawer || vt.drawer_id === activeDrawer?.id || (!canApproveShift && user?.id === activeDrawer?.assigned_user_id)) ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={executeVaultTransferMutation.isPending}
                                                                                                onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                className="px-3 py-1.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-black transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                title="Teller: Count and confirm physical notes received into till drawer"
                                                                                            >
                                                                                                <span>📥 Receive into Till & Verify Notes</span>
                                                                                            </button>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-emerald-50 text-emerald-800 rounded font-medium border border-emerald-200 flex items-center gap-1">
                                                                                                <span>⚡ Cash Handed Over</span>
                                                                                                <span className="text-slate-500">— Awaiting Teller Confirmation</span>
                                                                                            </span>
                                                                                        )
                                                                                    ) : (
                                                                                        /* Skim already approved: Supervisor accepts at vault safe */
                                                                                        vt.requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 rounded font-semibold border border-slate-200 cursor-not-allowed"
                                                                                                title="Dual-Control: You initiated this surplus cash skim. An independent vault supervisor must confirm notes at vault safe."
                                                                                            >
                                                                                                🔒 Dual-Control: Initiator cannot accept
                                                                                            </span>
                                                                                        ) : canApproveShift ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={executeVaultTransferMutation.isPending}
                                                                                                onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                className="px-3 py-1.5 text-[11px] bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-black transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                title="Supervisor: Count and confirm physical notes received into master vault safe"
                                                                                            >
                                                                                                <span>📥 Receive at Vault & Verify Notes</span>
                                                                                            </button>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-indigo-50 text-indigo-800 rounded font-medium border border-indigo-200">
                                                                                                ⏳ Awaiting Vault Safe Confirmation
                                                                                            </span>
                                                                                        )
                                                                                    )}
                                                                                </>
                                                                            )}

                                                                            {/* Completed state indicator */}
                                                                            {isCompleted && (
                                                                                <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                                                                                    <span>✨ Settled</span>
                                                                                </span>
                                                                            )}

                                                                            {/* Rejected / Cancelled */}
                                                                            {(isRejected || isCancelled) && (
                                                                                <span className="text-[11px] text-slate-400 font-medium">Closed</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}

                                                        {filteredVaultTransfers.length === 0 && (
                                                            <tr>
                                                                <td colSpan={7} className="p-10 text-center text-slate-400 space-y-2">
                                                                    <div className="text-3xl">🏦</div>
                                                                    <div className="font-semibold text-slate-600 text-xs">
                                                                        No vault transfers match the current filter.
                                                                    </div>
                                                                    <div className="text-[11px]">
                                                                        Use the buttons above to request a till float refill or cash skim.
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 5: SHIFT JOURNAL ─────────────────── */}
                                    {activeTab === "JOURNAL" && canViewJournal && (
                                        <div className="space-y-4">
                                            {/* Header & Mode Context */}
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h3 className="font-bold text-slate-900 text-base">📜 Shift Transaction Journal</h3>
                                                        {isSupervisor && journalScope === "ALL_TELLERS" ? (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                🌐 Supervisory Live Feed (All Tellers & Tills)
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                                                🏧 Drawer: {activeDrawer?.code || "Current Till"}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                        {isSupervisor && journalScope === "ALL_TELLERS"
                                                            ? "Real-time auditing across all branch tellers and cash drawers."
                                                            : "Chronological transaction ledger and physical cash movements for this till drawer."}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] })}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition shadow-xs"
                                                        title="Refresh live transactions feed"
                                                    >
                                                        <span>🔄</span>
                                                        <span>Refresh</span>
                                                    </button>
                                                    <span className="text-xs text-slate-600 font-semibold bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                                                        Total: <strong className="text-slate-900">{transactions.length}</strong>
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Shift Journal KPI Stat Cards */}
                                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                                <div className="p-3 bg-white border border-slate-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-slate-500">Total Movements</div>
                                                    <div className="text-lg font-black text-slate-900 mt-0.5">{transactions.length}</div>
                                                    <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-2">
                                                        <span className="text-emerald-600 font-medium">{transactions.filter(t => t.status === "COMPLETED" && t.reversal_status !== "PENDING_APPROVAL").length} Active</span>
                                                        <span>•</span>
                                                        <span className="text-rose-600 font-medium">{transactions.filter(t => t.status === "REVERSED" || t.reversal_status === "APPROVED").length} Reversed</span>
                                                        {transactions.some(t => t.reversal_status === "PENDING_APPROVAL") && (
                                                            <>
                                                                <span>•</span>
                                                                <span className="text-amber-600 font-bold animate-pulse">
                                                                    {transactions.filter(t => t.reversal_status === "PENDING_APPROVAL").length} Pending Approval
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-emerald-800 flex items-center justify-between">
                                                        <span>Total Cash IN</span>
                                                        <span className="text-xs">📥</span>
                                                    </div>
                                                    <div className="text-lg font-black text-emerald-700 mt-0.5">
                                                        +{formatMoney(
                                                            transactions
                                                                .filter(t => t.direction === "IN" && t.status === "COMPLETED")
                                                                .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-emerald-600 mt-1 font-medium">Deposits, FX, Float Ins</div>
                                                </div>

                                                <div className="p-3 bg-rose-50/50 border border-rose-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-rose-800 flex items-center justify-between">
                                                        <span>Total Cash OUT</span>
                                                        <span className="text-xs">📤</span>
                                                    </div>
                                                    <div className="text-lg font-black text-rose-700 mt-0.5">
                                                        -{formatMoney(
                                                            transactions
                                                                .filter(t => t.direction === "OUT" && t.status === "COMPLETED")
                                                                .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-rose-600 mt-1 font-medium">Withdrawals, Skims, FX Outs</div>
                                                </div>

                                                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-slate-600 flex items-center justify-between">
                                                        <span>Net Journal Position</span>
                                                        <span className="text-xs">⚖️</span>
                                                    </div>
                                                    {(() => {
                                                        const inSum = transactions
                                                            .filter(t => t.direction === "IN" && t.status === "COMPLETED")
                                                            .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
                                                        const outSum = transactions
                                                            .filter(t => t.direction === "OUT" && t.status === "COMPLETED")
                                                            .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
                                                        const net = inSum - outSum;
                                                        return (
                                                            <>
                                                                <div className={`text-lg font-black mt-0.5 ${net >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                                                                    {net >= 0 ? "+" : ""}{formatMoney(net)}
                                                                </div>
                                                                <div className="text-[10px] text-slate-400 mt-1 font-medium">Net drawer liquidity flow</div>
                                                            </>
                                                        );
                                                    })()}
                                                </div>
                                            </div>

                                            {/* Dual-Control Maker-Checker Reversal Approval Alert Banner */}
                                            {transactions.some(t => t.reversal_status === "PENDING_APPROVAL") && (
                                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between shadow-xs animate-fade-in">
                                                    <div className="flex items-center gap-2.5">
                                                        <span className="text-xl">⚠️</span>
                                                        <div>
                                                            <div className="text-xs font-bold text-amber-900">
                                                                Dual-Control Approval Queue: {transactions.filter(t => t.reversal_status === "PENDING_APPROVAL").length} Counter Reversal Request(s) Pending Supervisor Authorization
                                                            </div>
                                                            <div className="text-[11px] text-amber-700">
                                                                {isSupervisor
                                                                    ? "Review and authorize or reject counter transaction reversals submitted by branch tellers."
                                                                    : "Your reversal request has been queued. A branch supervisor must authorize it before balances update."}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setJournalStatusFilter(journalStatusFilter === "PENDING_APPROVAL" ? "ALL" : "PENDING_APPROVAL")}
                                                        className="px-2.5 py-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1"
                                                    >
                                                        <span>{journalStatusFilter === "PENDING_APPROVAL" ? "Show All Txns" : "Filter Pending Queue"}</span>
                                                    </button>
                                                </div>
                                            )}

                                            {/* Control Bar: Supervisory Drawer Scope, Shift Timeline, Filters & Search */}
                                            <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3 space-y-3">
                                                <div className="flex flex-wrap items-center justify-between gap-2.5">
                                                    {/* Left Controls: Supervisory Scope & Shift Filter */}
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {/* Supervisory Scope Selector */}
                                                        {isSupervisor && (
                                                            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalScope("ALL_TELLERS")}
                                                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalScope === "ALL_TELLERS"
                                                                        ? "bg-slate-900 text-white shadow-xs"
                                                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                                                                        }`}
                                                                >
                                                                    🌐 All Tellers & Tills
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalScope("SELECTED_DRAWER")}
                                                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalScope === "SELECTED_DRAWER"
                                                                        ? "bg-slate-900 text-white shadow-xs"
                                                                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                                                                        }`}
                                                                >
                                                                    🏧 This Till ({activeDrawer?.code || "Selected"})
                                                                </button>
                                                            </div>
                                                        )}

                                                        {/* Shift Scope Toggle */}
                                                        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs">
                                                            <button
                                                                type="button"
                                                                onClick={() => setJournalShiftScope("ALL_SHIFTS")}
                                                                className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalShiftScope === "ALL_SHIFTS"
                                                                    ? "bg-indigo-600 text-white shadow-xs"
                                                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                                                                    }`}
                                                            >
                                                                📅 All Shift Records
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setJournalShiftScope("ACTIVE_SHIFT")}
                                                                className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalShiftScope === "ACTIVE_SHIFT"
                                                                    ? "bg-indigo-600 text-white shadow-xs"
                                                                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                                                                    }`}
                                                                title={currentSession ? `Filter by active shift #${currentSession.session_number}` : "No active open shift"}
                                                            >
                                                                ⚡ Current Shift {currentSession ? `(#${currentSession.session_number})` : ""}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {/* Right Controls: Status filter, Type filter & Search */}
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <select
                                                            value={journalStatusFilter}
                                                            onChange={(e) => setJournalStatusFilter(e.target.value)}
                                                            className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 shadow-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                                                        >
                                                            <option value="ALL">All Statuses</option>
                                                            <option value="COMPLETED">✅ Completed</option>
                                                            <option value="PENDING_APPROVAL">⏳ Pending Reversal Approval</option>
                                                            <option value="REVERSED">↩️ Reversed</option>
                                                        </select>

                                                        <select
                                                            value={journalTxnTypeFilter}
                                                            onChange={(e) => setJournalTxnTypeFilter(e.target.value)}
                                                            className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 font-medium text-slate-700 shadow-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                                                        >
                                                            <option value="ALL">All Transaction Types</option>
                                                            <option value="DEPOSIT">💰 Cash Deposit</option>
                                                            <option value="WITHDRAWAL">💸 Cash Withdrawal</option>
                                                            <option value="CASH_EXCHANGE">💱 Foreign FX Exchange</option>
                                                            <option value="VAULT_IN">🏦 Vault Refill (Float)</option>
                                                            <option value="VAULT_OUT">📤 Vault Transfer (Skim)</option>
                                                            <option value="LOAN_REPAYMENT">📋 Loan Repayment</option>
                                                            <option value="FEE_COLLECTION">🏷️ Fee Collection</option>
                                                            <option value="MISCELLANEOUS">⚙️ Miscellaneous</option>
                                                        </select>

                                                        <div className="relative min-w-[220px]">
                                                            <input
                                                                type="text"
                                                                value={journalSearchQuery}
                                                                onChange={(e) => setJournalSearchQuery(e.target.value)}
                                                                placeholder="Search ref, cashier, till, note..."
                                                                className="w-full text-xs bg-white border border-slate-300 rounded-lg pl-8 pr-7 py-1.5 text-slate-800 placeholder-slate-400 shadow-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                                                            />
                                                            <span className="absolute left-2.5 top-2 text-slate-400 text-xs">🔍</span>
                                                            {journalSearchQuery && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalSearchQuery("")}
                                                                    className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 text-xs"
                                                                >
                                                                    ✕
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Transaction Table */}
                                            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
                                                <table className="w-full text-xs text-left">
                                                    <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                                                        <tr>
                                                            <th className="p-3">Ref #</th>
                                                            <th className="p-3">Till Drawer</th>
                                                            <th className="p-3">Cashier / Teller</th>
                                                            <th className="p-3">Type</th>
                                                            <th className="p-3">Direction</th>
                                                            <th className="p-3 text-right">Amount</th>
                                                            <th className="p-3">Narrative</th>
                                                            <th className="p-3">Status</th>
                                                            <th className="p-3">Date / Time</th>
                                                            <th className="p-3 text-center">Actions</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-100">
                                                        {transactions.map((txn) => {
                                                            const drawer = drawerMap.get(txn.drawer_id);
                                                            const drawerName = txn.drawer_name || drawer?.name || "Till Drawer";
                                                            const drawerCode = txn.drawer_code || drawer?.code || "";
                                                            const staffUser = drawer?.assigned_user_id ? staffUserMap.get(drawer.assigned_user_id) : null;
                                                            const cashierName = txn.teller_name || staffUser?.full_name || staffUser?.username || "Cashier";

                                                            return (
                                                                <tr key={txn.id} className="hover:bg-slate-50/80 transition-colors">
                                                                    <td className="p-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                                                                        {txn.reference_number}
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex flex-col">
                                                                            <span className="font-semibold text-slate-800">{drawerName}</span>
                                                                            {drawerCode && (
                                                                                <span className="text-[10px] font-mono text-slate-500">{drawerCode}</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex items-center gap-1.5">
                                                                            <span className="w-5 h-5 rounded-full bg-slate-100 border border-slate-300 flex items-center justify-center text-[10px] text-slate-600 font-bold">
                                                                                👤
                                                                            </span>
                                                                            <span className="font-medium text-slate-700">{cashierName}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                                                                            {txn.transaction_type}
                                                                        </span>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <span
                                                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${txn.direction === "IN"
                                                                                ? "bg-emerald-100 text-emerald-800"
                                                                                : "bg-rose-100 text-rose-800"
                                                                                }`}
                                                                        >
                                                                            {txn.direction === "IN" ? "📥 IN (+)" : "📤 OUT (-)"}
                                                                        </span>
                                                                    </td>
                                                                    <td className={`p-3 text-right font-extrabold whitespace-nowrap ${txn.direction === "IN" ? "text-emerald-700" : "text-rose-700"}`}>
                                                                        {txn.direction === "IN" ? "+" : "-"}{formatMoney(txn.amount)} {txn.currency_code}
                                                                    </td>
                                                                    <td className="p-3 text-slate-600 max-w-xs truncate" title={txn.description || "Counter Movement"}>
                                                                        {txn.description || "Counter Movement"}
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex flex-col gap-1 items-start">
                                                                            {txn.status === "REVERSED" || txn.reversal_status === "APPROVED" ? (
                                                                                <Badge color="red">REVERSED</Badge>
                                                                            ) : txn.reversal_status === "PENDING_APPROVAL" ? (
                                                                                <>
                                                                                    <Badge color="amber">⏳ PENDING APPROVAL</Badge>
                                                                                    <span className="text-[10px] text-amber-700 font-medium">Reversal Requested</span>
                                                                                </>
                                                                            ) : txn.reversal_status === "REJECTED" ? (
                                                                                <>
                                                                                    <Badge color="green">COMPLETED</Badge>
                                                                                    <Badge color="gray" className="text-[10px]">❌ Reversal Rejected</Badge>
                                                                                </>
                                                                            ) : (
                                                                                <Badge color={txn.status === "COMPLETED" ? "green" : "gray"}>
                                                                                    {txn.status}
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap text-slate-500">
                                                                        <div className="flex flex-col text-[11px]">
                                                                            <span className="font-medium text-slate-700">
                                                                                {new Date(txn.posted_at || txn.created_at || "").toLocaleDateString([], {
                                                                                    month: "short",
                                                                                    day: "numeric",
                                                                                    year: "numeric",
                                                                                })}
                                                                            </span>
                                                                            <span className="text-[10px] text-slate-400 font-mono">
                                                                                {new Date(txn.posted_at || txn.created_at || "").toLocaleTimeString([], {
                                                                                    hour: "2-digit",
                                                                                    minute: "2-digit",
                                                                                })}
                                                                            </span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 text-center whitespace-nowrap">
                                                                        <div className="flex items-center justify-center gap-1.5">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setReceiptTxn(txn);
                                                                                    setShowReceiptModal(true);
                                                                                }}
                                                                                className="px-2.5 py-1 text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition font-semibold"
                                                                                title="Print Voucher Receipt"
                                                                            >
                                                                                🧾 Slip
                                                                            </button>
                                                                            {txn.status === "COMPLETED" && (
                                                                                <>
                                                                                    {txn.reversal_status === "PENDING_APPROVAL" ? (
                                                                                        txn.reversal_requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-slate-100 text-slate-500 border border-slate-200 rounded-md font-semibold inline-flex items-center gap-1 cursor-not-allowed"
                                                                                                title="Dual-Control: You initiated this reversal request. Another supervisor must review and authorize it."
                                                                                            >
                                                                                                🔒 Initiator cannot approve
                                                                                            </span>
                                                                                        ) : isSupervisor ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => openReversalModal(txn)}
                                                                                                className="px-2.5 py-1 text-[11px] bg-amber-500 hover:bg-amber-600 text-white rounded-md transition font-semibold cursor-pointer shadow-xs flex items-center gap-1"
                                                                                                title="Review & Authorize Reversal"
                                                                                            >
                                                                                                <span>🔍</span> Review Reversal
                                                                                            </button>
                                                                                        ) : (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-amber-50 text-amber-800 border border-amber-200 rounded-md font-semibold inline-flex items-center gap-1"
                                                                                                title={txn.reversal_reason ? `Reason: ${txn.reversal_reason}` : "Awaiting supervisor sign-off"}
                                                                                            >
                                                                                                <span>⏳</span> In Review
                                                                                            </span>
                                                                                        )
                                                                                    ) : (
                                                                                        (isSupervisor || canReverseTransaction) && (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => openReversalModal(txn)}
                                                                                                className="px-2.5 py-1 text-[11px] bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/60 rounded-md transition font-semibold cursor-pointer flex items-center gap-1"
                                                                                                title={isSupervisor ? "Direct Reversal (Supervisor Override)" : "Submit Reversal Request for Supervisor Approval"}
                                                                                            >
                                                                                                <span>↩️</span> {isSupervisor ? "Reverse" : "Request Reversal"}
                                                                                            </button>
                                                                                        )
                                                                                    )}
                                                                                </>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}

                                                        {transactions.length === 0 && (
                                                            <tr>
                                                                <td colSpan={10} className="p-12 text-center text-slate-400 space-y-2">
                                                                    <div className="text-3xl">📜</div>
                                                                    <div className="font-bold text-slate-700 text-sm">
                                                                        No Shift Transactions Found
                                                                    </div>
                                                                    <div className="text-xs text-slate-500 max-w-md mx-auto">
                                                                        {journalShiftScope === "ACTIVE_SHIFT"
                                                                            ? "No transactions have been recorded in the current active shift yet. Try switching to 'All Shift Records' to inspect past drawer movements."
                                                                            : "No counter movements match the current filter or search criteria."}
                                                                    </div>
                                                                    {(journalSearchQuery || journalTxnTypeFilter !== "ALL" || journalShiftScope === "ACTIVE_SHIFT") && (
                                                                        <div className="pt-2">
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setJournalSearchQuery("");
                                                                                    setJournalTxnTypeFilter("ALL");
                                                                                    setJournalShiftScope("ALL_SHIFTS");
                                                                                }}
                                                                                className="px-3 py-1 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                                                                            >
                                                                                Clear Filters & Show All Movements
                                                                            </button>
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </>
            )}

            {/* ═══════════════════ MODAL 1: OPEN SHIFT ═══════════════════ */}
            <Modal
                open={showOpenShiftModal}
                onClose={() => setShowOpenShiftModal(false)}
                title="🔑 Start Shift / Open Teller Till"
                size="2xl"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                        <div>
                            Opening drawer <strong>{activeDrawer?.name} ({activeDrawer?.code})</strong> for cashier <strong>{user?.username}</strong>.
                        </div>
                        {latestRefill && (
                            <div className="text-[11px] text-emerald-700 flex items-center gap-1.5 pt-1 border-t border-emerald-200">
                                <span>🏦</span>
                                <span>
                                    <strong>Verified Float Refill #{latestRefill.transfer_number}:</strong> {formatMoney(latestRefill.amount)} {activeDrawer?.currency_code} ({latestRefill.status})
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Shift Session Number">
                            <Input
                                value={openShiftForm.session_number}
                                onChange={(e) => setOpenShiftForm({ ...openShiftForm, session_number: e.target.value })}
                                className="font-mono font-bold"
                            />
                        </Field>
                        <Field label={`Opening Cash Float (${activeDrawer?.currency_code || "RWF"})`}>
                            <Input
                                type="number"
                                step="0.01"
                                value={openShiftForm.opening_balance}
                                onChange={(e) => setOpenShiftForm({ ...openShiftForm, opening_balance: parseFloat(e.target.value) || 0 })}
                                className="font-bold text-base text-emerald-800"
                            />
                        </Field>
                    </div>

                    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-800">💵 Physical Float Denomination Count</span>
                            <span className="font-extrabold text-indigo-700">
                                Counted: {formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs max-h-48 overflow-y-auto p-1">
                            {denominations.map((d) => (
                                <div key={d.id} className="p-2 bg-white rounded-lg border border-slate-200 space-y-1">
                                    <span className="text-[11px] font-bold text-slate-800 block">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                    <input
                                        type="number"
                                        min="0"
                                        placeholder="Qty"
                                        value={denomQuantities[d.id] || ""}
                                        onChange={(e) => {
                                            const val = parseInt(e.target.value) || 0;
                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                        }}
                                        className="w-full text-xs p-1 border border-slate-300 rounded font-bold text-center"
                                    />
                                    <span className="text-[10px] text-slate-400 block text-right">
                                        = {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                    </span>
                                </div>
                            ))}
                        </div>

                        {calculatedDenomTotal > 0 && (
                            <button
                                type="button"
                                onClick={() => setOpenShiftForm({ ...openShiftForm, opening_balance: calculatedDenomTotal })}
                                className="text-[11px] text-indigo-700 font-bold hover:underline"
                            >
                                ↳ Use Counted Total ({formatMoney(calculatedDenomTotal)}) as Opening Float
                            </button>
                        )}
                    </div>

                    <Field label="Shift Notes">
                        <Input
                            value={openShiftForm.notes}
                            onChange={(e) => setOpenShiftForm({ ...openShiftForm, notes: e.target.value })}
                        />
                    </Field>

                    {/* Counter PIN Security Verification */}
                    {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                        <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                    <span>🔐</span>
                                    <span>Counter Authorization PIN *</span>
                                </span>
                                <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                            </div>
                            <div className="relative">
                                <Input
                                    type={showTxPin ? "text" : "password"}
                                    placeholder="Enter counter security PIN..."
                                    value={counterPin}
                                    onChange={(e) => setCounterPin(e.target.value)}
                                    className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowTxPin(!showTxPin)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                    title={showTxPin ? "Hide PIN" : "Show PIN"}
                                >
                                    {showTxPin ? "👁️" : "🙈"}
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button variant="ghost" onClick={() => setShowOpenShiftModal(false)}>
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            disabled={openShiftMutation.isPending || !openShiftForm.session_number}
                            onClick={() => openShiftMutation.mutate(openShiftForm)}
                            className="bg-emerald-600 hover:bg-emerald-700 font-bold"
                        >
                            {openShiftMutation.isPending ? "Opening Shift..." : "Confirm & Open Shift"}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 2: CLOSE SHIFT & RECONCILIATION ═══════════════════ */}
            <Modal
                open={showCloseShiftModal}
                onClose={() => setShowCloseShiftModal(false)}
                title="🔒 End Shift & Till Cash Reconciliation"
                size="2xl"
            >
                {currentSession && (
                    <div className="space-y-4">
                        {(() => {
                            const expected =
                                Number(currentSession.opening_balance) +
                                Number(currentSession.total_cash_in) -
                                Number(currentSession.total_cash_out);
                            const counted = closeShiftForm.counted_balance;
                            const diff = counted - expected;
                            const isBalanced = Math.abs(diff) < 0.01;

                            return (
                                <>
                                    <div className="grid grid-cols-3 gap-3 text-xs">
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-slate-500 block text-[11px]">System Expected Balance</span>
                                            <strong className="text-base text-slate-900 font-black block mt-0.5">
                                                {formatMoney(expected)} {currentSession.currency_code}
                                            </strong>
                                        </div>
                                        <div className="p-3 bg-indigo-50 rounded-xl border border-indigo-200">
                                            <span className="text-indigo-700 block text-[11px] font-medium">Physical Counted Cash</span>
                                            <strong className="text-base text-indigo-900 font-black block mt-0.5">
                                                {formatMoney(counted)} {currentSession.currency_code}
                                            </strong>
                                        </div>
                                        <div className={`p-3 rounded-xl border ${isBalanced ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
                                            <span className={`block text-[11px] font-medium ${isBalanced ? "text-emerald-700" : "text-rose-700"}`}>
                                                Reconciliation Status
                                            </span>
                                            <strong className={`text-base font-black block mt-0.5 ${isBalanced ? "text-emerald-900" : "text-rose-900"}`}>
                                                {isBalanced ? "✅ BALANCED (0.00)" : diff > 0 ? `🟡 OVERAGE (+${formatMoney(diff)})` : `🔴 SHORTAGE (${formatMoney(diff)})`}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-slate-800">💵 Physical Denomination Closing Count</span>
                                            <span className="font-extrabold text-indigo-700">
                                                Sum: {formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs max-h-48 overflow-y-auto p-1">
                                            {denominations.map((d) => (
                                                <div key={d.id} className="p-2 bg-white rounded-lg border border-slate-200 space-y-1">
                                                    <span className="text-[11px] font-bold text-slate-800 block">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        placeholder="Qty"
                                                        value={denomQuantities[d.id] || ""}
                                                        onChange={(e) => {
                                                            const val = parseInt(e.target.value) || 0;
                                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                                        }}
                                                        className="w-full text-xs p-1 border border-slate-300 rounded font-bold text-center"
                                                    />
                                                    <span className="text-[10px] text-slate-400 block text-right">
                                                        = {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>

                                        {calculatedDenomTotal > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setCloseShiftForm({ ...closeShiftForm, counted_balance: calculatedDenomTotal })}
                                                className="text-[11px] text-indigo-700 font-bold hover:underline"
                                            >
                                                ↳ Set Counted Total ({formatMoney(calculatedDenomTotal)}) as Physical Balance
                                            </button>
                                        )}
                                    </div>

                                    {/* Strict Zero-Balance Notice & Repatriation Action */}
                                    {drawerBalance > 0.01 && (
                                        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 space-y-2">
                                            <div className="flex items-start gap-2">
                                                <span className="text-base">⚠️</span>
                                                <div>
                                                    <strong className="block font-bold">Cash Repatriation Required Before Closing</strong>
                                                    <p className="text-[11px] text-amber-800 mt-0.5">
                                                        Till currently holds <strong>{formatMoney(drawerBalance)} {currentSession.currency_code}</strong>. Shift cannot be closed while the till still has a cash balance. All funds must be returned to the master vault safe.
                                                    </p>
                                                </div>
                                            </div>
                                            {canVaultTransfer && (
                                                <Button
                                                    size="sm"
                                                    variant="primary"
                                                    onClick={() => {
                                                        setShowCloseShiftModal(false);
                                                        setVaultTransferForm({
                                                            vault_id: activeDrawer?.vault_id || vaults[0]?.id || "",
                                                            direction: "DRAWER_TO_VAULT",
                                                            amount: drawerBalance.toString(),
                                                            transfer_number: generateRef("VS"),
                                                            reason: "End-of-Shift Cash Return to Branch Vault Safe",
                                                        });
                                                        setShowVaultTransferModal(true);
                                                    }}
                                                    className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs py-1.5 cursor-pointer"
                                                >
                                                    ⚡ Repatriate {formatMoney(drawerBalance)} {currentSession.currency_code} to Master Vault
                                                </Button>
                                            )}
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label="Physical Counted Balance">
                                            <Input
                                                type="number"
                                                step="0.01"
                                                value={closeShiftForm.counted_balance}
                                                onChange={(e) => setCloseShiftForm({ ...closeShiftForm, counted_balance: parseFloat(e.target.value) || 0 })}
                                                className="font-bold text-base text-indigo-900"
                                            />
                                        </Field>
                                        <Field label="Reconciliation / Closing Notes">
                                            <Input
                                                value={closeShiftForm.notes}
                                                onChange={(e) => setCloseShiftForm({ ...closeShiftForm, notes: e.target.value })}
                                            />
                                        </Field>
                                    </div>

                                    {/* Counter PIN Security Verification */}
                                    {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                        <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                            <div className="flex items-center justify-between text-xs">
                                                <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                    <span>🔐</span>
                                                    <span>Counter Authorization PIN *</span>
                                                </span>
                                                <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                            </div>
                                            <div className="relative">
                                                <Input
                                                    type={showTxPin ? "text" : "password"}
                                                    placeholder="Enter counter security PIN..."
                                                    value={counterPin}
                                                    onChange={(e) => setCounterPin(e.target.value)}
                                                    className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowTxPin(!showTxPin)}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                                    title={showTxPin ? "Hide PIN" : "Show PIN"}
                                                >
                                                    {showTxPin ? "👁️" : "🙈"}
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                        <Button variant="ghost" onClick={() => setShowCloseShiftModal(false)}>
                                            Cancel
                                        </Button>
                                        <Button
                                            variant="primary"
                                            disabled={
                                                closeShiftMutation.isPending ||
                                                drawerBalance > 0.01 ||
                                                closeShiftForm.counted_balance > 0.01
                                            }
                                            onClick={() => closeShiftMutation.mutate(closeShiftForm)}
                                            className="bg-indigo-600 hover:bg-indigo-700 font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                            title={
                                                drawerBalance > 0.01
                                                    ? "Transfer remaining till cash to the vault safe to enable shift closure"
                                                    : "Submit reconciliation and close shift"
                                            }
                                        >
                                            {closeShiftMutation.isPending
                                                ? "Balancing & Closing..."
                                                : drawerBalance > 0.01
                                                    ? "⚠️ Transfer Cash to Vault First"
                                                    : "🔒 Submit Zero Balance & Close Shift"}
                                        </Button>
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                )}
            </Modal>

            {/* ═══════════════════ MODAL 3: VAULT TRANSFER REQUEST ═══════════════════ */}
            <Modal
                open={showVaultTransferModal}
                onClose={() => setShowVaultTransferModal(false)}
                title="⚡ Request Vault Cash Movement / Till Float Refill"
                size="lg"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 space-y-1.5">
                        <span className="font-bold block">🔒 Dual-Control Cash Handover & Confirmation Policy</span>
                        <p className="text-slate-600">
                            {vaultTransferForm.direction === "VAULT_TO_DRAWER"
                                ? "In Float Refill: Supervisor performs physical cash handover from the Vault safe. The receiving Teller counts and confirms exact notes & coins received into the till drawer."
                                : "In Cash Skim: Teller performs physical cash handover of surplus till money to the Vault. The receiving Vault Supervisor counts and confirms exact notes & coins received into the master safe."}
                        </p>
                    </div>

                    <Field label="Transfer Movement Direction">
                        <Select
                            value={vaultTransferForm.direction}
                            onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, direction: e.target.value as any })}
                            className="font-bold text-indigo-900"
                        >
                            <option value="VAULT_TO_DRAWER">📥 Vault ➔ Till Drawer (Float Replenishment / Refill)</option>
                            <option value="DRAWER_TO_VAULT">📤 Till Drawer ➔ Vault (Surplus Cash Skim)</option>
                        </Select>
                    </Field>

                    <Field label="Branch Master Vault">
                        <Select
                            value={vaultTransferForm.vault_id}
                            onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, vault_id: e.target.value })}
                        >
                            {vaults.map((v) => (
                                <option key={v.id} value={v.id}>
                                    {v.name} ({v.code}) — Balance: {formatMoney(v.balance)} {v.currency_code}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={`Transfer Amount (${activeDrawer?.currency_code || "RWF"})`}>
                            <Input
                                type="number"
                                step="0.01"
                                placeholder="0.00"
                                value={vaultTransferForm.amount}
                                onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, amount: e.target.value })}
                                className="font-bold text-base text-indigo-900"
                            />
                        </Field>
                        <Field label="Transfer Request Slip #">
                            <div className="flex gap-1.5">
                                <Input
                                    placeholder="e.g. VT-1002"
                                    value={vaultTransferForm.transfer_number}
                                    onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, transfer_number: e.target.value })}
                                    className="font-mono text-xs"
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setVaultTransferForm({ ...vaultTransferForm, transfer_number: generateRef("VT") })}
                                    className="text-xs"
                                >
                                    Auto
                                </Button>
                            </div>
                        </Field>
                    </div>

                    <Field label="Business Justification / Request Reason">
                        <Input
                            value={vaultTransferForm.reason}
                            onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, reason: e.target.value })}
                        />
                    </Field>

                    {/* Counter PIN Security Verification */}
                    {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                        <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                            <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                    <span>🔐</span>
                                    <span>Counter Authorization PIN *</span>
                                </span>
                                <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                            </div>
                            <div className="relative">
                                <Input
                                    type={showTxPin ? "text" : "password"}
                                    placeholder="Enter counter security PIN..."
                                    value={counterPin}
                                    onChange={(e) => setCounterPin(e.target.value)}
                                    className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowTxPin(!showTxPin)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                    title={showTxPin ? "Hide PIN" : "Show PIN"}
                                >
                                    {showTxPin ? "👁️" : "🙈"}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Warning Notice if this direction already has an initiated transfer */}
                    {vaultTransferForm.direction === "DRAWER_TO_VAULT" && pendingSkimTransfer && (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1 text-xs text-amber-950">
                            <span className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⏳</span>
                                <span>Cash Skim Already Initiated:</span>
                            </span>
                            <p>
                                A cash skim request (<strong>#{pendingSkimTransfer.transfer_number}</strong> for <strong>{formatMoney(pendingSkimTransfer.amount)} {activeDrawer?.currency_code}</strong>) has already been initiated for till <strong>{activeDrawer?.name}</strong> and is currently <strong>{pendingSkimTransfer.status}</strong>. Multiple requests on an already initiated movement are blocked under CBS policy. Please await supervisor authorization or complete handover.
                            </p>
                        </div>
                    )}
                    {vaultTransferForm.direction === "VAULT_TO_DRAWER" && pendingRefillTransfer && (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1 text-xs text-amber-950">
                            <span className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⏳</span>
                                <span>Float Refill Already Initiated:</span>
                            </span>
                            <p>
                                A float replenishment request (<strong>#{pendingRefillTransfer.transfer_number}</strong> for <strong>{formatMoney(pendingRefillTransfer.amount)} {activeDrawer?.currency_code}</strong>) has already been initiated for till <strong>{activeDrawer?.name}</strong> and is currently <strong>{pendingRefillTransfer.status}</strong>. Multiple requests on an already initiated movement are blocked under CBS policy. Please await supervisor authorization or complete handover.
                            </p>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                            variant="ghost"
                            disabled={requestVaultTransferMutation.isPending}
                            onClick={() => setShowVaultTransferModal(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            disabled={
                                !vaultTransferForm.vault_id ||
                                parseFloat(vaultTransferForm.amount) <= 0 ||
                                requestVaultTransferMutation.isPending ||
                                (vaultTransferForm.direction === "DRAWER_TO_VAULT" && Boolean(pendingSkimTransfer)) ||
                                (vaultTransferForm.direction === "VAULT_TO_DRAWER" && Boolean(pendingRefillTransfer))
                            }
                            onClick={() => {
                                const isAlreadyPending =
                                    (vaultTransferForm.direction === "DRAWER_TO_VAULT" && Boolean(pendingSkimTransfer)) ||
                                    (vaultTransferForm.direction === "VAULT_TO_DRAWER" && Boolean(pendingRefillTransfer));
                                if (isAlreadyPending || requestVaultTransferMutation.isPending) return;

                                const ref = vaultTransferForm.transfer_number || generateRef("VT");
                                requestVaultTransferMutation.mutate({
                                    vault_id: vaultTransferForm.vault_id,
                                    direction: vaultTransferForm.direction,
                                    amount: parseFloat(vaultTransferForm.amount),
                                    transfer_number: ref,
                                    reason: vaultTransferForm.reason,
                                });
                            }}
                            className={
                                (vaultTransferForm.direction === "DRAWER_TO_VAULT" && Boolean(pendingSkimTransfer)) ||
                                    (vaultTransferForm.direction === "VAULT_TO_DRAWER" && Boolean(pendingRefillTransfer))
                                    ? "bg-amber-600 text-white cursor-not-allowed opacity-80 font-bold"
                                    : "bg-indigo-600 hover:bg-indigo-700 font-bold"
                            }
                        >
                            {requestVaultTransferMutation.isPending
                                ? "Submitting Request..."
                                : (vaultTransferForm.direction === "DRAWER_TO_VAULT" && Boolean(pendingSkimTransfer))
                                    ? "Cash Skim Already Initiated"
                                    : (vaultTransferForm.direction === "VAULT_TO_DRAWER" && Boolean(pendingRefillTransfer))
                                        ? "Float Refill Already Initiated"
                                        : "📤 Submit Transfer Request (Stage 1)"}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 5: REJECT TRANSFER REQUEST ═══════════════════ */}
            <Modal
                open={showRejectModal}
                onClose={() => {
                    setShowRejectModal(false);
                    setRejectTransferItem(null);
                    setRejectReason("");
                }}
                title="❌ Reject Vault Transfer Request"
                size="md"
            >
                {rejectTransferItem && (
                    <div className="space-y-4">
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 space-y-1">
                            <span className="font-bold block">Rejecting Transfer Request #{rejectTransferItem.transfer_number}</span>
                            <p className="text-slate-600">
                                Amount: <strong>{formatMoney(rejectTransferItem.amount)} {rejectTransferItem.currency_code}</strong> ({rejectTransferItem.direction === "VAULT_TO_DRAWER" ? "Float Refill" : "Cash Skim"}).
                            </p>
                        </div>

                        <Field label="Rejection Reason / Remarks (Required)">
                            <Input
                                placeholder="e.g. Insufficient master vault balance, limit exceeded, incorrect teller till selected..."
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                className="font-medium"
                                autoFocus
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    setShowRejectModal(false);
                                    setRejectTransferItem(null);
                                    setRejectReason("");
                                }}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="danger"
                                disabled={!rejectReason.trim() || rejectVaultTransferMutation.isPending}
                                onClick={() => {
                                    rejectVaultTransferMutation.mutate({
                                        transferId: rejectTransferItem.id,
                                        rejectionReason: rejectReason.trim(),
                                    });
                                }}
                                className="font-bold"
                            >
                                {rejectVaultTransferMutation.isPending ? "Rejecting..." : "Confirm Rejection"}
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* ═══════════════════ MODAL: PHYSICAL CASH DENOMINATION SPECIFICATION ═══════════════════ */}
            <Modal
                open={showCashDenomModal}
                onClose={() => {
                    if (!postTxnMutation.isPending) {
                        setShowCashDenomModal(false);
                        setPendingCashTxn(null);
                    }
                }}
                title={
                    pendingCashTxn?.type === "DEPOSIT"
                        ? "📥 Cash Deposit Verification — Specify Received Notes & Coins"
                        : pendingCashTxn?.type === "WITHDRAWAL"
                            ? "📤 Cash Withdrawal Verification — Specify Dispensed Notes & Coins"
                            : "💱 FX Conversion — Specify Cash Notes & Coins"
                }
                size="4xl"
            >
                {pendingCashTxn && (() => {
                    const targetAmt = pendingCashTxn.type === "FX" ? Math.round(pendingCashTxn.amount) : pendingCashTxn.amount;
                    const isMatched = targetAmt > 0 && Math.abs(modalDenomTotal - targetAmt) < 0.0001;

                    return (
                        <div className="space-y-3.5">
                            {/* Top Summary Banner */}
                            <div className={`p-3 rounded-xl border text-xs space-y-2.5 ${pendingCashTxn.type === "DEPOSIT"
                                ? "bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-white border-emerald-200/90 text-emerald-950"
                                : pendingCashTxn.type === "WITHDRAWAL"
                                    ? "bg-gradient-to-r from-rose-50/90 via-amber-50/50 to-white border-rose-200/90 text-rose-950"
                                    : "bg-gradient-to-r from-indigo-50/90 via-sky-50/50 to-white border-indigo-200/90 text-indigo-950"
                                }`}>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider text-white shadow-2xs ${pendingCashTxn.type === "DEPOSIT"
                                            ? "bg-emerald-600"
                                            : pendingCashTxn.type === "WITHDRAWAL"
                                                ? "bg-rose-600"
                                                : "bg-indigo-600"
                                            }`}>
                                            {pendingCashTxn.type === "DEPOSIT"
                                                ? "📥 Receiving Cash from Customer"
                                                : pendingCashTxn.type === "WITHDRAWAL"
                                                    ? "📤 Dispensing Cash to Customer"
                                                    : "💱 Disbursing FX Cash Payout"}
                                        </span>
                                        <span className="font-mono text-[11px] text-slate-600 font-bold">
                                            Slip #{pendingCashTxn.reference_number}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase font-semibold mr-1.5">Counter Drawer:</span>
                                        <strong className="text-slate-900 font-bold text-[11px]">{activeDrawer?.name} ({activeDrawer?.currency_code})</strong>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Customer</span>
                                        <strong className="text-xs text-slate-900 truncate block font-bold mt-0.5" title={pendingCashTxn.client_name}>
                                            {pendingCashTxn.client_name || "Counter Customer"}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Account</span>
                                        <strong className="text-xs font-mono text-slate-900 truncate block font-bold mt-0.5">
                                            {pendingCashTxn.account_number || "Counter Cash"}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">
                                            {pendingCashTxn.type === "DEPOSIT" ? "Amount to Receive" : "Amount to Dispense"}
                                        </span>
                                        <strong className="text-sm font-black text-slate-950 font-mono block mt-0.5">
                                            {formatMoney(pendingCashTxn.amount)} {pendingCashTxn.currency_code}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Tariff Fee</span>
                                        <strong className="text-xs font-bold text-amber-700 block font-mono mt-0.5">
                                            {pendingCashTxn.fee_amount && pendingCashTxn.fee_amount > 0
                                                ? `+${formatMoney(pendingCashTxn.fee_amount)} ${pendingCashTxn.currency_code}`
                                                : "0.00 (No Tariff)"}
                                        </strong>
                                    </div>
                                </div>
                            </div>

                            {/* Physical Denomination Breakdown Section */}
                            <DenominationBreakdownInput
                                currencyCode={pendingCashTxn.currency_code}
                                targetAmount={targetAmt}
                                quantities={modalDenomCounts}
                                onChange={setModalDenomCounts}
                                formatMoney={formatMoney}
                                title={
                                    pendingCashTxn.type === "DEPOSIT"
                                        ? "💵 Specify Exact Physical Notes & Coins Received"
                                        : "💵 Specify Exact Physical Notes & Coins Disbursed"
                                }
                                subtitle="Policy: Specify note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) counts. Total must match exact amount."
                            />

                            {/* Counter PIN Security Verification if required */}
                            {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                            <span>🔐</span>
                                            <span>Counter Authorization PIN *</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder="Enter counter security PIN..."
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1 cursor-pointer"
                                            title={showTxPin ? "Hide PIN" : "Show PIN"}
                                        >
                                            {showTxPin ? "👁️" : "🙈"}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Modal Action Buttons */}
                            <div className="flex justify-end gap-2 pt-2.5 border-t border-slate-200">
                                <Button
                                    variant="ghost"
                                    disabled={postTxnMutation.isPending}
                                    onClick={() => {
                                        setShowCashDenomModal(false);
                                        setPendingCashTxn(null);
                                    }}
                                >
                                    Cancel / Back
                                </Button>
                                <Button
                                    variant="primary"
                                    disabled={
                                        !isMatched ||
                                        targetAmt <= 0 ||
                                        postTxnMutation.isPending
                                    }
                                    onClick={() => {
                                        if (!isMatched || targetAmt <= 0) return;
                                        const denomPayload: Record<string, number> = {};
                                        Object.entries(modalDenomCounts).forEach(([k, v]) => {
                                            if (Number(v) > 0) denomPayload[k] = Number(v);
                                        });
                                        postTxnMutation.mutate({
                                            transaction_type: pendingCashTxn.type === "FX" ? "CASH_EXCHANGE" : pendingCashTxn.type,
                                            direction: pendingCashTxn.type === "DEPOSIT" ? "IN" : "OUT",
                                            amount: pendingCashTxn.amount,
                                            account_id: pendingCashTxn.account_id,
                                            reference_number: pendingCashTxn.reference_number,
                                            description: pendingCashTxn.description,
                                            denominations: denomPayload,
                                            fee_amount: pendingCashTxn.fee_amount,
                                            fees: pendingCashTxn.fees,
                                            fx_rate: pendingCashTxn.fx_rate,
                                            fx_amount: pendingCashTxn.fx_amount,
                                            fx_currency_code: pendingCashTxn.fx_currency_code,
                                            counter_pin: counterPin || undefined,
                                            cheque_info: pendingCashTxn.cheque_info,
                                        });
                                    }}
                                    className={`py-2.5 px-6 font-bold shadow-sm ${pendingCashTxn.type === "DEPOSIT"
                                        ? "bg-emerald-600 hover:bg-emerald-700"
                                        : pendingCashTxn.type === "WITHDRAWAL"
                                            ? "bg-rose-600 hover:bg-rose-700"
                                            : "bg-indigo-600 hover:bg-indigo-700"
                                        }`}
                                >
                                    {postTxnMutation.isPending ? (
                                        "Posting Transaction..."
                                    ) : !isMatched ? (
                                        `⚠️ Counts (${formatMoney(modalDenomTotal)}) != Target (${formatMoney(targetAmt)})`
                                    ) : pendingCashTxn.type === "DEPOSIT" ? (
                                        `📥 Confirm & Post Deposit of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
                                    ) : pendingCashTxn.type === "WITHDRAWAL" ? (
                                        `📤 Confirm & Dispense Withdrawal of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
                                    ) : (
                                        `💱 Confirm & Disburse FX Payout of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
                                    )}
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ═══════════════════ MODAL: VAULT TRANSFER PHYSICAL CASH RECEIPT & CONFIRMATION ═══════════════════ */}
            <Modal
                open={showTransferReceiptModal}
                onClose={() => {
                    if (!executeVaultTransferMutation.isPending) {
                        setShowTransferReceiptModal(false);
                        setSelectedTransferForReceipt(null);
                        setTransferDenomCounts({});
                    }
                }}
                title={
                    selectedTransferForReceipt?.direction === "VAULT_TO_DRAWER"
                        ? "📥 Till Float Refill — Confirm Physical Notes Received into Till"
                        : "📥 Vault Cash Skim — Confirm Physical Notes Received into Vault Safe"
                }
                size="4xl"
            >
                {selectedTransferForReceipt && (() => {
                    const targetAmt = Number(selectedTransferForReceipt.amount);
                    const isMatched = targetAmt > 0 && Math.abs(transferDenomTotal - targetAmt) < 0.0001;
                    const isRefill = selectedTransferForReceipt.direction === "VAULT_TO_DRAWER";
                    const transferVault = vaults.find((v) => v.id === selectedTransferForReceipt.vault_id);
                    const transferDrawer = drawers.find((d) => d.id === selectedTransferForReceipt.drawer_id) || activeDrawer;
                    const senderStaff = isRefill
                        ? staffUserMap.get(selectedTransferForReceipt.approved_by || "")
                        : staffUserMap.get(selectedTransferForReceipt.requested_by || "");

                    return (
                        <div className="space-y-3.5">
                            {/* Summary Banner */}
                            <div className={`p-3 rounded-xl border text-xs space-y-2.5 ${isRefill
                                ? "bg-gradient-to-r from-emerald-50/90 via-teal-50/50 to-white border-emerald-200/90 text-emerald-950"
                                : "bg-gradient-to-r from-indigo-50/90 via-sky-50/50 to-white border-indigo-200/90 text-indigo-950"
                                }`}>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider text-white shadow-2xs ${isRefill ? "bg-emerald-600" : "bg-indigo-600"
                                            }`}>
                                            {isRefill ? "📥 Till Float Refill Handover" : "📥 Vault Cash Skim Handover"}
                                        </span>
                                        <span className="font-mono text-[11px] text-slate-600 font-bold">
                                            Transfer #{selectedTransferForReceipt.transfer_number}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-slate-500 uppercase font-semibold mr-1.5">Dual-Control Policy:</span>
                                        <strong className="text-indigo-950 font-bold text-[11px]">
                                            {isRefill ? "Supervisor Handed Over ➔ Awaiting Teller Receipt" : "Teller Handed Over ➔ Awaiting Vault Safe Receipt"}
                                        </strong>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Cash Handed Over By</span>
                                        <strong className="text-xs text-slate-900 truncate block font-bold mt-0.5" title={senderStaff?.employee_name || senderStaff?.username || (isRefill ? "Supervisor / Custodian" : "Teller / Cashier")}>
                                            {senderStaff?.employee_name || senderStaff?.username || (isRefill ? "Supervisor / Custodian" : "Teller / Cashier")}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Receiving Into</span>
                                        <strong className="text-xs text-slate-900 truncate block font-bold mt-0.5">
                                            {isRefill
                                                ? `Till: ${transferDrawer?.name || "Cashier Till"}`
                                                : `Vault: ${transferVault?.name || "Master Vault Safe"}`}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Amount to Receive</span>
                                        <strong className="text-sm font-black text-emerald-800 font-mono block mt-0.5">
                                            {formatMoney(targetAmt)} {selectedTransferForReceipt.currency_code}
                                        </strong>
                                    </div>
                                    <div className="bg-white/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-tight">Movement Purpose</span>
                                        <strong className="text-xs text-slate-700 truncate block font-semibold mt-0.5" title={selectedTransferForReceipt.reason || (isRefill ? "Till Cash Float Replenishment Request" : "Vault Cash Skim Movement")}>
                                            {selectedTransferForReceipt.reason || (isRefill ? "Till Replenishment" : "Vault Safe Skim")}
                                        </strong>
                                    </div>
                                </div>
                            </div>

                            {/* Physical Denomination Breakdown Section */}
                            <DenominationBreakdownInput
                                currencyCode={selectedTransferForReceipt.currency_code}
                                targetAmount={targetAmt}
                                quantities={transferDenomCounts}
                                onChange={setTransferDenomCounts}
                                formatMoney={formatMoney}
                                title={
                                    isRefill
                                        ? "💵 Specify Exact Physical Notes & Coins Received into Till"
                                        : "💵 Specify Exact Physical Notes & Coins Received into Master Vault"
                                }
                                subtitle="Policy: The receiving party must count and specify each note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) count before accepting handover."
                            />

                            {/* Counter PIN Security Verification if required */}
                            {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                            <span>🔐</span>
                                            <span>Counter Authorization PIN *</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder="Enter counter security PIN..."
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1 cursor-pointer"
                                            title={showTxPin ? "Hide PIN" : "Show PIN"}
                                        >
                                            {showTxPin ? "👁️" : "🙈"}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Modal Action Buttons */}
                            <div className="flex justify-end gap-2 pt-2.5 border-t border-slate-200">
                                <Button
                                    variant="ghost"
                                    disabled={executeVaultTransferMutation.isPending}
                                    onClick={() => {
                                        setShowTransferReceiptModal(false);
                                        setSelectedTransferForReceipt(null);
                                        setTransferDenomCounts({});
                                    }}
                                >
                                    Cancel / Back
                                </Button>
                                <Button
                                    variant="primary"
                                    disabled={
                                        !isMatched ||
                                        targetAmt <= 0 ||
                                        executeVaultTransferMutation.isPending
                                    }
                                    onClick={() => {
                                        if (!isMatched || targetAmt <= 0) return;
                                        const denomPayload: Record<string, number> = {};
                                        Object.entries(transferDenomCounts).forEach(([k, v]) => {
                                            if (Number(v) > 0) denomPayload[k] = Number(v);
                                        });
                                        executeVaultTransferMutation.mutate({
                                            transferId: selectedTransferForReceipt.id,
                                            denominations: denomPayload,
                                            counter_pin: counterPin || undefined,
                                        });
                                    }}
                                    className={`py-2.5 px-6 font-bold shadow-sm ${isRefill
                                        ? "bg-emerald-600 hover:bg-emerald-700"
                                        : "bg-indigo-600 hover:bg-indigo-700"
                                        }`}
                                >
                                    {executeVaultTransferMutation.isPending ? (
                                        "Confirming Receipt..."
                                    ) : !isMatched ? (
                                        `⚠️ Counts (${formatMoney(transferDenomTotal)}) != Target (${formatMoney(targetAmt)})`
                                    ) : isRefill ? (
                                        `📥 Confirm Physical Cash Received into Till (${formatMoney(targetAmt)} ${selectedTransferForReceipt.currency_code})`
                                    ) : (
                                        `📥 Confirm Physical Cash Received into Vault Safe (${formatMoney(targetAmt)} ${selectedTransferForReceipt.currency_code})`
                                    )}
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ═══════════════════ MODAL 4: STANDALONE DENOMINATION CALCULATOR ═══════════════════ */}
            <Modal
                open={showDenomCalcModal}
                onClose={() => setShowDenomCalcModal(false)}
                title="💵 Physical Cash & Denomination Counter"
                size="2xl"
            >
                <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-slate-900 text-white rounded-xl">
                        <div>
                            <span className="text-xs text-slate-400 block uppercase">Total Counted Cash</span>
                            <span className="text-2xl font-black text-emerald-400">
                                {formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                            </span>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDenomQuantities({})}
                            className="text-white hover:bg-white/20 border-white/20 text-xs"
                        >
                            Reset Quantities
                        </Button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs max-h-72 overflow-y-auto p-1">
                        {denominations.map((d) => (
                            <div key={d.id} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                                <span className="font-extrabold text-slate-900 block text-xs">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                <div className="flex items-center gap-1">
                                    <input
                                        type="number"
                                        min="0"
                                        placeholder="0"
                                        value={denomQuantities[d.id] || ""}
                                        onChange={(e) => {
                                            const val = parseInt(e.target.value) || 0;
                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                        }}
                                        className="w-full text-xs p-1.5 border border-slate-300 rounded font-bold text-center bg-white"
                                    />
                                </div>
                                <div className="flex justify-between text-[10px] text-slate-500 pt-0.5">
                                    <span>Subtotal:</span>
                                    <span className="font-bold text-indigo-700">
                                        {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-end pt-2 border-t border-slate-100">
                        <Button variant="primary" onClick={() => setShowDenomCalcModal(false)}>
                            Done
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 5: TRANSACTION RECEIPT / SLIP ═══════════════════ */}
            <Modal
                open={showReceiptModal}
                onClose={() => setShowReceiptModal(false)}
                title="🧾 Transaction Voucher Receipt"
                size="md"
            >
                {receiptTxn && (() => {
                    const receiptFee = receiptTxn.fee_amount !== undefined && receiptTxn.fee_amount !== null ? Number(receiptTxn.fee_amount) : 0;
                    const receiptPrincipal = Number(receiptTxn.amount || 0);
                    const isDebitOut = receiptTxn.direction === "OUT";
                    const netAccountImpact = isDebitOut ? receiptPrincipal + receiptFee : Math.max(0, receiptPrincipal - receiptFee);

                    return (
                        <div className="space-y-4">
                            {/* Scoped CSS to ensure 100% print isolation on single paper slip */}
                            <style>{`
                                @media print {
                                    @page {
                                        size: A4 portrait;
                                        margin: 10mm 15mm;
                                    }
                                    body * {
                                        visibility: hidden !important;
                                    }
                                    .printable-receipt, .printable-receipt * {
                                        visibility: visible !important;
                                    }
                                    .printable-receipt {
                                        position: absolute !important;
                                        left: 0 !important;
                                        right: 0 !important;
                                        top: 0 !important;
                                        margin: 0 auto !important;
                                        width: 100% !important;
                                        max-width: 480px !important;
                                        border: 1px solid #94a3b8 !important;
                                        padding: 18px !important;
                                        box-shadow: none !important;
                                        page-break-inside: avoid !important;
                                        break-inside: avoid !important;
                                    }
                                }
                            `}</style>

                            <div className="printable-document printable-receipt p-4 sm:p-5 bg-white border border-slate-300 rounded-xl space-y-3 text-slate-900 shadow-xs">
                                <div className="text-center border-b border-slate-300 pb-2 space-y-0.5">
                                    <div className="font-extrabold text-sm sm:text-base tracking-wider uppercase text-slate-950">
                                        {institutions.find((i) => i.id === selectedInstId)?.name || "DOEZ CORE BANKING SYSTEM"}
                                    </div>
                                    <div className="text-[10px] font-semibold text-slate-600 uppercase tracking-wide">
                                        Official Counter Cash Voucher
                                    </div>
                                    <div className="text-[9px] text-slate-500 font-mono">
                                        Branch: {branches.find((b) => b.id === selectedBranchId)?.name || "Main Branch"} • Till: {activeDrawer?.code || "TILL-01"}
                                    </div>
                                </div>

                                <div className="divide-y divide-slate-100 text-[11px] font-mono space-y-1 pt-0.5">
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-slate-500">Voucher Ref:</span>
                                        <strong className="text-slate-950 font-bold">{receiptTxn.reference_number}</strong>
                                    </div>
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-slate-500">Operation:</span>
                                        <strong className="text-indigo-900 uppercase font-bold">
                                            {receiptTxn.transaction_type} ({receiptTxn.direction === "IN" ? "CASH IN" : "CASH OUT"})
                                        </strong>
                                    </div>
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-slate-500">Date & Time:</span>
                                        <span className="text-slate-800">
                                            {new Date(receiptTxn.posted_at || receiptTxn.created_at || "").toLocaleString()}
                                        </span>
                                    </div>
                                    {receiptTxn.account_id && (
                                        <div className="flex justify-between py-0.5">
                                            <span className="text-slate-500">Account #:</span>
                                            <strong className="text-slate-900">
                                                {accounts.find((a) => a.id === receiptTxn.account_id)?.account_number || receiptTxn.account_id}
                                            </strong>
                                        </div>
                                    )}
                                    {(receiptTxn.client_id || selectedClientId) && (
                                        <div className="flex justify-between py-0.5">
                                            <span className="text-slate-500">Customer:</span>
                                            <span className="text-slate-900 font-medium">
                                                {clientMap.get(receiptTxn.client_id || selectedClientId || "") || (selectedClient ? getClientDisplayName(selectedClient) : "Counter Customer")}
                                            </span>
                                        </div>
                                    )}
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-slate-500">Principal Cash:</span>
                                        <strong className="text-slate-900 font-bold">
                                            {formatMoney(receiptPrincipal)} {receiptTxn.currency_code}
                                        </strong>
                                    </div>
                                    <div className="flex justify-between py-0.5 text-amber-900 font-semibold bg-amber-50/70 px-1.5 rounded">
                                        <span className="text-amber-800">Tariff Fee:</span>
                                        <span>
                                            {receiptFee > 0 ? `+${formatMoney(receiptFee)} ${receiptTxn.currency_code}` : `0.00 ${receiptTxn.currency_code} (Free)`}
                                        </span>
                                    </div>
                                    <div className="flex justify-between py-0.5 text-slate-950 font-bold bg-slate-100/80 px-1.5 rounded">
                                        <span className="text-slate-600">{isDebitOut ? "Total Account Debit:" : "Net Account Credit:"}</span>
                                        <span>{formatMoney(netAccountImpact)} {receiptTxn.currency_code}</span>
                                    </div>
                                    {receiptTxn.fx_rate && (
                                        <div className="flex justify-between py-0.5 text-[10px] bg-slate-50 px-2 rounded">
                                            <span className="text-slate-500">FX Exchange:</span>
                                            <span className="text-slate-700">
                                                Rate: {receiptTxn.fx_rate} {receiptTxn.fx_currency_code} / {receiptTxn.currency_code}
                                            </span>
                                        </div>
                                    )}
                                    {receiptTxn.description && (
                                        <div className="flex justify-between py-0.5 text-[10px]">
                                            <span className="text-slate-500">Narration:</span>
                                            <span className="text-slate-700 max-w-[200px] text-right truncate">
                                                {receiptTxn.description}
                                            </span>
                                        </div>
                                    )}
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-slate-500">Cashier:</span>
                                        <span className="text-slate-800">{user?.username || "Teller"}</span>
                                    </div>
                                </div>

                                {/* Prominent 3-Column Financial Summary Breakdown */}
                                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-300/80 space-y-1.5 my-1.5 font-mono">
                                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                                        <div>
                                            <span className="text-[9px] text-slate-500 block uppercase font-bold">
                                                {isDebitOut ? "Cash Payout" : "Cash Received"}
                                            </span>
                                            <span className="font-bold text-slate-900">
                                                {formatMoney(receiptPrincipal)}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] text-amber-700 block uppercase font-bold">
                                                Tariff Fee
                                            </span>
                                            <span className="font-bold text-amber-800">
                                                {receiptFee > 0 ? `+${formatMoney(receiptFee)}` : "0.00"}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] text-slate-500 block uppercase font-bold">
                                                {isDebitOut ? "Total Debit" : "Net Credit"}
                                            </span>
                                            <span className="font-black text-slate-950 text-sm">
                                                {formatMoney(netAccountImpact)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="text-center text-[10px] text-slate-500 font-semibold border-t border-slate-200 pt-1">
                                        Currency: <strong>{receiptTxn.currency_code}</strong>
                                    </div>
                                </div>

                                {/* Physical Cash Denomination Breakdown on Receipt Voucher */}
                                {receiptTxn.denominations && Object.keys(receiptTxn.denominations).length > 0 && (
                                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-300/80 space-y-1.5 my-1.5">
                                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-800 border-b border-slate-200 pb-1">
                                            <span className="flex items-center gap-1">
                                                <span>💵</span>
                                                <span>Physical Cash Breakdown</span>
                                            </span>
                                            <span className="text-[9px] text-slate-500 uppercase tracking-wider">Denomination Count</span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                                            {Object.entries(receiptTxn.denominations)
                                                .filter(([_, qty]) => Number(qty) > 0)
                                                .sort(([a], [b]) => Number(b) - Number(a))
                                                .map(([denom, qty]) => {
                                                    const dVal = Number(denom);
                                                    const qVal = Number(qty);
                                                    return (
                                                        <div key={denom} className="flex justify-between items-center bg-white px-1.5 py-0.5 rounded border border-slate-200 text-slate-800">
                                                            <span className="font-semibold text-slate-700">{formatMoney(dVal)} × {qVal}</span>
                                                            <span className="text-slate-900 font-bold">{formatMoney(dVal * qVal)}</span>
                                                        </div>
                                                    );
                                                })}
                                        </div>
                                        <div className="flex justify-between text-[10px] font-bold text-slate-700 pt-1 border-t border-slate-200">
                                            <span>Total Pieces: {Object.values(receiptTxn.denominations).reduce((acc, q) => acc + (Number(q) || 0), 0)}</span>
                                            <span className="text-slate-950 font-mono">
                                                Breakdown Total: {formatMoney(Object.entries(receiptTxn.denominations).reduce((acc, [d, q]) => acc + (Number(d) * (Number(q) || 0)), 0))} {receiptTxn.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                )}

                                <div className="pt-2 border-t border-dashed border-slate-300 text-[10px] text-slate-600 space-y-3">
                                    <div className="grid grid-cols-2 gap-4 pt-1">
                                        <div>
                                            <div className="border-b border-slate-400 mb-0.5 h-6" />
                                            <span className="block font-medium text-[9px]">Customer Signature</span>
                                        </div>
                                        <div className="text-right">
                                            <div className="border-b border-slate-400 mb-0.5 h-6" />
                                            <span className="block font-medium text-[9px]">Teller Stamp & Sign</span>
                                        </div>
                                    </div>
                                    <div className="text-center space-y-0.5 border-t border-slate-200 pt-1.5">
                                        <p className="text-[8px] text-slate-400 font-mono tracking-widest uppercase">
                                            *** OFFICIAL ELECTRONIC RECEIPT ***
                                        </p>
                                        <p className="text-[9px] text-slate-500 italic">
                                            Thank you for banking with us. Retain this slip for your records.
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="no-print flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <Button variant="ghost" onClick={() => setShowReceiptModal(false)}>
                                    Close
                                </Button>
                                <Button
                                    variant="primary"
                                    onClick={() => {
                                        window.print();
                                    }}
                                    className="font-bold shadow-md bg-indigo-600 hover:bg-indigo-700 text-white"
                                >
                                    🖨️ Print Receipt Slip
                                </Button>
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ═══════════════════ MODAL 7: TRANSACTION REVERSAL (MAKER-CHECKER) ═══════════════════ */}
            <Modal
                open={showReverseModal}
                onClose={() => {
                    if (
                        !reverseTxnMutation.isPending &&
                        !requestReversalMutation.isPending &&
                        !approveReversalMutation.isPending &&
                        !rejectReversalMutation.isPending
                    ) {
                        setShowReverseModal(false);
                        setReversingTxn(null);
                        setReversalReason("");
                        setReversalSupervisorNotes("");
                        setSelectedSupervisorId("");
                    }
                }}
                title={
                    reversalModalMode === "REVIEW"
                        ? "⚖️ Supervisory Review: Authorize Transaction Reversal"
                        : reversalModalMode === "DIRECT_SUPERVISOR"
                            ? "↩️ Authorize Counter Transaction Reversal (Supervisor Override)"
                            : "↩️ Request Counter Transaction Reversal (Maker-Checker)"
                }
                size="lg"
            >
                {reversingTxn && (() => {
                    const isSelfRequested = reversingTxn.reversal_requested_by === user?.id;
                    const isAnyPending =
                        reverseTxnMutation.isPending ||
                        requestReversalMutation.isPending ||
                        approveReversalMutation.isPending ||
                        rejectReversalMutation.isPending;

                    return (
                        <div className="space-y-4">
                            {/* Mode Protocol Banner */}
                            {reversalModalMode === "REVIEW" ? (
                                <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <span className="font-bold flex items-center gap-1.5 text-indigo-900">
                                            <span>⚖️</span> Maker-Checker Dual-Control Verification
                                        </span>
                                        <Badge color="amber">PENDING APPROVAL</Badge>
                                    </div>
                                    <div className="p-2.5 bg-white border border-indigo-100 rounded-lg space-y-1.5">
                                        <div className="flex justify-between text-[11px] text-slate-500">
                                            <span>Requested by: <strong className="text-slate-800">{reversingTxn.teller_name || staffUserMap.get(reversingTxn.reversal_requested_by || "")?.full_name || "Teller"}</strong></span>
                                            {reversingTxn.reversal_requested_at && (
                                                <span>{new Date(reversingTxn.reversal_requested_at).toLocaleString()}</span>
                                            )}
                                        </div>
                                        <div className="text-xs text-slate-800 font-medium">
                                            <span className="text-slate-500">Teller Stated Reason: </span>
                                            <span className="font-semibold text-slate-900">"{reversingTxn.reversal_reason || "Correction requested"}"</span>
                                        </div>
                                    </div>
                                    <p className="text-slate-600 leading-relaxed text-[11px]">
                                        Approving this request will execute automated ledger corrections: the customer account and physical till drawer cash will be updated, and balancing journal entries posted.
                                    </p>
                                    {isSelfRequested && (
                                        <div className="p-2 bg-rose-100 border border-rose-300 rounded-lg text-rose-900 text-xs font-semibold flex items-center gap-2">
                                            <span>⚠️</span>
                                            <span>Segregation of Duties Enforced: You submitted this reversal request. Another branch supervisor or administrator must approve it.</span>
                                        </div>
                                    )}
                                </div>
                            ) : reversalModalMode === "REQUEST" ? (
                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1">
                                    <span className="font-bold flex items-center gap-1.5 text-amber-900">
                                        <span>🔒</span> Dual-Control Maker-Checker Reversal Protocol
                                    </span>
                                    <p className="text-slate-700 leading-relaxed">
                                        Teller transactions require supervisory authorization to be reversed. Submitting this request will place it into the <strong>Supervisor Approval Queue</strong>. No funds or till balances will be adjusted until a supervisor signs off.
                                    </p>
                                </div>
                            ) : (
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 space-y-1">
                                    <span className="font-bold flex items-center gap-1.5 text-rose-900">
                                        <span>🛡️</span> Supervisor / Vault Custodian Direct Override
                                    </span>
                                    <p className="text-slate-700 leading-relaxed">
                                        As a Branch Supervisor or Administrator, you are directly executing this reversal. The customer account, physical till cash, and General Ledger will be updated immediately.
                                    </p>
                                </div>
                            )}

                            {/* Transaction Summary Card */}
                            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                                <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                                    <span className="text-slate-500">Transaction Slip Ref #:</span>
                                    <span className="font-mono font-bold text-slate-900">{reversingTxn.reference_number}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500">Transaction Type:</span>
                                    <Badge color={reversingTxn.direction === "IN" ? "green" : "red"}>
                                        {reversingTxn.transaction_type} ({reversingTxn.direction === "IN" ? "CASH IN" : "CASH OUT"})
                                    </Badge>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500">Amount:</span>
                                    <span className="text-base font-black font-mono text-slate-900">
                                        {formatMoney(reversingTxn.amount)} {reversingTxn.currency_code}
                                    </span>
                                </div>
                                {reversingTxn.account_id && (
                                    <div className="flex justify-between items-center">
                                        <span className="text-slate-500">Linked Account #:</span>
                                        <span className="font-mono font-semibold text-slate-800">
                                            {accounts.find((a) => a.id === reversingTxn.account_id)?.account_number || reversingTxn.account_id}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Inputs by mode */}
                            {reversalModalMode !== "REVIEW" ? (
                                <>
                                    <Field label="Reversal Reason / Operational Justification *" required>
                                        <Input
                                            placeholder="e.g. Teller keying error on counter deposit slip / cashier correction"
                                            value={reversalReason}
                                            onChange={(e) => setReversalReason(e.target.value)}
                                            className="font-medium"
                                        />
                                    </Field>

                                    {reversalModalMode === "REQUEST" && (
                                        <Field label="Notify Approving Branch Supervisor (Optional)">
                                            <Select
                                                value={selectedSupervisorId}
                                                onChange={(e) => setSelectedSupervisorId(e.target.value)}
                                            >
                                                <option value="">-- All Branch Supervisors (Broadcast Queue) --</option>
                                                {institutionUsers
                                                    .filter((u: any) => u.id !== user?.id)
                                                    .map((u: any) => (
                                                        <option key={u.id} value={u.id}>
                                                            {u.full_name || u.username} ({u.role?.name || "Supervisor"})
                                                        </option>
                                                    ))}
                                            </Select>
                                        </Field>
                                    )}
                                </>
                            ) : (
                                <Field label="Supervisor Notes / Remarks (Optional)">
                                    <Input
                                        placeholder="e.g. Verified customer voucher and drawer physical count. Approved."
                                        value={reversalSupervisorNotes}
                                        onChange={(e) => setReversalSupervisorNotes(e.target.value)}
                                        className="font-medium"
                                    />
                                </Field>
                            )}

                            {/* Counter PIN Security Verification */}
                            {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                            <span>🔐</span>
                                            <span>Counter Authorization PIN *</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">Till Security Protected</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder="Enter counter security PIN..."
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm tracking-widest bg-white border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                            title={showTxPin ? "Hide PIN" : "Show PIN"}
                                        >
                                            {showTxPin ? "👁️" : "🙈"}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Footer Buttons */}
                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <Button
                                    variant="ghost"
                                    disabled={isAnyPending}
                                    onClick={() => {
                                        setShowReverseModal(false);
                                        setReversingTxn(null);
                                    }}
                                >
                                    Cancel
                                </Button>

                                {reversalModalMode === "REQUEST" ? (
                                    <Button
                                        variant="primary"
                                        disabled={!reversalReason.trim() || isAnyPending}
                                        onClick={() => {
                                            requestReversalMutation.mutate({
                                                txnId: reversingTxn.id,
                                                reason: reversalReason.trim(),
                                                supervisor_id: selectedSupervisorId || undefined,
                                            });
                                        }}
                                        className="font-bold shadow-md bg-indigo-600 hover:bg-indigo-700 text-white"
                                    >
                                        {requestReversalMutation.isPending ? "Submitting Request..." : "📤 Submit Reversal Request"}
                                    </Button>
                                ) : reversalModalMode === "REVIEW" ? (
                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="danger"
                                            disabled={isSelfRequested || isAnyPending}
                                            onClick={() => {
                                                rejectReversalMutation.mutate({
                                                    txnId: reversingTxn.id,
                                                    reason: reversalSupervisorNotes.trim() || "Rejected by supervisor",
                                                });
                                            }}
                                            className="font-semibold border border-rose-300 text-rose-700 hover:bg-rose-50"
                                        >
                                            {rejectReversalMutation.isPending ? "Rejecting..." : "❌ Reject Request"}
                                        </Button>
                                        <Button
                                            variant="primary"
                                            disabled={isSelfRequested || isAnyPending}
                                            onClick={() => {
                                                approveReversalMutation.mutate({
                                                    txnId: reversingTxn.id,
                                                    notes: reversalSupervisorNotes.trim() || undefined,
                                                });
                                            }}
                                            className="font-bold shadow-md bg-emerald-600 hover:bg-emerald-700 text-white"
                                        >
                                            {approveReversalMutation.isPending ? "Authorizing Reversal..." : "✅ Authorize & Approve Reversal"}
                                        </Button>
                                    </div>
                                ) : (
                                    <Button
                                        variant="danger"
                                        disabled={!reversalReason.trim() || isAnyPending}
                                        onClick={() => {
                                            reverseTxnMutation.mutate({
                                                txnId: reversingTxn.id,
                                                reason: reversalReason.trim(),
                                                supervisor_id: user?.id,
                                            });
                                        }}
                                        className="font-bold shadow-md bg-rose-600 hover:bg-rose-700 text-white"
                                    >
                                        {reverseTxnMutation.isPending ? "Executing Reversal..." : "↩️ Confirm & Authorize Reversal"}
                                    </Button>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ═══════════════════ MODAL: CONFIGURE COUNTER SECURITY PIN ═══════════════════ */}
            <Modal
                open={showPinModal}
                onClose={() => {
                    setShowPinModal(false);
                    setPinError("");
                }}
                title="🔐 Configure Counter Transaction PIN"
                size="md"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-violet-50 border border-violet-200 rounded-xl text-xs text-violet-950 space-y-1">
                        <span className="font-bold block text-violet-900">🛡️ Till Security & Cash Counter Password</span>
                        <p className="text-slate-600">
                            Set or update the authorization PIN for drawer <strong>{activeDrawer?.name} ({activeDrawer?.code})</strong>.
                            When active, this PIN must be entered to authorize deposits, cash withdrawals, FX exchanges, float refills, and shift balancing.
                        </p>
                    </div>

                    {pinError && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-center gap-2">
                            <span>⚠️</span>
                            <span>{pinError}</span>
                        </div>
                    )}

                    {/* Current PIN field (if PIN is already set and not supervisor override) */}
                    {activeDrawer?.has_pin && !isAdmin && !canViewOtherVaults && (
                        <Field label="Current Counter PIN *" required>
                            <Input
                                type={showPinPassword ? "text" : "password"}
                                placeholder="Enter current counter PIN..."
                                value={pinForm.current_pin}
                                onChange={(e) => setPinForm({ ...pinForm, current_pin: e.target.value })}
                                className="font-mono text-sm tracking-widest"
                            />
                        </Field>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label="New Counter PIN *" required>
                            <div className="relative">
                                <Input
                                    type={showPinPassword ? "text" : "password"}
                                    placeholder="4-8 digits/characters"
                                    value={pinForm.new_pin}
                                    onChange={(e) => setPinForm({ ...pinForm, new_pin: e.target.value })}
                                    className="font-mono text-sm tracking-widest pr-8"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPinPassword(!showPinPassword)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                                    title={showPinPassword ? "Hide password" : "Show password"}
                                >
                                    {showPinPassword ? "👁️" : "🙈"}
                                </button>
                            </div>
                        </Field>

                        <Field label="Confirm New PIN *" required>
                            <Input
                                type={showPinPassword ? "text" : "password"}
                                placeholder="Confirm new PIN"
                                value={pinForm.confirm_pin}
                                onChange={(e) => setPinForm({ ...pinForm, confirm_pin: e.target.value })}
                                className="font-mono text-sm tracking-widest"
                            />
                        </Field>
                    </div>

                    {/* PIN Security Enforcement Checkbox */}
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                        <label className="flex items-start gap-2.5 cursor-pointer text-xs">
                            <input
                                type="checkbox"
                                checked={pinForm.enable_pin_auth}
                                onChange={(e) => setPinForm({ ...pinForm, enable_pin_auth: e.target.checked })}
                                className="mt-0.5 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                            />
                            <div>
                                <strong className="text-slate-900 block font-semibold">Enforce Counter PIN for all transactions</strong>
                                <span className="text-slate-500 text-[11px]">
                                    When enabled, any financial operation on this till requires entering this PIN for verification.
                                </span>
                            </div>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setShowPinModal(false);
                                setPinError("");
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            disabled={
                                !pinForm.new_pin ||
                                pinForm.new_pin.length < 4 ||
                                pinForm.new_pin !== pinForm.confirm_pin ||
                                setDrawerPinMutation.isPending
                            }
                            onClick={() => {
                                if (pinForm.new_pin !== pinForm.confirm_pin) {
                                    setPinError("New PIN and Confirmation PIN do not match.");
                                    return;
                                }
                                if (pinForm.new_pin.length < 4) {
                                    setPinError("PIN must be at least 4 characters.");
                                    return;
                                }
                                setPinError("");
                                setDrawerPinMutation.mutate({
                                    current_pin: pinForm.current_pin || undefined,
                                    new_pin: pinForm.new_pin,
                                    enable_pin_auth: pinForm.enable_pin_auth,
                                });
                            }}
                            className="bg-violet-600 hover:bg-violet-700 font-bold"
                        >
                            {setDrawerPinMutation.isPending ? "Configuring PIN..." : "💾 Save & Activate Counter PIN"}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
