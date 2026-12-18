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
import { useLanguage } from "../context";

// Standard Counter Cash Denominations: 5000, 2000, 1000, 500, 100, 50, 20, 10, 5
const CASH_DENOMINATIONS = [
    { value: 5000, label: "5,000", isNote: true, color: "bg-indigo-50 border-indigo-200 text-indigo-900" },
    { value: 2000, label: "2,000", isNote: true, color: "bg-teal-50 border-teal-200 text-teal-900" },
    { value: 1000, label: "1,000", isNote: true, color: "bg-sky-50 border-sky-200 text-sky-900" },
    { value: 500, label: "500", isNote: true, color: "bg-amber-50 border-amber-200 text-amber-900" },
    { value: 100, label: "100", isNote: false, color: "bg-paper-3 border-rule text-ink" },
    { value: 50, label: "50", isNote: false, color: "bg-paper-3 border-rule text-ink" },
    { value: 20, label: "20", isNote: false, color: "bg-paper-3 border-rule text-ink" },
    { value: 10, label: "10", isNote: false, color: "bg-paper-3 border-rule text-ink" },
    { value: 5, label: "5", isNote: false, color: "bg-paper-3 border-rule text-ink" },
] as const;

type TellerTab = "DEPOSIT" | "WITHDRAWAL" | "FX" | "VAULT_TRANSFER" | "JOURNAL";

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
    title = " Physical Cash & Denomination Breakdown (Mandatory)",
    subtitle = "Specify note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) quantities for physical verification.",
    formatMoney,
}) => {
    const { t } = useLanguage();
    const translate = t;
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
                className={`p-2 sm:p-2.5 rounded-xl border transition-colors flex flex-col justify-between ${isSelected
                    ? "bg-paper-2 border-accent shadow-xs ring-2 ring-accent/15"
                    : "bg-paper-2/80 border-rule/90 hover:border-rule-2 hover:bg-paper-2"
                    }`}
            >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                    <span className="font-extrabold text-xs text-ink tracking-tight">
                        {d.label} <span className="text-[10px] font-semibold text-muted">{currencyCode}</span>
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold  ${d.isNote
                        ? (isSelected ? "bg-indigo-100 text-indigo-800 border border-indigo-200" : "bg-paper-3 text-ink-2 border border-rule")
                        : (isSelected ? "bg-amber-100 text-amber-800 border border-amber-200" : "bg-paper-3 text-muted border border-rule")
                        }`}>
                        {d.isNote ? translate("Note") : translate("Coin")}
                    </span>
                </div>

                {/* Stepper Inputs */}
                <div className={`flex items-center bg-paper-2 border rounded-lg overflow-hidden transition-colors shadow-2xs ${isSelected ? "border-indigo-400" : "border-rule-2"
                    }`}>
                    <button
                        type="button"
                        onClick={() => handleSetQty(d.value, qty - 1)}
                        disabled={qty <= 0}
                        className="w-8 h-7 text-sm font-bold text-ink-2 hover:bg-paper-3 active:bg-slate-200 disabled:opacity-20 disabled:pointer-events-none flex items-center justify-center border-r border-rule cursor-pointer select-none transition"
                        aria-label={`Decrease ${d.label}`}
                    >
                        −
                    </button>
                    <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder={translate("0")}
                        value={qty === 0 ? "" : qty}
                        onChange={(e) => {
                            const parsed = parseInt(e.target.value, 10);
                            handleSetQty(d.value, isNaN(parsed) ? 0 : Math.max(0, parsed));
                        }}
                        className="w-full min-w-0 text-center text-xs font-mono font-black py-0 h-7 border-none outline-none text-ink bg-transparent tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                        type="button"
                        onClick={() => handleSetQty(d.value, qty + 1)}
                        className="w-8 h-7 text-sm font-bold text-accent hover:bg-indigo-50 active:bg-indigo-100 flex items-center justify-center border-l border-rule cursor-pointer select-none transition"
                        aria-label={`Increase ${d.label}`}
                    >
                        +
                    </button>
                </div>

                {/* Subtotal line */}
                <div className="flex items-center justify-between text-[11px] mt-1.5 pt-1 border-t border-rule">
                    <span className="text-[10px] text-muted font-medium">{translate("Subtotal")}</span>
                    <span className={`font-mono text-[11px] font-bold ${isSelected ? "text-indigo-900" : "text-muted"
                        }`}>
                        {isSelected ? `= ${formatMoney(subtotal)}` : translate("0")}
                    </span>
                </div>
            </div>
        );
    };

    return (
        <div className="border border-rule/90 rounded-2xl p-3 sm:p-3.5 bg-chrome space-y-2.5 shadow-xs">
            {/* Header with Title and Quick Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/70 pb-2">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-ink">{title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            {translate("Required by CBS Policy")}</span>
                    </div>
                    <p className="text-[11px] text-muted mt-0.5">{subtitle}</p>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                    {targetAmount > 0 && (
                        <button
                            type="button"
                            onClick={handleAutoFill}
                            className="px-3 py-1 text-xs font-bold text-accent bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                            title={translate("Automatically decompose amount into standard notes")}
                        >
                            <span>{translate("Auto-Breakdown")}</span>
                        </button>
                    )}
                    {totalPieces > 0 && (
                        <button
                            type="button"
                            onClick={handleClear}
                            className="px-2.5 py-1 text-xs font-semibold text-ink-2 hover:text-ink bg-paper-2 hover:bg-paper-3 border border-rule rounded-lg transition cursor-pointer"
                            title={translate("Reset all note counters")}
                        >
                            {translate("Clear")}</button>
                    )}
                </div>
            </div>

            {/* Banknotes Section */}
            <div className="space-y-1">
                <div className="flex items-center justify-between mb-0.5">
                    <span className="text-[11px] font-black  text-ink-2 flex items-center gap-1.5">
 {translate("Banknotes (5,000 · 2,000 · 1,000 · 500)")}</span>
                    <span className="text-[10px] text-muted font-medium">{translate("Standard bills")}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {notes.map(renderDenomCard)}
                </div>
            </div>

            {/* Coins Section (Expandable) */}
            <div className="space-y-1 pt-0.5 border-t border-rule/60">
                <div className="flex items-center justify-between">
                    <button
                        type="button"
                        onClick={() => setShowCoins(!showCoins)}
                        className="flex items-center gap-1.5 text-[11px] font-black  text-ink-2 hover:text-accent transition cursor-pointer select-none"
                    >
                        <span>{translate("Coins (100 · 50 · 20 · 10 · 5)")}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-slate-200/70 text-ink-2 ml-1">
                            {showCoins ? translate("▲ Hide Coins") : translate("▼ Show Coins (5)")}
                        </span>
                    </button>
                    <span className="text-[10px] text-muted font-medium">{translate("Small change & fractional currency")}</span>
                </div>
                {showCoins && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-2 pt-1 animate-fade-in">
                        {coins.map(renderDenomCard)}
                    </div>
                )}
            </div>

            {/* Reconciliation Verification Bar */}
            <div className={`p-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-colors ${isMatch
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
                        {isMatch ? translate("") : totalCounted === 0 ? translate("!") : translate("")}
                    </div>
                    <div>
                        <div className="font-extrabold flex items-center gap-2">
                            <span>
                                {isMatch
                                    ? `Physical Cash Verified: Exactly ${formatMoney(totalCounted)} ${currencyCode}`
                                    : totalCounted === 0
                                        ? translate("Denomination counts required before confirmation")
                                        : `Variance: Counted ${formatMoney(totalCounted)} vs Target ${formatMoney(targetAmount)} ${currencyCode}`}
                            </span>
                            {totalPieces > 0 && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-black/5 text-ink-2">
                                    {totalPieces} {totalPieces === 1 ? translate("piece") : translate("pieces")}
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
                            className="px-2.5 py-1 text-[11px] font-bold bg-paper-2 text-ink hover:bg-paper-3 border border-rule-2 rounded-lg shadow-2xs transition cursor-pointer"
                            title={translate("Set transaction amount equal to counted notes")}
                        >{translate("Set Amount to")}{' '}{formatMoney(totalCounted)}
                        </button>
                    )}
                    <div className="text-right bg-paper-2/90 px-2.5 py-0.5 rounded-lg border border-black/10 shadow-2xs">
                        <span className="text-[9px] text-muted block  font-bold tracking-tight">{translate("Total Counted")}</span>
                        <span className="font-mono font-black text-sm text-ink">
                            {formatMoney(totalCounted)} <span className="text-xs font-bold text-muted">{currencyCode}</span>
                        </span>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const TellerPage: React.FC = () => {
    const { t } = useLanguage();
    const translate = t;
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
    const [activeTab, setActiveTab] = useState<TellerTab>(() =>
        ["DEPOSIT", "WITHDRAWAL", "FX", "VAULT_TRANSFER", "JOURNAL"].includes(urlTab)
            ? (urlTab as TellerTab)
            : "DEPOSIT"
    );

    useEffect(() => {
        if (["DEPOSIT", "WITHDRAWAL", "FX", "VAULT_TRANSFER", "JOURNAL"].includes(urlTab)) {
            setActiveTab(urlTab as TellerTab);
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
    const [reversalCashReturnedAmount, setReversalCashReturnedAmount] = useState("");
    const [reversalCashReturnConfirmed, setReversalCashReturnConfirmed] = useState(false);
    const [selectedSupervisorId, setSelectedSupervisorId] = useState("");
    const [reversalModalMode, setReversalModalMode] = useState<"REQUEST" | "REVIEW" | "DIRECT_SUPERVISOR">("REQUEST");
    const [reversalSupervisorNotes, setReversalSupervisorNotes] = useState("");

    const openReversalModal = (txn: TellerTransaction) => {
        setReversingTxn(txn);
        setSelectedSupervisorId("");
        const isLoanCashPayout = txn.transaction_type === "LOAN_DISBURSEMENT";
        setReversalCashReturnedAmount(isLoanCashPayout ? String(txn.amount) : "");
        setReversalCashReturnConfirmed(false);
        if (txn.reversal_status === "PENDING_APPROVAL") {
            setReversalModalMode("REVIEW");
            setReversalReason(txn.reversal_reason || "");
            setReversalSupervisorNotes("");
            setReversalCashReturnConfirmed(Boolean(txn.reversal_cash_return_confirmed));
        } else if (isSupervisor && !isLoanCashPayout) {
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

    // 9. Vault Transfers (Supervisors see all branch/institution pending & recent vault transfers even without a personal drawer)
    const { data: vaultTransfers = [] } = useQuery({
        queryKey: ["vaultTransfers", isSupervisor ? "ALL" : selectedDrawerId],
        queryFn: () => {
            if (isSupervisor) {
                return TellerAPI.listVaultTransfers({ limit: 50 });
            }
            return selectedDrawerId
                ? TellerAPI.listVaultTransfers({ drawer_id: selectedDrawerId, limit: 30 })
                : Promise.resolve([]);
        },
        enabled: isSupervisor || !!selectedDrawerId,
        refetchInterval: 10000,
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
            setDeskUnlockError(translate("Please enter your Counter Authorization PIN."));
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
                setActionSuccess(` Desk unlocked successfully. Welcome to ${activeDrawer.name}!`);
            } else {
                setDeskUnlockError(translate("Incorrect Counter Authorization PIN. Please check your PIN and try again."));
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
                setActionSuccess(translate(" Teller working shift opened and active."));
            } else {
                setActionSuccess(translate("Shift opening request submitted. Awaiting supervisor authorization."));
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
            setActionSuccess(translate(" Teller shift opening approved. Till is now OPEN and accepting transactions."));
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
            setActionSuccess(translate("Shift opening request rejected."));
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
                setActionSuccess(translate("Shift close request & cash count submitted for supervisor verification."));
            } else {
                setActionSuccess(translate("Teller shift closed, balanced, and locked."));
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
            setActionSuccess(translate(" Teller shift close approved and locked in General Ledger."));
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
            setActionSuccess(translate("Shift close request rejected. Till returned to OPEN status for recount."));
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
                    title: "Till Holding Limit Exceeded, Cash Skim Prompt",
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
            setActionSuccess(translate("Transaction reversed successfully. Customer account balance, till cash balance, and General Ledger updated."));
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
            setReversalCashReturnedAmount("");
            setReversalCashReturnConfirmed(false);
            setReversalDestinationAccountId("");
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
        mutationFn: (payload: {
            txnId: string;
            reason: string;
            supervisor_id?: string;
            counter_pin?: string;
            cash_returned_amount?: number;
            cash_return_confirmed?: boolean;
        }) =>
            TellerAPI.requestReversal(payload.txnId, {
                reason: payload.reason,
                supervisor_id: payload.supervisor_id,
                counter_pin: payload.counter_pin || counterPin || undefined,
                cash_returned_amount: payload.cash_returned_amount,
                cash_return_confirmed: payload.cash_return_confirmed,
            }),
        onSuccess: () => {
            setActionError(null);
            setActionSuccess(translate("Reversal request submitted successfully. A supervisor notification has been dispatched for dual-control approval."));
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalCashReturnedAmount("");
            setReversalCashReturnConfirmed(false);
            setReversalDestinationAccountId("");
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
            setActionSuccess(translate("Reversal approved and related account, loan, drawer, and General Ledger records updated."));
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
            queryClient.invalidateQueries({ queryKey: ["loans"] });
            queryClient.invalidateQueries({ queryKey: ["loan-disbursement-requests"] });
            queryClient.invalidateQueries({ queryKey: ["teller-pending-loans"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalCashReturnedAmount("");
            setReversalCashReturnConfirmed(false);
            setReversalDestinationAccountId("");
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
            setActionSuccess(translate("Transaction reversal request has been rejected."));
            queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] });
            setShowReverseModal(false);
            setReversingTxn(null);
            setReversalReason("");
            setReversalDestinationAccountId("");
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
            setActionSuccess(translate("Vault transfer requested. Awaiting approval."));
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
            setActionSuccess(translate("Vault transfer request approved. Ready for physical handover."));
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
            setActionSuccess(translate("Vault transfer request rejected."));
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
            setActionSuccess(translate(" Physical cash transfer settled, notes/coins verified, and posted to General Ledger."));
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
            key: TellerTab;
            label: string;
            badge: string;
            badgeColor?: string;
        }> = [];

        if (canDeposit) {
            tabs.push({ key: "DEPOSIT", label: "Cash Deposit", badge: "Cash IN" });
        }
        if (canWithdraw) {
            tabs.push({ key: "WITHDRAWAL", label: " Cash Withdrawal", badge: "Cash OUT" });
        }
        if (canFX) {
            tabs.push({ key: "FX", label: " Foreign Currency FX", badge: "Counter Exchange" });
        }
        if (canVaultTransfer) {
            tabs.push({
                key: "VAULT_TRANSFER",
                label: "Vault Transfers",
                badge: pendingRequestsCount > 0 ? `⏳ ${pendingRequestsCount} Pending` : approvedReadyCount > 0 ? ` ${approvedReadyCount} Ready` : `${vaultTransfers.length}`,
                badgeColor: pendingRequestsCount > 0 ? "bg-amber-100 text-amber-900 border border-amber-300 font-bold" : approvedReadyCount > 0 ? "bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold" : undefined,
            });
        }
        if (canViewJournal) {
            tabs.push({ key: "JOURNAL", label: " Shift Journal", badge: `${transactions.length} Txns` });
        }
        return tabs;
    }, [canDeposit, canWithdraw, canFX, canVaultTransfer, canViewJournal, isSupervisor, pendingRequestsCount, approvedReadyCount, vaultTransfers.length, transactions.length]);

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
            toast.error(translate("Dual-Control Violation: You initiated this cash skim request. An independent supervisor must verify and accept the cash into vault safe."));
            return;
        }
        if (vt.direction === "VAULT_TO_DRAWER" && vt.approved_by && user?.id && vt.approved_by === user.id) {
            toast.error(translate("Dual-Control Violation: You approved and handed over this cash float. The receiving cashier must count and confirm receipt into their drawer."));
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
                title: "Till Balance Remaining, Vault Transfer Required",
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
                        title={translate("Dismiss notification")}
                    >
                        
                    </button>
                </div>
            )}

            {actionSuccess && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start justify-between shadow-sm animate-fade-in">
                    <div className="flex items-center gap-3">
                        <p className="text-xs font-bold text-emerald-900">{actionSuccess}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => setActionSuccess(null)}
                        className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-600 hover:text-emerald-900 transition flex-shrink-0 cursor-pointer"
                        title={translate("Dismiss notification")}
                    >
                        
                    </button>
                </div>
            )}

            {/* ═══════════════════ TOP HEADER & CONTEXT BAR ═══════════════════ */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-paper-2 p-5 rounded-2xl border border-rule/80 shadow-xs">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-xl font-extrabold text-ink tracking-tight">{translate("Teller Workstation & Cash Counter")}</h1>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                        {translate("Client verification, cash deposits, withdrawals, FX exchange, and till balancing.")}</p>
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
                                     {b.name} ({b.code})
                                </option>
                            ))}
                            {branches.length === 0 && <option value="">{translate("No Branches")}</option>}
                        </Select>
                    </div>

                    {!canViewOtherVaults ? (
                        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs font-bold shadow-xs">
                            <div className="flex flex-col">
                                <span className="text-[10px] text-indigo-500 font-medium ">{translate("Your Assigned Till")}</span>
                                <span className="truncate max-w-[170px]">{activeDrawer ? `${activeDrawer.name} (${activeDrawer.code})` : translate("My Till Drawer")}</span>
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
                                        {d.name} ({d.code}), {d.currency_code}
                                    </option>
                                ))}
                                {drawers.length === 0 && <option value="">{translate("No Till Drawers Found")}</option>}
                            </Select>
                        </div>
                    )}

                    {isMyDrawer && activeDrawer && Boolean(activeDrawer.has_pin && activeDrawer.is_pin_required) && !isDeskLocked && (
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={handleLockDesk}
                            className="text-xs py-1.5 px-3 bg-paper-3 hover:bg-rose-50 text-ink-2 hover:text-rose-700 font-bold border border-rule-2 hover:border-rose-200 rounded-xl flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                            title={translate("Lock teller desk workstation")}
                        >
                            <span>{translate("Lock Desk")}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Financial GL Ledger Warning Banner */}
            <FinancialGLBanner actionContext="opening shifts, accepting deposits, paying withdrawals, or requesting cash transfers" />

            {/* ═══════════════════ COUNTER WORKSTATION ACCESS GATE / PIN LOCK SCREEN ═══════════════════ */}
            {isDeskLocked && activeDrawer ? (
                <div className="flex flex-col items-center justify-center py-10 px-4 animate-fade-in">
                    <div className="w-full max-w-md bg-paper-2 rounded-3xl shadow-2xl border border-rule/90 overflow-hidden relative">
                        <div className="h-2.5 bg-chrome" />

                        <div className="p-8 space-y-6">
                            <div className="text-center space-y-2">
                                <h2 className="text-xl font-extrabold text-ink tracking-tight">
                                    {translate("Counter Workstation Locked")}</h2>
                                <p className="text-xs text-muted max-w-xs mx-auto">
                                    {translate("Please enter your Counter Authorization PIN or Password to unlock this till desk and perform cash operations.")}</p>
                            </div>

                            <div className="p-3.5 rounded-2xl bg-paper-3 border border-rule/80 flex items-center justify-between">
                                <div className="space-y-0.5">
                                    <span className="text-[10px] font-bold  text-muted">{translate("Target Cash Till")}</span>
                                    <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                                        <span>{activeDrawer.name} ({activeDrawer.code})</span>
                                    </div>
                                    {activeDrawer.assigned_user_id && (
                                        <div className="text-[11px] text-muted">
                                            {translate("Cashier:")}{' '}<strong className="text-ink-2">{staffUserMap.get(activeDrawer.assigned_user_id)?.employee_name || staffUserMap.get(activeDrawer.assigned_user_id)?.username || "Assigned"}</strong>
                                        </div>
                                    )}
                                </div>
                                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-accent border border-indigo-200 text-[11px] font-extrabold">
                                    {activeDrawer.currency_code}
                                </span>
                            </div>

                            {deskUnlockError && (
                                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                                    <span>{deskUnlockError}</span>
                                </div>
                            )}

                            <form onSubmit={handleUnlockDesk} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label className="text-xs font-bold text-ink-2 flex items-center justify-between">
                                        <span>{translate("Authorization PIN / Password")}</span>
                                        <button
                                            type="button"
                                            onClick={() => setShowDeskUnlockPassword((prev) => !prev)}
                                            className="text-[11px] text-accent hover:text-indigo-800 font-semibold cursor-pointer"
                                        >
                                            {showDeskUnlockPassword ? translate("Hide") : translate("Show")}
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
                                        placeholder={translate("Enter PIN / Password")}
                                        className="w-full px-4 py-3 text-center  text-lg font-mono font-black rounded-xl border border-rule-2 focus:outline-none focus:ring-2 focus:ring-accent focus:border-accent bg-paper-3/50 transition"
                                    />
                                </div>

                                <Button
                                    type="submit"
                                    variant="primary"
                                    disabled={!deskUnlockPin.trim() || isVerifyingDeskUnlock}
                                    className="w-full py-3.5 bg-chrome hover:from-indigo-700 hover:to-violet-700 text-white font-black text-sm shadow-md rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    {isVerifyingDeskUnlock ? (
                                        <>
                                            <span className="animate-spin text-sm">⌛</span>
                                            <span>{translate("Verifying Authorization...")}</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>{translate("Unlock Workstation")}</span>
                                        </>
                                    )}
                                </Button>
                            </form>

                            {/* <div className="pt-2 border-t border-rule flex items-center justify-between text-[11px] text-muted">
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
                                    className="text-accent hover:underline font-semibold cursor-pointer"
                                >
                                    Configure PIN 
                                </button>
                            </div> */}
                        </div>
                    </div>
                </div>
            ) : (
                <>

                    {/* ═══════════════════ TILL HOLDING LIMIT EXCEEDED / SKIM ALERT BANNER ═══════════════════ */}
                    {isExceedingHolding && (
                        <div className="p-4 rounded-2xl bg-chrome text-white shadow-lg border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-fade-in">
                            <div className="flex items-start gap-3.5">
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="px-2 py-0.5 rounded-md bg-paper-2/20 text-white text-[10px] font-black ">
                                            {translate("Holding Limit Exceeded")}</span>
                                        <h4 className="text-sm font-black tracking-tight">
                                            {translate("Cash Skim Required: Till exceeds maximum threshold")}</h4>
                                    </div>
                                    <p className="text-xs text-amber-100 font-medium leading-relaxed">
                                        {translate("Till")}{' '}<strong>{activeDrawer?.name}</strong> {translate("holds")}{' '}<strong>{formatMoney(drawerBalance)} {activeDrawer?.currency_code}</strong>{translate(", exceeding maximum limit (")}<strong>{formatMoney(maxHolding)} {activeDrawer?.currency_code}</strong>{translate(") by")}{' '}<strong className="underline text-white font-extrabold">{formatMoney(excessHoldingAmount)} {activeDrawer?.currency_code}</strong>{translate(". Under CBS policy, please skim surplus cash to the master vault.")}</p>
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
                                                : "bg-paper-2 hover:bg-amber-50 text-rose-900 font-black text-xs shadow-md border border-white py-2 px-3.5 whitespace-nowrap"
                                        }
                                        title={
                                            pendingSkimTransfer
                                                ? `Cash Skim #${pendingSkimTransfer.transfer_number} (${formatMoney(pendingSkimTransfer.amount)} ${activeDrawer?.currency_code}) is already initiated (${pendingSkimTransfer.status}). Multiple requests are blocked.`
                                                : `Skim excess holding (${formatMoney(excessHoldingAmount)} ${activeDrawer?.currency_code}) to vault`
                                        }
                                    >
                                        {pendingSkimTransfer
                                            ? `⏳ Skim Pending (#${pendingSkimTransfer.transfer_number})`
                                            : `Skim Excess (${formatMoney(excessHoldingAmount)} ${activeDrawer?.currency_code})`}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══════════════════ HERO TILL & ACTIVE SHIFT STATUS ═══════════════════ */}
                    {activeDrawer && (
                        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                            {/* Drawer Till Card (5 cols) */}
                            <div className="xl:col-span-5 min-w-0 bg-chrome text-white p-4 sm:p-5 rounded-2xl shadow-lg border border-slate-700/60 relative overflow-hidden flex flex-col justify-between space-y-4">
                                <div className="relative z-10 space-y-3.5">
                                    {/* Top row: Till Code and Shift Status Badge */}
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-500/20 text-indigo-200 border border-indigo-400/30  shadow-inner">
                                                {translate("Till #")}{activeDrawer.code}
                                            </span>
                                            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-paper-2/10 text-slate-200 border border-white/10">
                                                {activeDrawer.currency_code}
                                            </span>
                                        </div>
                                        <span
                                            className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold shadow-xs ${currentSession?.status === "OPEN"
                                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse"
                                                : pendingOpenSession
                                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 animate-pulse"
                                                    : pendingCloseSession
                                                        ? "bg-indigo-500/20 text-indigo-300 border border-accent/40 animate-pulse"
                                                        : "bg-slate-700/50 text-slate-300 border border-slate-600/40"
                                                }`}
                                        >
                                            {currentSession?.status === "OPEN"
                                                ? translate(" SHIFT ACTIVE")
                                                : pendingOpenSession
                                                    ? translate("⏳ OPEN APPROVAL PENDING")
                                                    : pendingCloseSession
                                                        ? translate("⏳ CLOSE APPROVAL PENDING")
                                                        : translate(" DRAWER CLOSED")}
                                        </span>
                                    </div>

                                    {/* Assigned Teller, Vault & Counter PIN Badges */}
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {activeDrawer.assigned_user_id ? (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 text-[11px] font-medium">
                                                <span>
                                                    {translate("Teller:")}{' '}<strong>{staffUserMap.get(activeDrawer.assigned_user_id)?.employee_name || staffUserMap.get(activeDrawer.assigned_user_id)?.username || "Assigned"}</strong>
                                                    {activeDrawer.assigned_user_id === user?.id && " (You)"}
                                                </span>
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-950/60 text-amber-300 border border-amber-500/40 text-[11px] font-medium">
                                                <span>{translate("Unassigned Till")}</span>
                                            </span>
                                        )}

                                        {activeDrawer.vault_id && (
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-950/60 text-indigo-300 border border-accent/40 text-[11px]">
                                                <span>{translate("Vault:")}{' '}{vaults.find((v) => v.id === activeDrawer.vault_id)?.name || "Master Vault"}</span>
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
                                                title={translate("Configure Counter Transaction Authorization Password / PIN")}
                                            >
                                                <span>{activeDrawer.is_pin_required && activeDrawer.has_pin ? translate("") : activeDrawer.has_pin ? translate("") : translate("")}</span>
                                                <span>{activeDrawer.is_pin_required && activeDrawer.has_pin ? translate("PIN Active") : activeDrawer.has_pin ? translate("PIN Disabled") : translate("Set PIN")}</span>
                                            </button>
                                        )}
                                    </div>

                                    {/* Physical Cash Display */}
                                    <div className="p-3.5 bg-slate-950/50 rounded-xl border border-slate-700/50">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-bold text-muted ">
                                                {translate("Current Till Physical Cash")}</span>
                                            {isExceedingHolding && (
                                                <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-rose-500 text-white animate-pulse">{translate("EXCEEDS MAX")}</span>
                                            )}
                                        </div>
                                        <div className="text-xl sm:text-2xl font-bold tabular-nums break-words text-white tracking-tight mt-1">
                                            {formatMoney(drawerBalance)} <span className="text-base font-semibold text-muted">{activeDrawer.currency_code}</span>
                                        </div>
                                    </div>

                                    {/* Pending Open Approval Supervisor Banner */}
                                    {pendingOpenSession && (
                                        <div className="p-3 bg-amber-950/80 border border-amber-500/50 rounded-xl text-amber-200 text-xs space-y-2 animate-fade-in">
                                            <div>
                                                <strong className="block font-bold text-amber-100 text-xs">{translate("Shift Opening Pending Approval")}</strong>
                                                <p className="text-[11px] text-amber-300/90 mt-0.5">
                                                    {translate("Session #")}{pendingOpenSession.session_number} {translate("• Starting Float:")}{' '}<strong>{formatMoney(pendingOpenSession.opening_balance)} {pendingOpenSession.currency_code}</strong>
                                                </p>
                                            </div>
                                            {pendingOpenSession.teller_user_id === user?.id || pendingOpenSession.opened_by === user?.id ? (
                                                <div className="p-2 bg-amber-900/60 rounded-lg border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-1.5">
                                                    <span><strong>{translate("Dual-Control Enforced:")}</strong> {translate("Supervisor verification required.")}</span>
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
                                                        {approveOpenShiftMutation.isPending ? translate("Approving...") : translate("Approve Shift Open")}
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
                                                    >{translate("Reject")}</Button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Pending Close Approval Supervisor Banner */}
                                    {pendingCloseSession && (
                                        <div className="p-3 bg-indigo-950/80 border border-indigo-400/50 rounded-xl text-indigo-200 text-xs space-y-2 animate-fade-in">
                                            <div>
                                                <strong className="block font-bold text-indigo-100 text-xs">{translate("Shift Close & Cash Count Pending Verification")}</strong>
                                                <div className="text-[11px] text-indigo-300 mt-0.5 flex flex-wrap gap-x-3">
                                                    <span>{translate("Counted:")}{' '}<strong>{formatMoney(pendingCloseSession.counted_balance)} {pendingCloseSession.currency_code}</strong></span>
                                                    <span>{translate("Expected:")}{' '}<strong>{formatMoney(pendingCloseSession.closing_balance)}</strong></span>
                                                    <span className={Number(pendingCloseSession.overage_shortage) !== 0 ? "text-amber-300 font-bold" : "text-emerald-300"}>
                                                        {translate("Variance:")}{' '}{formatMoney(pendingCloseSession.overage_shortage)}
                                                    </span>
                                                </div>
                                            </div>
                                            {pendingCloseSession.teller_user_id === user?.id || pendingCloseSession.closed_by === user?.id || pendingCloseSession.opened_by === user?.id ? (
                                                <div className="p-2 bg-indigo-900/60 rounded-lg border border-indigo-400/30 text-[11px] text-indigo-200 flex items-center gap-1.5">
                                                    <span><strong>{translate("Dual-Control Enforced:")}</strong> {translate("Supervisor sign-off required.")}</span>
                                                </div>
                                            ) : canApproveShift && (
                                                <div className="flex items-center gap-2 pt-1 border-t border-accent/30">
                                                    <Button
                                                        size="sm"
                                                        variant="primary"
                                                        disabled={approveCloseShiftMutation.isPending}
                                                        onClick={() => approveCloseShiftMutation.mutate(pendingCloseSession.id)}
                                                        className="bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs py-1 flex-1"
                                                    >
                                                        {approveCloseShiftMutation.isPending ? translate("Approving...") : translate("Approve & Lock Shift")}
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
                                                        {translate("↩ Reject")}</Button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Compact Specs & Dedicated COA */}
                                    <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-950/40 border border-slate-700/50 text-[11px]">
                                        <div>
                                            <span className="text-[10px] text-muted block font-semibold">{translate("Min Float / Max Hold")}</span>
                                            <span className="font-bold text-slate-200">
                                                {formatMoney(activeDrawer.min_balance)} / {activeDrawer.max_balance ? formatMoney(activeDrawer.max_balance) : translate("No Limit")}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] text-amber-300 block font-semibold"> {translate("Till COA Account")}</span>
                                            <span className="font-mono font-bold text-white truncate block" title={drawerCoa?.name || `Cash in Till - ${activeDrawer.name}`}>
                                                {drawerCoa?.code || `1010-${activeDrawer.code}`}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Float Refill Precondition Status */}
                                    {hasApprovedRefill ? (
                                        <div className="p-2 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-[11px] text-emerald-300 flex items-center gap-2">
                                            <span className="truncate">
                                                {translate("Refill #")}{latestRefill.transfer_number} • <strong>{formatMoney(latestRefill.amount)} {activeDrawer.currency_code}</strong> {translate("(Ready)")}</span>
                                        </div>
                                    ) : hasPendingRefill ? (
                                        <div className="p-2 bg-amber-950/60 border border-amber-500/40 rounded-xl text-[11px] text-amber-300 flex items-center gap-2">
                                            <span>⏳</span>
                                            <span className="truncate">
                                                {translate("Refill #")}{latestRefill.transfer_number} ({formatMoney(latestRefill.amount)} {activeDrawer.currency_code}{translate(") awaits approval")}</span>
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
                                                        <span>{translate("End Shift & Reconcile")}</span>
                                                    </Button>
                                                ) : null
                                            ) : pendingOpenSession ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled
                                                    className="flex-1 font-bold bg-amber-500/20 text-amber-200 border-amber-400/40 text-xs py-2"
                                                >
                                                    {translate("⏳ Opening Approval Pending")}</Button>
                                            ) : pendingCloseSession ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled
                                                    className="flex-1 font-bold bg-indigo-500/20 text-indigo-200 border-indigo-400/40 text-xs py-2"
                                                >
                                                    {translate("⏳ Closing Approval Pending")}</Button>
                                            ) : canOpenShift ? (
                                                <Button
                                                    variant="primary"
                                                    size="sm"
                                                    onClick={handleOpenShiftClick}
                                                    className="flex-1 font-black bg-emerald-600 hover:bg-emerald-700 shadow-md py-2 text-xs flex items-center justify-center gap-1.5 text-white"
                                                >
                                                    <span>{translate("Request Shift Open")}</span>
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
                                                        className="bg-accent/70 hover:bg-accent text-white border-indigo-400/40 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                        title={translate("Request cash float refill from Branch Master Vault")}
                                                    >
                                                        <span>{translate("Refill")}</span>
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
                                                        className="bg-paper-2/10 hover:bg-paper-2/20 text-white border-white/20 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                        title={translate("Transfer surplus cash back to Master Vault")}
                                                    >
                                                        <span>{translate("Skim")}</span>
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
                                                className="bg-paper-2/10 hover:bg-paper-2/20 text-white border-white/20 text-[11px] font-semibold py-1.5 flex items-center justify-center gap-1"
                                                title={translate("Physical Bill & Coin Counter")}
                                            >
                                                <span>{translate("Calc")}</span>
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="relative z-10 pt-2">
                                        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-700/60 text-xs text-slate-300 flex items-center justify-between gap-2 shadow-inner">
                                            <div className="flex items-center gap-2">
                                                <div>
                                                    <span className="font-semibold text-white block text-xs">
                                                        {translate("Supervision Mode,")}{' '}{activeDrawer.name}
                                                    </span>
                                                    <span className="text-[10px] text-muted block">
                                                        {translate("Cashier:")}{' '}<strong className="text-slate-200">{staffUserMap.get(activeDrawer.assigned_user_id || "")?.full_name || "Another Staff Teller"}</strong>
                                                    </span>
                                                </div>
                                            </div>
                                            <span className="text-[10px] font-bold px-2 py-1 rounded bg-indigo-950 text-indigo-300 border border-accent/30">
                                                {translate("Supervisor")}</span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Active Shift Analytics Banner (7 cols) */}
                            <div className="xl:col-span-7 min-w-0 bg-paper-2 p-4 sm:p-5 rounded-2xl border border-rule/80 shadow-xs flex flex-col justify-between space-y-4">
                                {/* Header Row */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="min-w-0">
                                            <span className="font-extrabold text-sm text-ink block leading-tight truncate">
                                                {currentSession ? `Shift Session: ${currentSession.session_number}` : translate("No Active Working Shift")}
                                            </span>
                                            {currentSession ? (
                                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted mt-0.5">
                                                    <span className="inline-flex items-center gap-1 font-mono font-medium text-accent whitespace-nowrap">
                                                        <span>{translate("⏰ Opened:")}</span>
                                                        <strong>{new Date(currentSession.opened_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
                                                    </span>
                                                    <span>•</span>
                                                    <span className="text-emerald-700 font-semibold whitespace-nowrap">{translate("Active Realtime Sync")}</span>
                                                </div>
                                            ) : (
                                                <span className="text-[11px] text-muted">{translate("Till counter is locked until shift opening")}</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-paper-3 border border-rule text-xs text-ink-2 flex-shrink-0">
                                        <span> {translate("Cashier:")}</span>
                                        <strong className="text-ink font-bold">{user?.username || "Active Teller"}</strong>
                                    </div>
                                </div>

                                {currentSession ? (
                                    <>
                                        {/* Real-Time Mathematical Ledger Reconciliation Strip */}
                                        <div className="p-3.5 rounded-xl bg-chrome border border-rule/80 space-y-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[10px] font-extrabold  text-muted flex items-center gap-1 flex-shrink-0">
                                                    <span>{translate("Live Till Position Ledger Formula")}</span>
                                                </span>
                                                {Number(drawerBalance) === Number(Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out)) ? (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold border border-emerald-300/60 flex-shrink-0">
                                                        <span>{translate("In Perfect Balance (0.00 Variance)")}</span>
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-bold border border-amber-300/60 flex-shrink-0">
                                                        <span>{translate("Variance:")}{' '}{formatMoney(Number(drawerBalance) - (Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out)))} {currentSession.currency_code}</span>
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-ink-2 font-medium">
                                                <span className="px-2 py-1 rounded-md bg-paper-2 border border-rule shadow-2xs whitespace-nowrap">
                                                    {translate("Float:")}{' '}<strong>{formatMoney(currentSession.opening_balance)}</strong>
                                                </span>
                                                <span className="text-emerald-600 font-bold text-sm">+</span>
                                                <span className="px-2 py-1 rounded-md bg-emerald-50/80 border border-emerald-200 text-emerald-800 shadow-2xs whitespace-nowrap">
                                                    {translate("In:")}{' '}<strong>{formatMoney(currentSession.total_cash_in)}</strong>
                                                </span>
                                                <span className="text-rose-600 font-bold text-sm">−</span>
                                                <span className="px-2 py-1 rounded-md bg-rose-50/80 border border-rose-200 text-rose-800 shadow-2xs whitespace-nowrap">
                                                    {translate("Out:")}{' '}<strong>{formatMoney(currentSession.total_cash_out)}</strong>
                                                </span>
                                                <span className="text-muted font-bold text-sm">=</span>
                                                <span className="px-2.5 py-1 rounded-md bg-indigo-900 text-white font-black shadow-xs whitespace-nowrap">
                                                    {translate("Net:")}{' '}{formatMoney(Number(currentSession.opening_balance) + Number(currentSession.total_cash_in) - Number(currentSession.total_cash_out))} {currentSession.currency_code}
                                                </span>
                                            </div>
                                        </div>

                                        {/* 4 KPI Metric Cards */}
                                        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-2.5 sm:gap-3 text-xs">
                                            <div className="p-3 bg-paper-3 hover:bg-paper-3/70 transition rounded-xl border border-rule/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-muted text-[11px] gap-1">
                                                    <span className="truncate">{translate("Opening Float")}</span>
                                                </div>
                                                <span className="font-black text-ink text-sm block mt-1 truncate">
                                                    {formatMoney(currentSession.opening_balance)} <span className="text-[10px] font-normal text-muted">{currentSession.currency_code}</span>
                                                </span>
                                                <span className="text-[10px] text-muted block mt-0.5 truncate">{translate("Starting baseline")}</span>
                                            </div>

                                            <div className="p-3 bg-emerald-50/70 hover:bg-emerald-50 transition rounded-xl border border-emerald-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-emerald-700 text-[11px] font-medium gap-1">
                                                    <span className="truncate">{translate("Total Cash In")}</span>
                                                </div>
                                                <span className="font-black text-emerald-800 text-sm block mt-1 truncate">
                                                    +{formatMoney(currentSession.total_cash_in)}
                                                </span>
                                                <span className="text-[10px] text-emerald-600/80 block mt-0.5 truncate">{translate("Deposits & receipts")}</span>
                                            </div>

                                            <div className="p-3 bg-rose-50/70 hover:bg-rose-50 transition rounded-xl border border-rose-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-rose-700 text-[11px] font-medium gap-1">
                                                    <span className="truncate">{translate("Total Cash Out")}</span>
                                                </div>
                                                <span className="font-black text-rose-800 text-sm block mt-1 truncate">
                                                    -{formatMoney(currentSession.total_cash_out)}
                                                </span>
                                                <span className="text-[10px] text-rose-600/80 block mt-0.5 truncate">{translate("Withdrawals & payouts")}</span>
                                            </div>

                                            <div className="p-3 bg-indigo-50/70 hover:bg-indigo-50 transition rounded-xl border border-indigo-200/80 shadow-2xs min-w-0">
                                                <div className="flex items-center justify-between text-accent text-[11px] font-medium gap-1">
                                                    <span className="truncate">{translate("Txn Volume")}</span>
                                                </div>
                                                <span className="font-black text-indigo-950 text-sm block mt-1 truncate">
                                                    {currentSession.transaction_count} <span className="text-[10px] font-medium text-accent">{translate("txns")}</span>
                                                </span>
                                                <span className="text-[10px] text-indigo-500 block mt-0.5 truncate">{translate("Movements posted")}</span>
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <div className="p-8 text-center bg-paper-3 rounded-xl border border-dashed border-rule text-xs text-muted space-y-2">
                                        <p className="font-bold text-ink-2 text-sm">{translate("Till is currently closed")}</p>
                                        <p className="text-xs text-muted max-w-md mx-auto">
                                            {translate("Click")}{' '}<strong>{translate("\"Request Shift Open\"")}</strong> {translate("on the left to verify starting float and commence counter operations.")}</p>
                                    </div>
                                )}

                                {/* Footer Information Row */}
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted pt-2 border-t border-rule">
                                    <span className="inline-flex items-center gap-1 flex-shrink-0">
                                        <span>{translate("Master Vault:")}{' '}<strong>{vaults.length} {translate("Vault(s) Online")}</strong></span>
                                    </span>
                                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted flex-shrink-0">
                                        <span>{translate("COA:")}</span>
                                        <strong>{drawerCoa?.code || `1010-${activeDrawer.code}`}</strong>
                                    </span>
                                    <span className="inline-flex items-center gap-1 flex-shrink-0">
                                        <span>{translate("System Date:")}</span>
                                        <strong>{new Date().toLocaleDateString()}</strong>
                                    </span>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═══════════════════ STEP 1: CLIENT SEARCH & 360 IDENTIFICATION ═══════════════════ */}
                    {(canDeposit || canWithdraw || canFX) && (
                        <div className="bg-paper-2 rounded-2xl border border-indigo-100 shadow-sm p-5 space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rule pb-3">
                                <div className="flex items-center gap-2">
                                    <span className="w-7 h-7 rounded-lg bg-accent text-white flex items-center justify-center font-bold text-xs shadow-xs">
                                        1
                                    </span>
                                    <div>
                                        <h2 className="text-sm font-extrabold text-ink">{translate("Customer Identification & KYC Verification")}</h2>
                                        <p className="text-[11px] text-muted">
                                            {translate("Search for customer by Name, Account Number, Client ID, or Phone before initiating counter transactions.")}</p>
                                    </div>
                                </div>

                                {selectedClient && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs px-2.5 py-1 bg-emerald-100 text-emerald-800 font-bold rounded-lg flex items-center gap-1.5">
                                            <span>{translate("Verified:")}</span>
                                            <span>{getClientDisplayName(selectedClient)}</span>
                                        </span>
                                        <Button variant="ghost" size="sm" onClick={handleClearClient} className="text-xs">{translate("Switch Client")}</Button>
                                    </div>
                                )}

                                {isWalkIn && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs px-2.5 py-1 bg-amber-100 text-amber-800 font-bold rounded-lg">
                                             {translate("Walk-in Non-Account Customer")}</span>
                                        <Button variant="ghost" size="sm" onClick={handleClearClient} className="text-xs">
                                             {translate("Find Account Client")}</Button>
                                    </div>
                                )}
                            </div>

                            {/* Search Bar when no client selected */}
                            {!selectedClient && !isWalkIn && (
                                <div className="space-y-3">
                                    <div className="flex flex-col sm:flex-row gap-2">
                                        <div className="relative flex-1">
                                            <input
                                                type="text"
                                                placeholder={translate("Search by Client Name, Account # (e.g. 1001-...), Client Code, Phone, or National ID...")}
                                                value={clientSearchQuery}
                                                onChange={(e) => setClientSearchQuery(e.target.value)}
                                                className="w-full pl-9 pr-4 py-2.5 text-xs bg-paper-3 border border-rule-2 rounded-xl focus:bg-paper-2 focus:ring-2 focus:ring-accent focus:border-accent outline-none transition font-medium"
                                            />
                                            {clientSearchQuery && (
                                                <button
                                                    type="button"
                                                    onClick={() => setClientSearchQuery("")}
                                                    className="absolute right-3 top-2.5 text-muted hover:text-ink-2 text-xs font-bold"
                                                >
                                                    
                                                </button>
                                            )}
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={handleProceedAsWalkIn}
                                            className="whitespace-nowrap text-xs text-ink-2 hover:text-ink border-rule-2"
                                        >
                                             {translate("Proceed as Walk-in Customer")}</Button>
                                    </div>

                                    {/* Search Results Dropdown / Grid */}
                                    {clientSearchQuery.trim() && (
                                        <div className="border border-rule rounded-xl overflow-hidden shadow-lg bg-paper-2 max-h-72 overflow-y-auto divide-y divide-rule">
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
                                                            <div className="w-10 h-10 rounded-full bg-indigo-100 text-accent flex items-center justify-center font-bold text-xs overflow-hidden border border-indigo-200 flex-shrink-0">
                                                                {photo ? (
                                                                    <img src={photo} alt={translate("Client")} className="w-full h-full object-cover" />
                                                                ) : (
                                                                    clientName.charAt(0).toUpperCase()
                                                                )}
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="font-bold text-ink text-xs">{clientName}</span>
                                                                    <span className="text-[10px] px-1.5 py-0.2 bg-paper-3 text-ink-2 rounded font-mono font-semibold">
                                                                        {client.client_number}
                                                                    </span>
                                                                    <span className="text-[10px] px-1.5 py-0.2 bg-indigo-50 text-accent rounded font-semibold">
                                                                        {client.client_type_code || (client as any).client_type || "INDIVIDUAL"}
                                                                    </span>
                                                                </div>
                                                                <div className="text-[11px] text-muted flex items-center gap-3 mt-0.5">
                                                                    <span>{translate("Phone:")}{' '}<strong>{client.phone || "N/A"}</strong></span>
                                                                    <span>{translate("Accounts:")}{' '}<strong className="text-accent">{clientAccs.length} {translate("CASA Accounts")}</strong></span>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        <Button variant="primary" size="sm" className="text-xs font-bold pointer-events-none">
                                                            {translate("Select Client")}</Button>
                                                    </div>
                                                );
                                            })}

                                            {searchedClients.length === 0 && (
                                                <div className="p-6 text-center text-muted text-xs">
                                                    {translate("No clients found matching")}{' '}<strong>"{clientSearchQuery}"</strong>.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Selected Client 360 Verification Card */}
                            {selectedClient && (
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 bg-paper-3 p-4 rounded-xl border border-rule/80">
                                    {/* Customer Photo & Verification (3 cols) */}
                                    <div className="lg:col-span-3 min-w-0 flex flex-col items-center justify-center p-3 bg-paper-2 rounded-xl border border-rule space-y-2 text-center">
                                        <div className="w-20 h-20 rounded-full bg-indigo-100 text-accent flex items-center justify-center font-bold text-xl overflow-hidden border-2 border-indigo-300 shadow-xs">
                                            {clientMedia?.photoUrl ? (
                                                <img src={clientMedia.photoUrl} alt={translate("Client Photo")} className="w-full h-full object-cover" />
                                            ) : (
                                                getClientDisplayName(selectedClient).charAt(0).toUpperCase()
                                            )}
                                        </div>
                                        <div>
                                            <h3 className="font-extrabold text-ink text-xs">
                                                {getClientDisplayName(selectedClient)}
                                            </h3>
                                            <span className="text-[10px] text-muted font-mono block">{translate("ID:")}{' '}{selectedClient.national_identity || selectedClient.client_number}</span>
                                        </div>

                                        {/* Signature Specimen Preview */}
                                        <div className="w-full pt-1 border-t border-rule">
                                            <span className="text-[9px] text-muted block  font-semibold">{translate("Signature Specimen")}</span>
                                            {clientMedia?.signatureUrl ? (
                                                <div className="h-10 bg-paper-3 border border-rule rounded p-0.5 mt-1 flex items-center justify-center overflow-hidden">
                                                    <img src={clientMedia.signatureUrl} alt={translate("Signature")} className="max-h-full object-contain" />
                                                </div>
                                            ) : (
                                                <span className="text-[10px] text-amber-600 block mt-0.5 font-medium">{translate("No Specimen on file")}</span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Customer Details & Active Accounts List (9 cols) */}
                                    <div className="lg:col-span-9 min-w-0 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
                                            <div className="text-xs text-ink-2 space-x-3">
                                                <span>{translate("Phone:")}{' '}<strong className="text-ink">{selectedClient.phone || "N/A"}</strong></span>
                                                <span>{translate("Email:")}{' '}<strong className="text-ink">{selectedClient.email || "N/A"}</strong></span>
                                                <span>{translate("Branch:")}{' '}<strong className="text-ink">{branches.find((b) => b.id === selectedClient.branch_id)?.name || "Main Branch"}</strong></span>
                                            </div>
                                            <Badge color="green">{translate("KYC VERIFIED")}</Badge>
                                        </div>

                                        {/* Client Accounts Portfolio */}
                                        <div>
                                            <span className="text-[11px] font-bold text-ink-2 block mb-1.5 ">
                                                {translate("Active Deposit / CASA Accounts (")}{clientAccounts.length})
                                            </span>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                                {clientAccounts.map((acc) => {
                                                    const bal = Number(acc.balance?.available_balance ?? acc.balance?.current_balance ?? 0);
                                                    const isSelectedDeposit = depositForm.account_id === acc.id;
                                                    const isSelectedWithdraw = withdrawForm.account_id === acc.id;

                                                    return (
                                                        <div
                                                            key={acc.id}
                                                            className={`p-3 bg-paper-2 rounded-xl border transition ${isSelectedDeposit || isSelectedWithdraw
                                                                ? "border-accent ring-2 ring-accent/20 shadow-xs"
                                                                : "border-rule hover:border-rule-2"
                                                                }`}
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-[10px] px-1.5 py-0.2 rounded font-semibold bg-paper-3 text-ink-2 font-mono">
                                                                    {acc.account_type_code}
                                                                </span>
                                                                <span className="text-[10px] font-bold text-muted">{acc.currency_code}</span>
                                                            </div>

                                                            <div className="font-mono font-bold text-ink text-xs mt-1">
                                                                {acc.account_number}
                                                            </div>

                                                            <div className="text-muted text-[11px] mt-0.5">
                                                                {translate("Avail:")}{' '}<strong className="text-emerald-700 font-extrabold">{formatMoney(bal)} {acc.currency_code}</strong>
                                                            </div>

                                                            {/* Quick Action Buttons */}
                                                            {(canDeposit || canWithdraw) && (
                                                                <div className={`grid ${canDeposit && canWithdraw ? "grid-cols-2" : "grid-cols-1"} gap-1.5 pt-2 mt-2 border-t border-rule`}>
                                                                    {canDeposit && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleActionOnAccount(acc, "DEPOSIT")}
                                                                            className="py-1 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold transition text-center"
                                                                        >
                                                                             {translate("Deposit")}</button>
                                                                    )}
                                                                    {canWithdraw && (
                                                                        ["CURRENT", "CHECKING"].includes((acc.account_type_code || "").toUpperCase()) ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleActionOnAccount(acc, "WITHDRAWAL")}
                                                                                className="py-1 px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 text-[10px] font-bold transition text-center"
                                                                            >
                                                                                 {translate("Withdraw")}</button>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => {
                                                                                    setActionError({
                                                                                        title: "Direct Cash Withdrawal Restricted",
                                                                                        message: `Account #${acc.account_number} is a ${acc.account_type_code} account. Direct cash withdrawals are strictly permitted from CURRENT accounts only. Please transfer funds to the client's Current account first.`
                                                                                    });
                                                                                }}
                                                                                title={translate("Direct cash withdrawal prohibited on Savings/non-Current accounts. Transfer to Current account first.")}
                                                                                className="py-1 px-2 rounded-lg bg-paper-3 hover:bg-slate-200 text-muted text-[10px] font-medium transition text-center border border-dashed border-rule"
                                                                            >
                                                                                 {translate("No Cash Out")}</button>
                                                                        )
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}

                                                {clientAccounts.length === 0 && (
                                                    <div className="col-span-full p-4 text-center text-muted text-xs bg-paper-2 rounded-xl border border-dashed border-rule">
                                                        {translate("This client does not have any active CASA accounts registered.")}</div>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ═══════════════════ STEP 2: COUNTER OPERATIONS WORKSTATION ═══════════════════ */}
                    <div className="bg-paper-2 rounded-2xl border border-rule/80 shadow-xs overflow-hidden">
                        {availableTabs.length === 0 ? (
                            <div className="p-12 text-center bg-paper-3 border-t border-rule">
                                <div className="text-4xl mb-3"></div>
                                <h4 className="text-sm font-bold text-ink">{translate("Counter Operations Access Restricted")}</h4>
                                <p className="text-xs text-muted max-w-md mx-auto mt-1 leading-relaxed">
                                    {translate("Your account does not currently have permissions assigned for any counter operations (Cash Deposit, Cash Withdrawal, Foreign Currency FX, Vault Transfers, or Shift Journal). Contact your branch administrator to update your role permissions.")}</p>
                            </div>
                        ) : (
                            <>
                                <div className="flex items-center border-b border-rule bg-paper-3/70 px-4 overflow-x-auto">
                                    {availableTabs.map((tab) => (
                                        <button
                                            key={tab.key}
                                            type="button"
                                            onClick={() => setActiveTab(tab.key)}
                                            className={`flex items-center gap-2 py-3 px-4 text-xs font-bold border-b-2 transition whitespace-nowrap ${activeTab === tab.key
                                                ? "border-accent text-accent bg-paper-2 shadow-xs"
                                                : "border-transparent text-muted hover:text-ink hover:bg-paper-3/60"
                                                }`}
                                        >
                                            <span>{tab.label}</span>
                                            <span
                                                className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${tab.badgeColor || (activeTab === tab.key ? "bg-indigo-100 text-indigo-800" : "bg-slate-200/80 text-ink-2")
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
                                                <div className="border-b border-rule pb-3">
                                                    <h3 className="font-bold text-ink text-sm">{translate("Customer Cash Deposit (Credit CASA Account)")}</h3>
                                                    <p className="text-xs text-muted">
                                                        {translate("Accepts physical cash into teller till and immediately credits the customer's account balance.")}</p>
                                                </div>

                                                <Field label={translate("Target Customer Account")}>
                                                    <Select
                                                        value={depositForm.account_id}
                                                        onChange={(e) => setDepositForm({ ...depositForm, account_id: e.target.value })}
                                                        className="font-medium"
                                                    >
                                                        <option value="">{translate("-- Select Target Account to Credit --")}</option>
                                                        {(selectedClientId ? clientAccounts : eligibleDepositAccounts).map((a) => {
                                                            const holderClientId = getAccountPrimaryClientId(a);
                                                            const clientName = (holderClientId ? clientMap.get(holderClientId) : null) || "Client";
                                                            const bal = Number(a.balance?.available_balance ?? a.balance?.current_balance ?? 0);
                                                            const prod = a.product || (a.account_product_id ? productMap.get(a.account_product_id) : null);
                                                            const prodName = prod ? ` [${prod.name}]` : "";
                                                            return (
                                                                <option key={a.id} value={a.id}>
                                                                    {a.account_number} ({clientName}), {a.account_type_code}{prodName} {translate("• Bal:")}{' '}{formatMoney(bal)} {a.currency_code}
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
                                                            placeholder={translate("0.00")}
                                                            value={depositForm.amount}
                                                            onChange={(e) => setDepositForm({ ...depositForm, amount: e.target.value })}
                                                            className="font-bold text-base text-emerald-800"
                                                        />
                                                    </Field>
                                                    <Field label={translate("Counter Voucher / Slip Ref")}>
                                                        <div className="flex gap-1.5">
                                                            <Input
                                                                placeholder={translate("e.g. DEP-10492")}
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
                                                                {translate("Auto")}</Button>
                                                        </div>
                                                    </Field>
                                                </div>

                                                <Field label={translate("Transaction Narrative / Notes")}>
                                                    <Input
                                                        value={depositForm.description}
                                                        onChange={(e) => setDepositForm({ ...depositForm, description: e.target.value })}
                                                    />
                                                </Field>

                                                {/* ── Dynamic Deposit Tariff & Fee Breakdown Strip ── */}
                                                {selectedDepositAcc && depositAmt > 0 && (
                                                    <div className="p-3.5 rounded-xl border transition-colors animate-fade-in bg-paper-3 border-rule/90 space-y-2.5">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-extrabold text-xs text-ink">
                                                                    {depositFeeDef ? depositFeeDef.name : translate("Cash Deposit (Zero Fee / Free)")}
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
                                                                        +{formatMoney(appliedDepositFeeAmount)} {selectedDepositAcc.currency_code} {translate("Fee")}</span>
                                                                ) : (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                                        {waiveDepositFee ? translate("Waiver Applied (0.00)") : translate("Zero Fee / Free")}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {calculatedDepositFee ? (
                                                            <div className="text-[11px] text-ink-2 bg-paper-2 p-2.5 rounded-lg border border-rule/70 space-y-1">
                                                                <div className="flex justify-between items-center text-ink-2">
                                                                    <span>{translate("Tariff Rule Breakdown:")}</span>
                                                                    <span className="font-medium text-ink">{calculatedDepositFee.calculation_breakdown}</span>
                                                                </div>
                                                                <div className="flex justify-between items-center text-[10px] text-muted pt-1 border-t border-rule">
                                                                    <span>{translate("Base Tariff:")}{' '}<strong>{formatMoney(calculatedDepositFee.base_fee)}</strong></span>
                                                                    <span>{translate("Tax / VAT (")}{depositFeeDef?.tax_percentage || 0}%): <strong>{formatMoney(calculatedDepositFee.tax_amount)}</strong></span>
                                                                    <span>{translate("Total Tariff:")}{' '}<strong className="text-ink">{formatMoney(calculatedDepositFee.total_fee)} {calculatedDepositFee.currency_code}</strong></span>
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div className="text-[11px] text-emerald-700 bg-emerald-50/70 p-2.5 rounded-lg border border-emerald-200/70 flex items-center justify-between">
                                                                <span className="font-medium">{translate("Tariff Policy:")}</span>
                                                                <span className="font-semibold">{translate("Cash deposit operations are free of charge (0.00")}{' '}{selectedDepositAcc.currency_code} {translate("tariff)")}</span>
                                                            </div>
                                                        )}

                                                        {/* Fee Waiver Concession Checkbox */}
                                                        <div className="flex items-center justify-between pt-1 border-t border-rule text-xs">
                                                            <label className="flex items-center gap-2 cursor-pointer select-none text-ink-2 font-medium">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={waiveDepositFee}
                                                                    onChange={(e) => setWaiveDepositFee(e.target.checked)}
                                                                    className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500 border-rule-2 cursor-pointer"
                                                                />
                                                                <span>{translate("Waive / Exempt customer from deposit fee (Supervisor discretion)")}</span>
                                                            </label>
                                                            {waiveDepositFee && (
                                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                                                                     {translate("100% Waived")}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>{translate("Counter Authorization PIN *")}</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder={translate("Enter counter security PIN...")}
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                                                title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                                            >
                                                                {showTxPin ? translate("") : translate("")}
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
                                                        <span>{translate("Confirm Cash Deposit of")}{' '}{formatMoney(depositAmt)} {activeDrawer?.currency_code || "RWF"}</span>
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Right: Live Impact Preview */}
                                            <div className="lg:col-span-5 min-w-0 bg-paper-3 p-4 rounded-xl border border-rule/80 space-y-3">
                                                <span className="font-bold text-xs text-ink block border-b border-rule pb-2">{translate("Live Impact Preview")}</span>

                                                {selectedDepositAcc ? (
                                                    <div className="space-y-2 text-xs">
                                                        <div className="p-3 bg-paper-2 rounded-lg border border-rule space-y-1">
                                                            <span className="text-[10px] text-muted  font-semibold">{translate("Customer Account")}</span>
                                                            <div className="font-bold text-ink">{selectedDepositAcc.account_number}</div>
                                                            <div className="text-ink-2 text-[11px]">
                                                                {translate("Holder:")}{' '}<strong>{clientMap.get(getAccountPrimaryClientId(selectedDepositAcc) || "") || "Account Holder"}</strong>
                                                            </div>
                                                            <div className="flex justify-between pt-1 border-t border-rule text-[11px]">
                                                                <span className="text-muted">{translate("Current Balance:")}</span>
                                                                <span className="font-bold text-ink">
                                                                    {formatMoney(selectedDepositAcc.balance?.available_balance ?? 0)} {selectedDepositAcc.currency_code}
                                                                </span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-emerald-700 font-bold">
                                                                <span>{translate("New Balance:")}</span>
                                                                <span>
                                                                    {formatMoney(Number(selectedDepositAcc.balance?.available_balance ?? 0) + depositAmt - appliedDepositFeeAmount)}{translate(" ")}
                                                                    {selectedDepositAcc.currency_code}
                                                                </span>
                                                            </div>
                                                            {appliedDepositFeeAmount > 0 && (
                                                                <div className="flex justify-between text-[10px] text-amber-600 font-medium">
                                                                    <span>{translate("Deposit Fee Deducted:")}</span>
                                                                    <span>-{formatMoney(appliedDepositFeeAmount)} {selectedDepositAcc.currency_code}</span>
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="p-3 bg-paper-2 rounded-lg border border-rule space-y-1">
                                                            <span className="text-[10px] text-muted  font-semibold">{translate("Teller Till Physical Cash")}</span>
                                                            <div className="flex justify-between text-[11px]">
                                                                <span className="text-muted">{translate("Drawer Before:")}</span>
                                                                <span className="font-semibold text-ink">{formatMoney(drawerBalance)}</span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-emerald-700 font-bold">
                                                                <span>{translate("Drawer After (+):")}</span>
                                                                <span>{formatMoney(drawerBalance + depositAmt)} {activeDrawer?.currency_code}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="py-8 text-center text-muted text-xs">
                                                        {translate("Select a customer account in Step 1 or the dropdown to preview balance updates.")}</div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 2: CASH WITHDRAWAL ─────────────────── */}
                                    {activeTab === "WITHDRAWAL" && canWithdraw && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                            <div className="lg:col-span-7 min-w-0 space-y-4">
                                                <div className="border-b border-rule pb-3 flex flex-wrap items-center justify-between gap-3">
                                                    <div>
                                                        <h3 className="font-bold text-ink text-sm">
                                                            {withdrawMethod === "CHEQUE"
                                                                ? translate("Customer Cheque Withdrawal (Encash Cheque & Debit CASA)")
                                                                : translate("Customer Cash Withdrawal (Debit CASA Account)")}
                                                        </h3>
                                                        <p className="text-xs text-muted">
                                                            {withdrawMethod === "CHEQUE"
                                                                ? translate("Validates active issued cheque leaf, stop-payment status, account balance, and till cash before encashing.")
                                                                : translate("Validates account available balance, applicable withdrawal fee tariffs, and till cash holding before dispensing physical cash.")}
                                                        </p>
                                                    </div>
                                                    <div className="inline-flex rounded-lg border border-rule bg-paper-3 p-0.5 text-xs font-semibold">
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
                                                                    ? "bg-paper-2 text-ink shadow-xs"
                                                                    : "text-ink-2 hover:text-ink"
                                                            }`}
                                                        >
                                                             {translate("Cash Slip")}</button>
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
                                                                    ? "bg-accent text-white shadow-xs"
                                                                    : "text-ink-2 hover:text-ink"
                                                            }`}
                                                        >{translate("Withdraw by Cheque")}</button>
                                                    </div>
                                                </div>

                                                <Field label={translate("Customer Source Account (CURRENT Accounts Only)")}>
                                                    <Select
                                                        value={withdrawForm.account_id}
                                                        onChange={(e) => setWithdrawForm({ ...withdrawForm, account_id: e.target.value })}
                                                        className="font-medium"
                                                    >
                                                        <option value="">{translate("-- Select Customer CURRENT Account to Withdraw From --")}</option>
                                                        {(selectedClientId ? clientWithdrawalAccounts : eligibleWithdrawalAccounts).map((a) => {
                                                            const holderClientId = getAccountPrimaryClientId(a);
                                                            const clientName = (holderClientId ? clientMap.get(holderClientId) : null) || "Client";
                                                            const bal = Number(a.balance?.available_balance ?? a.balance?.current_balance ?? 0);
                                                            const prod = a.product || (a.account_product_id ? productMap.get(a.account_product_id) : null);
                                                            const prodName = prod ? ` [${prod.name}]` : "";
                                                            return (
                                                                <option key={a.id} value={a.id}>
                                                                    {a.account_number} ({clientName}), {a.account_type_code}{prodName} {translate("• Avail:")}{' '}{formatMoney(bal)} {a.currency_code}
                                                                </option>
                                                            );
                                                        })}
                                                    </Select>
                                                </Field>

                                                {selectedClientId && clientWithdrawalAccounts.length === 0 && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
                                                        <div className="flex items-center gap-1.5 font-bold text-amber-900">
                                                            <span>{translate("No Active Current Account Found for Client")}</span>
                                                        </div>
                                                        <p>
                                                            {translate("Direct cash withdrawals cannot be made directly from Savings or other non-Current accounts. This client holds")}{clientAccounts.length} {translate("other account(s). Please transfer funds from their Savings account to a Current account first before dispensing cash.")}</p>
                                                    </div>
                                                )}

                                                {isWithdrawAccountNonCurrent && (
                                                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-1">
                                                        <div className="flex items-center gap-1.5 font-bold text-rose-900">
                                                            <span>{translate("Direct Cash Withdrawal Prohibited")}</span>
                                                        </div>
                                                        <p>
                                                            {translate("Account")}{' '}<strong className="font-mono">{selectedWithdrawAcc?.account_number}</strong> {translate("is a")}{' '}<strong className="">{selectedWithdrawAcc?.account_type_code}</strong> {translate("account. Direct counter cash withdrawals are strictly restricted to")}<strong>{translate("CURRENT (Checking)")}</strong> {translate("accounts.")}</p>
                                                        <p className="text-ink-2 font-normal">
                                                            {translate("Please execute an internal transfer from this")}{' '}{selectedWithdrawAcc?.account_type_code} {translate("account to the client's Current account first before dispensing cash.")}</p>
                                                    </div>
                                                )}

                                                {withdrawMethod === "CHEQUE" && withdrawForm.account_id && (
                                                    <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-3">
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                                                                <span>{translate("Cheque Encashment Details")}</span>
                                                            </span>
                                                            <span className="text-[11px] font-medium text-accent">
                                                                {eligibleChequeLeaves.length} {translate("unused leaf(ves) in")}{' '}{accountActiveChequeBooks.length} {translate("active book(s)")}</span>
                                                        </div>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                            <Field label={translate("Select Issued Cheque Leaf")}>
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
                                                                    className="bg-paper-2 text-xs font-medium"
                                                                >
                                                                    <option value="">{translate("-- Pick Unused Leaf (or type #) --")}</option>
                                                                    {eligibleChequeLeaves.map((l) => (
                                                                        <option key={l.id} value={l.id}>
                                                                            {translate("Cheque #")}{l.leaf_number} ({l.status})
                                                                        </option>
                                                                    ))}
                                                                </Select>
                                                            </Field>
                                                            <Field label={translate("Cheque Leaf Number *")}>
                                                                <Input
                                                                    placeholder={translate("e.g. 100001")}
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
                                                                    className="bg-paper-2 font-mono text-xs"
                                                                />
                                                            </Field>
                                                            <Field label={translate("Payee / Bearer Name")}>
                                                                <Input
                                                                    placeholder={selectedClient ? getClientDisplayName(selectedClient) : translate("Counter Cash / Self")}
                                                                    value={chequePayeeName}
                                                                    onChange={(e) => setChequePayeeName(e.target.value)}
                                                                    className="bg-paper-2 text-xs"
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
                                                            placeholder={translate("0.00")}
                                                            value={withdrawForm.amount}
                                                            onChange={(e) => setWithdrawForm({ ...withdrawForm, amount: e.target.value })}
                                                            className="font-bold text-base text-rose-800"
                                                        />
                                                    </Field>
                                                    <Field label={translate("Withdrawal Slip / Voucher Ref")}>
                                                        <div className="flex gap-1.5">
                                                            <Input
                                                                placeholder={translate("e.g. WDL-20491")}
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
                                                                {translate("Auto")}</Button>
                                                        </div>
                                                    </Field>
                                                </div>

                                                {/* ── Dynamic Withdrawal Tariff & Fee Breakdown Strip ── */}
                                                {selectedWithdrawAcc && withdrawAmt > 0 && (
                                                    <div className="p-3.5 rounded-xl border transition-colors animate-fade-in bg-paper-3 border-rule/90 space-y-2.5">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="font-extrabold text-xs text-ink">
                                                                    {withdrawFeeDef ? withdrawFeeDef.name : translate("Withdrawal Fee Tariff")}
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
                                                                        +{formatMoney(appliedWithdrawFeeAmount)} {selectedWithdrawAcc.currency_code} {translate("Fee")}</span>
                                                                ) : (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                                                        {waiveWithdrawFee ? translate("Waiver Applied (0.00)") : translate("Zero Fee / Free")}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>

                                                        {calculatedWithdrawFee && (
                                                            <div className="text-[11px] text-ink-2 bg-paper-2 p-2.5 rounded-lg border border-rule/70 space-y-1">
                                                                <div className="flex justify-between items-center text-ink-2">
                                                                    <span>{translate("Tariff Rule Breakdown:")}</span>
                                                                    <span className="font-medium text-ink">{calculatedWithdrawFee.calculation_breakdown}</span>
                                                                </div>
                                                                <div className="flex justify-between items-center text-[10px] text-muted pt-1 border-t border-rule">
                                                                    <span>{translate("Base Tariff:")}{' '}<strong>{formatMoney(calculatedWithdrawFee.base_fee)}</strong></span>
                                                                    <span>{translate("Tax / VAT (")}{withdrawFeeDef?.tax_percentage || 0}%): <strong>{formatMoney(calculatedWithdrawFee.tax_amount)}</strong></span>
                                                                    <span>{translate("Total Tariff:")}{' '}<strong className="text-ink">{formatMoney(calculatedWithdrawFee.total_fee)} {calculatedWithdrawFee.currency_code}</strong></span>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Fee Waiver Concession Checkbox */}
                                                        <div className="flex items-center justify-between pt-1 border-t border-rule text-xs">
                                                            <label className="flex items-center gap-2 cursor-pointer select-none text-ink-2 font-medium">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={waiveWithdrawFee}
                                                                    onChange={(e) => setWaiveWithdrawFee(e.target.checked)}
                                                                    className="w-3.5 h-3.5 rounded text-accent focus:ring-accent border-rule-2 cursor-pointer"
                                                                />
                                                                <span>{translate("Waive / Exempt customer from withdrawal fee (Supervisor discretion)")}</span>
                                                            </label>
                                                            {waiveWithdrawFee && (
                                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                                                                     {translate("100% Waived")}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                <Field label={translate("Withdrawal Purpose / Notes")}>
                                                    <Input
                                                        value={withdrawForm.description}
                                                        onChange={(e) => setWithdrawForm({ ...withdrawForm, description: e.target.value })}
                                                    />
                                                </Field>

                                                {selectedWithdrawAcc && totalWithdrawAccountDebit > withdrawAvailableBalance && (
                                                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2 font-medium">
                                                        <span>
                                                            {translate("Insufficient Account Funds: Available is")}{' '}{formatMoney(withdrawAvailableBalance)}{translate(" ")}
                                                            {selectedWithdrawAcc.currency_code}{translate(", but required total debit is")}{translate(" ")}
                                                            <strong>{formatMoney(totalWithdrawAccountDebit)} {selectedWithdrawAcc.currency_code}</strong>{translate(" ")}
                                                            {translate("(Amount:")}{' '}{formatMoney(withdrawAmt)} {translate("+ Fee:")}{' '}{formatMoney(appliedWithdrawFeeAmount)}).
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Loan Repayment Protection Policy Warning / Advisory */}
                                                {selectedWithdrawAcc && withdrawalEligibility && !withdrawalEligibility.allowed && (
                                                    <div className="p-3.5 bg-rose-50 border-2 border-rose-300 rounded-xl text-xs text-rose-900 space-y-1.5 shadow-xs animate-in fade-in">
                                                        <div className="font-bold flex items-center gap-1.5 text-rose-800">
                                                            <span>{translate("Institution Policy: Loan Repayment Protection Active")}</span>
                                                        </div>
                                                        <p className="leading-relaxed font-medium">
                                                            {withdrawalEligibility.reason}
                                                        </p>
                                                        {withdrawalEligibility.max_allowed_withdrawal !== undefined && (
                                                            <div className="text-[11px] font-bold text-rose-900 bg-rose-100/80 px-2.5 py-1 rounded border border-rose-200 inline-block">
                                                                {translate("Max allowed withdrawal:")}{' '}{formatMoney(withdrawalEligibility.max_allowed_withdrawal)} {selectedWithdrawAcc.currency_code}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {selectedWithdrawAcc && withdrawalEligibility && withdrawalEligibility.allowed && (withdrawalEligibility.total_upcoming || 0) > 0 && (
                                                    <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl text-xs text-indigo-900 flex items-start gap-2 shadow-xs">
                                                        <span className="text-sm">ℹ</span>
                                                        <div className="leading-relaxed">
                                                            <span className="font-bold">{translate("Active Loan Installment Advisory:")}{' '}</span>
                                                            {translate("Client has an upcoming loan repayment of")}{' '}<strong>{formatMoney(withdrawalEligibility.total_upcoming || 0)} {selectedWithdrawAcc.currency_code}</strong>{translate(". This withdrawal preserves sufficient funds in compliance with policy.")}</div>
                                                    </div>
                                                )}

                                                {withdrawAmt > drawerBalance && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-center gap-2 font-medium">
                                                        <span>
                                                            {translate("Insufficient Till Cash: Till holds only")}{' '}{formatMoney(drawerBalance)}{translate(" ")}
                                                            {activeDrawer?.currency_code}.
                                                        </span>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>{translate("Counter Authorization PIN *")}</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder={translate("Enter counter security PIN...")}
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                                                title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                                            >
                                                                {showTxPin ? translate("") : translate("")}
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
                                                                <span>{translate("Withdrawals Prohibited: Current Accounts Only")}</span>
                                                            </>
                                                        ) : withdrawalEligibility && !withdrawalEligibility.allowed ? (
                                                            <>
                                                                <span>{translate("Blocked by Policy (Loan Repayment Required)")}</span>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <span>
                                                                    {translate("Confirm Cash Withdrawal of")}{' '}{formatMoney(withdrawAmt)} {activeDrawer?.currency_code || "RWF"}
                                                                    {appliedWithdrawFeeAmount > 0 && ` (+${formatMoney(appliedWithdrawFeeAmount)} Fee)`}
                                                                </span>
                                                            </>
                                                        )}
                                                    </Button>
                                                </div>
                                            </div>

                                            <div className="lg:col-span-5 min-w-0 bg-paper-3 p-4 rounded-xl border border-rule/80 space-y-3">
                                                <span className="font-bold text-xs text-ink block border-b border-rule pb-2">{translate("Live Impact Preview")}</span>

                                                {selectedWithdrawAcc ? (
                                                    <div className="space-y-2 text-xs">
                                                        <div className="p-3 bg-paper-2 rounded-lg border border-rule space-y-1.5">
                                                            <span className="text-[10px] text-muted  font-semibold">{translate("Customer Account")}</span>
                                                            <div className="font-bold text-ink">{selectedWithdrawAcc.account_number}</div>
                                                            <div className="text-ink-2 text-[11px]">
                                                                {translate("Holder:")}{' '}<strong>{clientMap.get(getAccountPrimaryClientId(selectedWithdrawAcc) || "") || "Account Holder"}</strong>
                                                            </div>

                                                            <div className="flex justify-between pt-1 border-t border-rule text-[11px]">
                                                                <span className="text-muted">{translate("Available Balance:")}</span>
                                                                <span className="font-bold text-ink">
                                                                    {formatMoney(withdrawAvailableBalance)} {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-ink-2">
                                                                <span>{translate("Cash Dispensed (-):")}</span>
                                                                <span className="font-semibold">{formatMoney(withdrawAmt)} {selectedWithdrawAcc.currency_code}</span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-amber-700">
                                                                <span>{translate("Withdrawal Tariff Fee (-):")}</span>
                                                                <span className="font-bold">{appliedWithdrawFeeAmount > 0 ? `+${formatMoney(appliedWithdrawFeeAmount)}` : translate("0.00 (Waived/Free)")} {selectedWithdrawAcc.currency_code}</span>
                                                            </div>

                                                            <div className="flex justify-between pt-1 border-t border-rule text-[11px] text-rose-700 font-extrabold">
                                                                <span>{translate("Total Account Debit:")}</span>
                                                                <span>
                                                                    -{formatMoney(totalWithdrawAccountDebit)} {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>

                                                            <div className="flex justify-between text-[11px] text-ink font-black pt-1 border-t border-rule">
                                                                <span>{translate("Remaining Balance:")}</span>
                                                                <span>
                                                                    {formatMoney(Math.max(0, withdrawAvailableBalance - totalWithdrawAccountDebit))}{translate(" ")}
                                                                    {selectedWithdrawAcc.currency_code}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="p-3 bg-paper-2 rounded-lg border border-rule space-y-1">
                                                            <span className="text-[10px] text-muted  font-semibold">{translate("Teller Till Physical Cash")}</span>
                                                            <div className="flex justify-between text-[11px]">
                                                                <span className="text-muted">{translate("Drawer Before:")}</span>
                                                                <span className="font-semibold text-ink">{formatMoney(drawerBalance)}</span>
                                                            </div>
                                                            <div className="flex justify-between text-[11px] text-rose-700 font-bold">
                                                                <span>{translate("Drawer After (-):")}</span>
                                                                <span>{formatMoney(Math.max(0, drawerBalance - withdrawAmt))} {activeDrawer?.currency_code}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div className="py-8 text-center text-muted text-xs">
                                                        {translate("Select an account in Step 1 to verify signature and available balance.")}</div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* ─────────────────── TAB 3: FOREIGN CURRENCY FX ─────────────────── */}
                                    {activeTab === "FX" && canFX && (
                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                                            <div className="lg:col-span-7 min-w-0 space-y-4">
                                                <div className="flex items-center justify-between border-b border-rule pb-3">
                                                    <div>
                                                        <h3 className="font-bold text-ink text-sm flex items-center gap-2">
 {translate("Foreign Currency Cash Exchange (Bureau de Change)")}</h3>
                                                        <p className="text-xs text-muted mt-0.5">
                                                            {translate("Execute over-the-counter currency conversion (e.g. Receive foreign cash, Pay local")}{' '}{targetPayoutCurrency} {translate("cash).")}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => fetchLiveRate(fxForm.from_currency, targetPayoutCurrency)}
                                                            disabled={isFetchingFxRate}
                                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-accent bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 border border-indigo-200 rounded-lg transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
                                                            title={translate("Fetch Real-Time Exchange Rate from Market")}
                                                        >
                                                            <span className={isFetchingFxRate ? "animate-spin" : ""}></span>
                                                            <span>{isFetchingFxRate ? translate("Syncing...") : translate("Live Rate")}</span>
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-3">
                                                    <Field label={translate("Customer Full Name")}>
                                                        <Input
                                                            placeholder={translate("e.g. John Doe / Walk-in")}
                                                            value={fxForm.client_name}
                                                            onChange={(e) => setFxForm({ ...fxForm, client_name: e.target.value })}
                                                        />
                                                    </Field>
                                                    <Field label={translate("Passport / National ID")}>
                                                        <Input
                                                            placeholder={translate("e.g. PC1948201 / 11998800123")}
                                                            value={fxForm.client_id_number}
                                                            onChange={(e) => setFxForm({ ...fxForm, client_id_number: e.target.value })}
                                                        />
                                                    </Field>
                                                </div>

                                                <div className="grid grid-cols-3 gap-3">
                                                    <Field label={translate("Received Currency")}>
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
                                                                    <option value="USD">{translate("USD - US Dollar")}</option>
                                                                    <option value="EUR">{translate("EUR - Euro")}</option>
                                                                    <option value="GBP">{translate("GBP - British Pound")}</option>
                                                                    <option value="KES">{translate("KES - Kenyan Shilling")}</option>
                                                                    <option value="UGX">{translate("UGX - Ugandan Shilling")}</option>
                                                                    <option value="TZS">{translate("TZS - Tanzanian Shilling")}</option>
                                                                    <option value="RWF">{translate("RWF - Rwandan Franc")}</option>
                                                                </>
                                                            )}
                                                        </Select>
                                                    </Field>

                                                    <Field label={translate("Exchange Rate")}>
                                                        <div className="relative">
                                                            <Input
                                                                type="number"
                                                                step="0.0001"
                                                                value={fxForm.fx_rate}
                                                                onChange={(e) => {
                                                                    setFxForm({ ...fxForm, fx_rate: e.target.value });
                                                                    setFxRateSource("Custom Teller Input");
                                                                }}
                                                                className="font-bold text-accent pr-8"
                                                            />
                                                            {isFetchingFxRate && (
                                                                <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                                                                </div>
                                                            )}
                                                        </div>
                                                    </Field>

                                                    <Field label={translate("Paid Out Currency")}>
                                                        <Input disabled value={targetPayoutCurrency} className="font-bold bg-paper-3 text-ink" />
                                                    </Field>
                                                </div>

                                                {/* Live Rate Metadata Pill */}
                                                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-paper-3 border border-rule/80 rounded-lg text-xs">
                                                    <div className="flex items-center gap-1.5 text-ink-2">
                                                        <span className="relative flex h-2 w-2">
                                                        </span>
                                                        <span className="font-semibold text-ink-2">{translate("Source:")}</span>
                                                        <span className="font-mono text-ink font-medium">{fxRateSource}</span>
                                                    </div>
                                                    {fxRate > 0 && (
                                                        <div className="flex items-center gap-3 font-mono text-[11px] text-muted">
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
                                                                placeholder={translate("0.00")}
                                                                value={fxForm.from_amount}
                                                                onChange={(e) => setFxForm({ ...fxForm, from_amount: e.target.value })}
                                                                className="font-bold text-base text-emerald-800"
                                                            />
                                                        </Field>

                                                        <Field label={`Calculated Payout (${targetPayoutCurrency})`}>
                                                            <Input
                                                                disabled
                                                                value={formatMoney(fxCalculatedOut)}
                                                                className="font-extrabold text-base bg-paper-3 text-ink"
                                                            />
                                                        </Field>
                                                    </div>

                                                    {/* Quick Amount Preset Chips */}
                                                    <div className="flex items-center gap-1.5 pt-1">
                                                        <span className="text-[11px] text-muted font-medium mr-1">{translate("Presets:")}</span>
                                                        {[20, 50, 100, 200, 500, 1000].map((amt) => (
                                                            <button
                                                                key={amt}
                                                                type="button"
                                                                onClick={() => setFxForm({ ...fxForm, from_amount: amt.toString() })}
                                                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${Number(fxForm.from_amount) === amt
                                                                    ? "bg-accent text-white border-accent shadow-2xs"
                                                                    : "bg-paper-2 text-ink-2 border-rule hover:border-indigo-300 hover:text-accent"
                                                                    }`}
                                                            >
                                                                ${amt}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {fxCalculatedOut > drawerBalance && (
                                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-xs flex items-center gap-2">
                                                        <div>
                                                            <strong>{translate("Insufficient Till Cash:")}</strong> {translate("Payout amount (")}{formatMoney(fxCalculatedOut)} {targetPayoutCurrency}{translate(") exceeds available cash drawer balance (")}{formatMoney(drawerBalance)} {targetPayoutCurrency}{translate("). Request float replenishment from vault first.")}</div>
                                                    </div>
                                                )}

                                                {/* Counter PIN Security Verification */}
                                                {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                                    <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                                        <div className="flex items-center justify-between text-xs">
                                                            <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                                                <span>{translate("Counter Authorization PIN *")}</span>
                                                            </span>
                                                            <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                                        </div>
                                                        <div className="relative">
                                                            <Input
                                                                type={showTxPin ? "text" : "password"}
                                                                placeholder={translate("Enter counter security PIN...")}
                                                                value={counterPin}
                                                                onChange={(e) => setCounterPin(e.target.value)}
                                                                className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowTxPin(!showTxPin)}
                                                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                                                title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                                            >
                                                                {showTxPin ? translate("") : translate("")}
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
                                                        className="w-full py-2.5 font-bold bg-accent hover:bg-accent-hover shadow-sm"
                                                    >
                                                         {translate("Execute FX Exchange (Pay")}{' '}{formatMoney(fxCalculatedOut)} ${targetPayoutCurrency})
                                                    </Button>
                                                </div>
                                            </div>

                                            <div className="lg:col-span-5 min-w-0 bg-indigo-50/60 p-4 rounded-xl border border-indigo-100 space-y-3 text-xs">
                                                <span className="font-bold text-indigo-900 block border-b border-indigo-200/60 pb-2">
                                                     {translate("Exchange Conversion Voucher Preview")}</span>
                                                <div className="p-3 bg-paper-2 rounded-lg border border-indigo-100 space-y-2.5 shadow-2xs">
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Customer Cash In:")}</span>
                                                        <strong className="text-emerald-700 font-bold font-mono text-sm">
                                                            {formatMoney(fxFromAmt)} {fxForm.from_currency}
                                                        </strong>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Live Rate Applied:")}</span>
                                                        <span className="font-mono font-semibold text-ink">
                                                            1 {fxForm.from_currency} = {formatMoney(fxRate)} {targetPayoutCurrency}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-muted">{translate("Rate Source:")}</span>
                                                        <span className="text-[11px] font-medium text-accent">{fxRateSource}</span>
                                                    </div>
                                                    <div className="flex justify-between pt-2 border-t border-rule">
                                                        <span className="text-ink-2 font-semibold">{translate("Net Payout to Client:")}</span>
                                                        <strong className="text-indigo-900 text-base font-black font-mono">
                                                            {formatMoney(fxCalculatedOut)} {targetPayoutCurrency}
                                                        </strong>
                                                    </div>
                                                </div>

                                                <div className="p-3 bg-paper-2 rounded-lg border border-rule space-y-1">
                                                    <span className="text-[10px] text-muted  font-semibold">{translate("Teller Till Physical Cash Impact")}</span>
                                                    <div className="flex justify-between text-[11px]">
                                                        <span className="text-muted">{translate("Till Balance Before:")}</span>
                                                        <span className="font-semibold text-ink">{formatMoney(drawerBalance)} {targetPayoutCurrency}</span>
                                                    </div>
                                                    <div className="flex justify-between text-[11px] text-rose-700 font-bold">
                                                        <span>{translate("Till Balance After (-):")}</span>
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
                                            <div className="bg-chrome p-5 rounded-2xl text-white shadow-md border border-slate-700/60 space-y-4">
                                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-700/60">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <h3 className="font-black text-lg text-white tracking-tight">{translate("Vault Transfers & Till Refill Dual-Control Protocol")}</h3>
                                                        </div>
                                                        <p className="text-xs text-slate-300 mt-1">
                                                            {translate("Structured 3-Stage Workflow:")}{' '}<strong>{translate("Request")}</strong>  <strong>{translate("Supervisor Approval")}</strong>  <strong>{translate("Physical Handover & Double-Entry Ledger Posting")}</strong>.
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
                                                                    : translate("Request float refill from vault safe")
                                                            }
                                                        >
                                                            {pendingRefillTransfer
                                                                ? `⏳ Refill Pending (#${pendingRefillTransfer.transfer_number})`
                                                                : translate("Request Till Refill")}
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
                                                                    ? "bg-paper-2/5 text-muted border-white/10 cursor-not-allowed opacity-80 text-xs font-semibold"
                                                                    : "bg-paper-2/10 hover:bg-paper-2/20 text-white border-white/20 text-xs font-semibold"
                                                            }
                                                            title={
                                                                pendingSkimTransfer
                                                                    ? `Cash Skim #${pendingSkimTransfer.transfer_number} is already initiated and ${pendingSkimTransfer.status}. Multiple requests are blocked.`
                                                                    : translate("Request surplus till cash skim to vault safe")
                                                            }
                                                        >
                                                            {pendingSkimTransfer
                                                                ? `⏳ Skim Pending (#${pendingSkimTransfer.transfer_number})`
                                                                : translate(" Request Cash Skim")}
                                                        </Button>
                                                    </div>
                                                </div>

                                                {/* 3-Stage Progress Pipeline */}
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                    <div className="p-3 rounded-xl bg-paper-2/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            1
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">{translate("Stage 1: Request")}</span>
                                                            <span className="text-[10px] text-muted">{translate("Cashier requests till float or vault skim")}</span>
                                                        </div>
                                                    </div>

                                                    <div className="p-3 rounded-xl bg-paper-2/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-indigo-400/20 text-indigo-300 border border-indigo-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            2
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">{translate("Stage 2: Supervisor Approval")}</span>
                                                            <span className="text-[10px] text-muted">{translate("Custodian verifies limits & authorizes")}</span>
                                                        </div>
                                                    </div>

                                                    <div className="p-3 rounded-xl bg-paper-2/5 border border-white/10 flex items-center gap-3">
                                                        <div className="w-8 h-8 rounded-full bg-emerald-400/20 text-emerald-300 border border-emerald-400/40 flex items-center justify-center font-black text-xs shrink-0">
                                                            3
                                                        </div>
                                                        <div>
                                                            <span className="text-xs font-bold text-slate-100 block">{translate("Stage 3: Physical Transfer")}</span>
                                                            <span className="text-[10px] text-muted">{translate("Cash handed over, balances update & GL posts")}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Sub-Filters */}
                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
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
                                                            label: " Ready for Transfer",
                                                            count: approvedReadyCount,
                                                            activeCls: "bg-accent text-white border-accent",
                                                        },
                                                        {
                                                            key: "COMPLETED",
                                                            label: "Completed",
                                                            count: vaultTransfers.filter((vt) => vt.status === "COMPLETED" || vt.status === "EXECUTED").length,
                                                            activeCls: "bg-emerald-600 text-white border-emerald-600",
                                                        },
                                                        {
                                                            key: "REJECTED",
                                                            label: "Rejected / Cancelled",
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
                                                                    ? f.activeCls || "bg-accent text-white border-accent shadow-2xs"
                                                                    : "bg-paper-3 text-ink-2 border-rule hover:bg-paper-3"
                                                                    }`}
                                                            >
                                                                <span>{f.label}</span>
                                                                <span
                                                                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${isSelected ? "bg-black/20 text-inherit" : "bg-slate-200 text-ink-2"
                                                                        }`}
                                                                >
                                                                    {f.count}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                <span className="text-xs text-muted font-medium">
                                                    {translate("Showing:")}{' '}<strong>{filteredVaultTransfers.length}</strong> {translate("of")}{' '}{vaultTransfers.length}
                                                </span>
                                            </div>

                                            {/* Transfers Table */}
                                            <div className="overflow-x-auto border border-rule rounded-xl">
                                                <table className="w-full text-xs text-left">
                                                    <thead className="bg-paper-3 text-ink-2 font-semibold border-b border-rule">
                                                        <tr>
                                                            <th className="p-3">{translate("Ref #")}</th>
                                                            <th className="p-3">{translate("Type / Movement")}</th>
                                                            <th className="p-3 text-right">{translate("Amount")}</th>
                                                            <th className="p-3">{translate("Source & Destination")}</th>
                                                            <th className="p-3">{translate("Workflow Status")}</th>
                                                            <th className="p-3">{translate("Audit Trail / Approvals")}</th>
                                                            <th className="p-3 text-center">{translate("Dual-Control Actions")}</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-rule">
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
                                                                <tr key={vt.id} className="hover:bg-paper-3/80 transition">
                                                                    {/* Ref # */}
                                                                    <td className="p-3">
                                                                        <span className="font-mono font-bold text-ink block">{vt.transfer_number}</span>
                                                                        <span className="text-[10px] text-muted">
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
                                                                            <span>{vt.direction === "VAULT_TO_DRAWER" ? translate("") : translate("")}</span>
                                                                            <span>{vt.direction === "VAULT_TO_DRAWER" ? translate("Vault  Till (Refill)") : translate("Till  Vault (Skim)")}</span>
                                                                        </span>
                                                                        <span className="text-[10px] text-muted block mt-0.5 truncate max-w-[180px]" title={vt.reason || ""}>
                                                                            {vt.reason || "Cash movement"}
                                                                        </span>
                                                                    </td>

                                                                    {/* Amount */}
                                                                    <td className="p-3 text-right">
                                                                        <strong className="text-sm font-black text-ink block font-mono">
                                                                            {formatMoney(vt.amount)}
                                                                        </strong>
                                                                        <span className="text-[10px] font-bold text-muted ">{vt.currency_code}</span>
                                                                    </td>

                                                                    {/* Source & Destination */}
                                                                    <td className="p-3">
                                                                        <div className="space-y-0.5 text-[11px]">
                                                                            <div>
                                                                                <span className="text-muted">{translate("Vault:")}{' '}</span>
                                                                                <strong className="text-ink-2">{v ? `${v.name} (${v.code})` : translate("Master Vault")}</strong>
                                                                            </div>
                                                                            <div>
                                                                                <span className="text-muted">{translate("Drawer:")}{' '}</span>
                                                                                <strong className="text-ink-2">{d ? `${d.name} (${d.code})` : translate("Till Drawer")}</strong>
                                                                            </div>
                                                                        </div>
                                                                    </td>

                                                                    {/* Workflow Status */}
                                                                    <td className="p-3">
                                                                        {isPending && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                                                                                <span>⏳</span>
                                                                                <span>{translate("PENDING APPROVAL")}</span>
                                                                            </span>
                                                                        )}
                                                                        {isApproved && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                                                                <span>{translate("APPROVED (READY)")}</span>
                                                                            </span>
                                                                        )}
                                                                        {isCompleted && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                                                                                <span>{translate("COMPLETED & POSTED")}</span>
                                                                            </span>
                                                                        )}
                                                                        {isRejected && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-rose-100 text-rose-900 border border-rose-300">
                                                                                <span>{translate("REJECTED")}</span>
                                                                            </span>
                                                                        )}
                                                                        {isCancelled && (
                                                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-paper-3 text-ink-2 border border-rule-2">
                                                                                <span>{translate("CANCELLED")}</span>
                                                                            </span>
                                                                        )}
                                                                    </td>

                                                                    {/* Audit Trail */}
                                                                    <td className="p-3">
                                                                        <div className="space-y-1 text-[10px] text-muted">
                                                                            {vt.requested_by && (
                                                                                <div>
                                                                                    <span className="text-muted">
                                                                                        {vt.direction === "DRAWER_TO_VAULT" ? translate(" Handed Over by: ") : translate("Requested by: ")}
                                                                                    </span>
                                                                                    <strong className="text-ink">
                                                                                        {requester?.employee_name || requester?.username || "Staff"}
                                                                                    </strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.approved_by && (
                                                                                <div className="text-indigo-800 font-medium">
                                                                                    <span className="text-accent">
                                                                                        {vt.direction === "VAULT_TO_DRAWER" ? translate("Handed Over by: ") : translate("Approved by: ")}
                                                                                    </span>
                                                                                    <strong>{approver?.employee_name || approver?.username || "Supervisor"}</strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.executed_by && (
                                                                                <div className="text-emerald-800 font-medium">
                                                                                    <span className="text-emerald-600"> {translate("Confirmed Received by:")}{' '}</span>
                                                                                    <strong>{executor?.employee_name || executor?.username || "Cashier"}</strong>
                                                                                </div>
                                                                            )}
                                                                            {vt.denominations && Object.keys(vt.denominations).length > 0 && (
                                                                                <div className="mt-1 pt-1 border-t border-rule">
                                                                                    <span className="font-bold text-ink-2 block mb-0.5"> {translate("Verified Notes & Coins:")}</span>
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
                                                                                    <strong>{translate("Reason:")}</strong> {vt.rejection_reason}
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
                                                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted rounded font-semibold border border-rule cursor-not-allowed"
                                                                                                title={translate("Dual-Control: You requested this float refill. A supervisor must perform cash handover.")}
                                                                                            >{translate("Awaiting Supervisor Handover")}</span>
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
                                                                                                    title={translate("Supervisor Dual-Control: Approve & Hand Over Cash from Vault to Teller")}
                                                                                                >
                                                                                                    <span>{translate("Approve & Hand Over Cash")}</span>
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
                                                                                                    title={translate("Reject Transfer Request")}
                                                                                                >{translate("Reject")}</button>
                                                                                            </>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-amber-50 text-amber-700 rounded font-medium border border-amber-200">
                                                                                                {translate("⏳ Awaiting Supervisor Handover")}</span>
                                                                                        )
                                                                                    ) : (
                                                                                        /* Skim: Teller has handed over cash; Supervisor must accept & confirm notes/coins received at Vault */
                                                                                        vt.requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted rounded font-semibold border border-rule cursor-not-allowed"
                                                                                                title={translate("Dual-Control: You initiated this surplus cash skim. An independent vault supervisor must accept and verify physical cash at the vault safe.")}
                                                                                            >{translate("Dual-Control: Initiator cannot accept")}</span>
                                                                                        ) : canApproveShift ? (
                                                                                            <>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    disabled={executeVaultTransferMutation.isPending}
                                                                                                    onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                    className="px-2.5 py-1 text-[11px] bg-accent hover:bg-accent-hover text-white rounded-lg font-bold transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                    title={translate("Supervisor: Accept surplus cash at vault safe and verify physical notes/coins received")}
                                                                                                >
                                                                                                    <span> {translate("Accept at Vault & Verify Notes")}</span>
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
                                                                                                    title={translate("Reject Skim Request")}
                                                                                                >{translate("Reject")}</button>
                                                                                            </>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-amber-50 text-amber-800 rounded font-semibold border border-amber-200 flex items-center gap-1">
                                                                                                <span> {translate("Handed Over")}</span>
                                                                                                <span className="font-normal text-muted">{translate("— Awaiting Vault Receipt")}</span>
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
                                                                                        className="px-2 py-1 text-[11px] bg-paper-3 hover:bg-slate-200 text-ink-2 rounded transition cursor-pointer"
                                                                                        title={translate("Cancel Request")}
                                                                                    >
                                                                                        {translate("Cancel")}</button>
                                                                                </>
                                                                            )}

                                                                            {/* Step 3: Physical Transfer Execution / Receipt Confirmation for Approved Refill */}
                                                                            {isApproved && (
                                                                                <>
                                                                                    {vt.direction === "VAULT_TO_DRAWER" ? (
                                                                                        /* Refill: Teller receives into drawer and verifies notes/coins */
                                                                                        vt.approved_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted rounded font-semibold border border-rule cursor-not-allowed"
                                                                                                title={translate("Dual-Control: You approved and handed over this cash float. The receiving cashier must count and confirm receipt into their drawer.")}
                                                                                            >{translate("Dual-Control: Approver cannot confirm receipt")}</span>
                                                                                        ) : (isMyDrawer || vt.drawer_id === activeDrawer?.id || (!canApproveShift && user?.id === activeDrawer?.assigned_user_id)) ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={executeVaultTransferMutation.isPending}
                                                                                                onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                className="px-3 py-1.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-black transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                title={translate("Teller: Count and confirm physical notes received into till drawer")}
                                                                                            >
                                                                                                <span> {translate("Receive into Till & Verify Notes")}</span>
                                                                                            </button>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-emerald-50 text-emerald-800 rounded font-medium border border-emerald-200 flex items-center gap-1">
                                                                                                <span>{translate("Cash Handed Over")}</span>
                                                                                                <span className="text-muted">{translate("— Awaiting Teller Confirmation")}</span>
                                                                                            </span>
                                                                                        )
                                                                                    ) : (
                                                                                        /* Skim already approved: Supervisor accepts at vault safe */
                                                                                        vt.requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted rounded font-semibold border border-rule cursor-not-allowed"
                                                                                                title={translate("Dual-Control: You initiated this surplus cash skim. An independent vault supervisor must confirm notes at vault safe.")}
                                                                                            >{translate("Dual-Control: Initiator cannot accept")}</span>
                                                                                        ) : canApproveShift ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={executeVaultTransferMutation.isPending}
                                                                                                onClick={() => handleOpenTransferReceipt(vt)}
                                                                                                className="px-3 py-1.5 text-[11px] bg-accent hover:bg-accent-hover text-white rounded-lg font-black transition shadow-xs flex items-center gap-1 cursor-pointer"
                                                                                                title={translate("Supervisor: Count and confirm physical notes received into master vault safe")}
                                                                                            >
                                                                                                <span> {translate("Receive at Vault & Verify Notes")}</span>
                                                                                            </button>
                                                                                        ) : (
                                                                                            <span className="px-2 py-1 text-[10px] bg-indigo-50 text-indigo-800 rounded font-medium border border-indigo-200">
                                                                                                {translate("⏳ Awaiting Vault Safe Confirmation")}</span>
                                                                                        )
                                                                                    )}
                                                                                </>
                                                                            )}

                                                                            {/* Completed state indicator */}
                                                                            {isCompleted && (
                                                                                <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                                                                                    <span> {translate("Settled")}</span>
                                                                                </span>
                                                                            )}

                                                                            {/* Rejected / Cancelled */}
                                                                            {(isRejected || isCancelled) && (
                                                                                <span className="text-[11px] text-muted font-medium">{translate("Closed")}</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}

                                                        {filteredVaultTransfers.length === 0 && (
                                                            <tr>
                                                                <td colSpan={7} className="p-10 text-center text-muted space-y-2">
                                                                    <div className="text-3xl"></div>
                                                                    <div className="font-semibold text-ink-2 text-xs">
                                                                        {translate("No vault transfers match the current filter.")}</div>
                                                                    <div className="text-[11px]">
                                                                        {translate("Use the buttons above to request a till float refill or cash skim.")}</div>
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
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-rule pb-3">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <h3 className="font-bold text-ink text-base"> {translate("Shift Transaction Journal")}</h3>
                                                        {isSupervisor && journalScope === "ALL_TELLERS" ? (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-accent border border-indigo-200">{translate("Supervisory Live Feed (All Tellers & Tills)")}</span>
                                                        ) : (
                                                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-paper-3 text-ink-2 border border-rule">
                                                                 {translate("Drawer:")}{' '}{activeDrawer?.code || "Current Till"}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-muted mt-0.5">
                                                        {isSupervisor && journalScope === "ALL_TELLERS"
                                                            ? translate("Real-time auditing across all branch tellers and cash drawers.")
                                                            : translate("Chronological transaction ledger and physical cash movements for this till drawer.")}
                                                    </p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => queryClient.invalidateQueries({ queryKey: ["tellerTransactions"] })}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-ink-2 bg-paper-2 border border-rule-2 rounded-lg hover:bg-paper-3 transition shadow-xs"
                                                        title={translate("Refresh live transactions feed")}
                                                    >
                                                        <span>{translate("Refresh")}</span>
                                                    </button>
                                                    <span className="text-xs text-ink-2 font-semibold bg-paper-3 px-2.5 py-1 rounded-lg border border-rule">
                                                        {translate("Total:")}{' '}<strong className="text-ink">{transactions.length}</strong>
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Shift Journal KPI Stat Cards */}
                                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                                                <div className="p-3 bg-paper-2 border border-rule rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-muted">{translate("Total Movements")}</div>
                                                    <div className="text-lg font-black text-ink mt-0.5">{transactions.length}</div>
                                                    <div className="text-[10px] text-muted mt-1 flex items-center gap-2">
                                                        <span className="text-emerald-600 font-medium">{transactions.filter(t => t.status === "COMPLETED" && t.reversal_status !== "PENDING_APPROVAL").length} {translate("Active")}</span>
                                                        <span>•</span>
                                                        <span className="text-rose-600 font-medium">{transactions.filter(t => t.status === "REVERSED" || t.reversal_status === "APPROVED").length} {translate("Reversed")}</span>
                                                        {transactions.some(t => t.reversal_status === "PENDING_APPROVAL") && (
                                                            <>
                                                                <span>•</span>
                                                                <span className="text-amber-600 font-bold animate-pulse">
                                                                    {transactions.filter(t => t.reversal_status === "PENDING_APPROVAL").length} {translate("Pending Approval")}</span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-emerald-800 flex items-center justify-between">
                                                        <span>{translate("Total Cash IN")}</span>
                                                    </div>
                                                    <div className="text-lg font-black text-emerald-700 mt-0.5">
                                                        +{formatMoney(
                                                            transactions
                                                                .filter(t => t.direction === "IN" && t.status === "COMPLETED")
                                                                .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-emerald-600 mt-1 font-medium">{translate("Deposits, FX, Float Ins")}</div>
                                                </div>

                                                <div className="p-3 bg-rose-50/50 border border-rose-200 rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-rose-800 flex items-center justify-between">
                                                        <span>{translate("Total Cash OUT")}</span>
                                                    </div>
                                                    <div className="text-lg font-black text-rose-700 mt-0.5">
                                                        -{formatMoney(
                                                            transactions
                                                                .filter(t => t.direction === "OUT" && t.status === "COMPLETED")
                                                                .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
                                                        )}
                                                    </div>
                                                    <div className="text-[10px] text-rose-600 mt-1 font-medium">{translate("Withdrawals, Skims, FX Outs")}</div>
                                                </div>

                                                <div className="p-3 bg-paper-3 border border-rule rounded-xl shadow-xs">
                                                    <div className="text-[11px] font-medium text-ink-2 flex items-center justify-between">
                                                        <span>{translate("Net Journal Position")}</span>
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
                                                                    {net >= 0 ? translate("+") : translate("")}{formatMoney(net)}
                                                                </div>
                                                                <div className="text-[10px] text-muted mt-1 font-medium">{translate("Net drawer liquidity flow")}</div>
                                                            </>
                                                        );
                                                    })()}
                                                </div>
                                            </div>

                                            {/* Dual-Control Maker-Checker Reversal Approval Alert Banner */}
                                            {transactions.some(t => t.reversal_status === "PENDING_APPROVAL") && (
                                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between shadow-xs animate-fade-in">
                                                    <div className="flex items-center gap-2.5">
                                                        <div>
                                                            <div className="text-xs font-bold text-amber-900">
                                                                {translate("Dual-Control Approval Queue:")}{' '}{transactions.filter(t => t.reversal_status === "PENDING_APPROVAL").length} {translate("Counter Reversal Request(s) Pending Supervisor Authorization")}</div>
                                                            <div className="text-[11px] text-amber-700">
                                                                {isSupervisor
                                                                    ? translate("Review and authorize or reject counter transaction reversals submitted by branch tellers.")
                                                                    : translate("Your reversal request has been queued. A branch supervisor must authorize it before balances update.")}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => setJournalStatusFilter(journalStatusFilter === "PENDING_APPROVAL" ? "ALL" : "PENDING_APPROVAL")}
                                                        className="px-2.5 py-1 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1"
                                                    >
                                                        <span>{journalStatusFilter === "PENDING_APPROVAL" ? translate("Show All Txns") : translate("Filter Pending Queue")}</span>
                                                    </button>
                                                </div>
                                            )}

                                            {/* Control Bar: Supervisory Drawer Scope, Shift Timeline, Filters & Search */}
                                            <div className="bg-paper-3/80 border border-rule rounded-xl p-3 space-y-3">
                                                <div className="flex flex-wrap items-center justify-between gap-2.5">
                                                    {/* Left Controls: Supervisory Scope & Shift Filter */}
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        {/* Supervisory Scope Selector */}
                                                        {isSupervisor && (
                                                            <div className="inline-flex rounded-lg border border-rule bg-paper-2 p-0.5 shadow-xs">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalScope("ALL_TELLERS")}
                                                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalScope === "ALL_TELLERS"
                                                                        ? "bg-slate-900 text-white shadow-xs"
                                                                        : "text-ink-2 hover:text-ink hover:bg-paper-3"
                                                                        }`}
                                                                >{translate("All Tellers & Tills")}</button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalScope("SELECTED_DRAWER")}
                                                                    className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalScope === "SELECTED_DRAWER"
                                                                        ? "bg-slate-900 text-white shadow-xs"
                                                                        : "text-ink-2 hover:text-ink hover:bg-paper-3"
                                                                        }`}
                                                                >
                                                                     {translate("This Till (")}{activeDrawer?.code || "Selected"})
                                                                </button>
                                                            </div>
                                                        )}

                                                        {/* Shift Scope Toggle */}
                                                        <div className="inline-flex rounded-lg border border-rule bg-paper-2 p-0.5 shadow-xs">
                                                            <button
                                                                type="button"
                                                                onClick={() => setJournalShiftScope("ALL_SHIFTS")}
                                                                className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalShiftScope === "ALL_SHIFTS"
                                                                    ? "bg-accent text-white shadow-xs"
                                                                    : "text-ink-2 hover:text-ink hover:bg-paper-3"
                                                                    }`}
                                                            >{translate("All Shift Records")}</button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setJournalShiftScope("ACTIVE_SHIFT")}
                                                                className={`px-3 py-1 text-xs font-semibold rounded-md transition ${journalShiftScope === "ACTIVE_SHIFT"
                                                                    ? "bg-accent text-white shadow-xs"
                                                                    : "text-ink-2 hover:text-ink hover:bg-paper-3"
                                                                    }`}
                                                                title={currentSession ? `Filter by active shift #${currentSession.session_number}` : translate("No active open shift")}
                                                            >{translate("Current Shift")}{' '}{currentSession ? `(#${currentSession.session_number})` : translate("")}
                                                            </button>
                                                        </div>
                                                    </div>

                                                    {/* Right Controls: Status filter, Type filter & Search */}
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <select
                                                            value={journalStatusFilter}
                                                            onChange={(e) => setJournalStatusFilter(e.target.value)}
                                                            className="text-xs bg-paper-2 border border-rule-2 rounded-lg px-2.5 py-1.5 font-medium text-ink-2 shadow-xs focus:ring-2 focus:ring-accent focus:outline-none"
                                                        >
                                                            <option value="ALL">{translate("All Statuses")}</option>
                                                            <option value="COMPLETED">{translate("Completed")}</option>
                                                            <option value="PENDING_APPROVAL">{translate("⏳ Pending Reversal Approval")}</option>
                                                            <option value="REVERSED">{translate("↩ Reversed")}</option>
                                                        </select>

                                                        <select
                                                            value={journalTxnTypeFilter}
                                                            onChange={(e) => setJournalTxnTypeFilter(e.target.value)}
                                                            className="text-xs bg-paper-2 border border-rule-2 rounded-lg px-2.5 py-1.5 font-medium text-ink-2 shadow-xs focus:ring-2 focus:ring-accent focus:outline-none"
                                                        >
                                                            <option value="ALL">{translate("All Transaction Types")}</option>
                                                            <option value="DEPOSIT">{translate("Cash Deposit")}</option>
                                                            <option value="WITHDRAWAL"> {translate("Cash Withdrawal")}</option>
                                                            <option value="CASH_EXCHANGE"> {translate("Foreign FX Exchange")}</option>
                                                            <option value="VAULT_IN">{translate("Vault Refill (Float)")}</option>
                                                            <option value="VAULT_OUT"> {translate("Vault Transfer (Skim)")}</option>
                                                            <option value="LOAN_REPAYMENT"> {translate("Loan Repayment")}</option>
                                                            <option value="LOAN_DISBURSEMENT"> {translate("Cash Loan Disbursement")}</option>
                                                            <option value="FEE_COLLECTION"> {translate("Fee Collection")}</option>
                                                            <option value="MISCELLANEOUS">{translate("Miscellaneous")}</option>
                                                        </select>

                                                        <div className="relative min-w-[220px]">
                                                            <input
                                                                type="text"
                                                                value={journalSearchQuery}
                                                                onChange={(e) => setJournalSearchQuery(e.target.value)}
                                                                placeholder={translate("Search ref, cashier, till, note...")}
                                                                className="w-full text-xs bg-paper-2 border border-rule-2 rounded-lg pl-8 pr-7 py-1.5 text-ink placeholder-slate-400 shadow-xs focus:ring-2 focus:ring-accent focus:outline-none"
                                                            />
                                                            {journalSearchQuery && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setJournalSearchQuery("")}
                                                                    className="absolute right-2 top-1.5 text-muted hover:text-ink-2 text-xs"
                                                                >
                                                                    
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Transaction Table */}
                                            <div className="overflow-x-auto rounded-xl border border-rule bg-paper-2 shadow-xs">
                                                <table className="w-full text-xs text-left">
                                                    <thead className="bg-paper-3 text-ink-2 font-bold border-b border-rule">
                                                        <tr>
                                                            <th className="p-3">{translate("Ref #")}</th>
                                                            <th className="p-3">{translate("Till Drawer")}</th>
                                                            <th className="p-3">{translate("Cashier / Teller")}</th>
                                                            <th className="p-3">{translate("Type")}</th>
                                                            <th className="p-3">{translate("Direction")}</th>
                                                            <th className="p-3 text-right">{translate("Amount")}</th>
                                                            <th className="p-3">{translate("Narrative")}</th>
                                                            <th className="p-3">{translate("Status")}</th>
                                                            <th className="p-3">{translate("Date / Time")}</th>
                                                            <th className="p-3 text-center">{translate("Actions")}</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-rule">
                                                        {transactions.map((txn) => {
                                                            const drawer = drawerMap.get(txn.drawer_id);
                                                            const drawerName = txn.drawer_name || drawer?.name || "Till Drawer";
                                                            const drawerCode = txn.drawer_code || drawer?.code || "";
                                                            const staffUser = drawer?.assigned_user_id ? staffUserMap.get(drawer.assigned_user_id) : null;
                                                            const cashierName = txn.teller_name || staffUser?.full_name || staffUser?.username || "Cashier";

                                                            return (
                                                                <tr key={txn.id} className="hover:bg-paper-3/80 transition-colors">
                                                                    <td className="p-3 font-mono font-bold text-ink whitespace-nowrap">
                                                                        {txn.reference_number}
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex flex-col">
                                                                            <span className="font-semibold text-ink">{drawerName}</span>
                                                                            {drawerCode && (
                                                                                <span className="text-[10px] font-mono text-muted">{drawerCode}</span>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex items-center gap-1.5">
                                                                            <span className="font-medium text-ink-2">{cashierName}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-paper-3 text-ink border border-rule">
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
                                                                            {txn.direction === "IN" ? translate(" IN (+)") : translate(" OUT (-)")}
                                                                        </span>
                                                                    </td>
                                                                    <td className={`p-3 text-right font-extrabold whitespace-nowrap ${txn.direction === "IN" ? "text-emerald-700" : "text-rose-700"}`}>
                                                                        {txn.direction === "IN" ? translate("+") : translate("-")}{formatMoney(txn.amount)} {txn.currency_code}
                                                                    </td>
                                                                    <td className="p-3 text-ink-2 max-w-xs truncate" title={txn.description || "Counter Movement"}>
                                                                        {txn.description || "Counter Movement"}
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap">
                                                                        <div className="flex flex-col gap-1 items-start">
                                                                            {txn.status === "REVERSED" || txn.reversal_status === "APPROVED" ? (
                                                                                <Badge color="red">{translate("REVERSED")}</Badge>
                                                                            ) : txn.reversal_status === "PENDING_APPROVAL" ? (
                                                                                <>
                                                                                    <Badge color="amber">{translate("⏳ PENDING APPROVAL")}</Badge>
                                                                                    <span className="text-[10px] text-amber-700 font-medium">{translate("Reversal Requested")}</span>
                                                                                </>
                                                                            ) : txn.reversal_status === "REJECTED" ? (
                                                                                <>
                                                                                    <Badge color="green">{translate("COMPLETED")}</Badge>
                                                                                    <Badge color="gray" className="text-[10px]">{translate("Reversal Rejected")}</Badge>
                                                                                </>
                                                                            ) : (
                                                                                <Badge color={txn.status === "COMPLETED" ? "green" : "gray"}>
                                                                                    {txn.status}
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                    <td className="p-3 whitespace-nowrap text-muted">
                                                                        <div className="flex flex-col text-[11px]">
                                                                            <span className="font-medium text-ink-2">
                                                                                {new Date(txn.posted_at || txn.created_at || "").toLocaleDateString([], {
                                                                                    month: "short",
                                                                                    day: "numeric",
                                                                                    year: "numeric",
                                                                                })}
                                                                            </span>
                                                                            <span className="text-[10px] text-muted font-mono">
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
                                                                                className="px-2.5 py-1 text-[11px] bg-paper-3 hover:bg-slate-200 text-ink-2 rounded-md transition font-semibold"
                                                                                title={translate("Print Voucher Receipt")}
                                                                            >{translate("Slip")}</button>
                                                                            {txn.status === "COMPLETED" && (
                                                                                <>
                                                                                    {txn.reversal_status === "PENDING_APPROVAL" ? (
                                                                                        txn.reversal_requested_by === user?.id ? (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-paper-3 text-muted border border-rule rounded-md font-semibold inline-flex items-center gap-1 cursor-not-allowed"
                                                                                                title={translate("Dual-Control: You initiated this reversal request. Another supervisor must review and authorize it.")}
                                                                                            >{translate("Initiator cannot approve")}</span>
                                                                                        ) : isSupervisor ? (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => openReversalModal(txn)}
                                                                                                className="px-2.5 py-1 text-[11px] bg-amber-500 hover:bg-amber-600 text-white rounded-md transition font-semibold cursor-pointer shadow-xs flex items-center gap-1"
                                                                                                title={translate("Review & Authorize Reversal")}
                                                                                            >
 {translate("Review Reversal")}</button>
                                                                                        ) : (
                                                                                            <span
                                                                                                className="px-2 py-1 text-[10px] bg-amber-50 text-amber-800 border border-amber-200 rounded-md font-semibold inline-flex items-center gap-1"
                                                                                                title={txn.reversal_reason ? `Reason: ${txn.reversal_reason}` : translate("Awaiting supervisor sign-off")}
                                                                                            >
                                                                                                <span>⏳</span> {translate("In Review")}</span>
                                                                                        )
                                                                                    ) : (
                                                                                        (isSupervisor || canReverseTransaction) && (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => openReversalModal(txn)}
                                                                                                className="px-2.5 py-1 text-[11px] bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/60 rounded-md transition font-semibold cursor-pointer flex items-center gap-1"
                                                                                                title={isSupervisor ? translate("Direct Reversal (Supervisor Override)") : translate("Submit Reversal Request for Supervisor Approval")}
                                                                                            >
                                                                                                <span>↩</span> {isSupervisor ? translate("Reverse") : translate("Request Reversal")}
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
                                                                <td colSpan={10} className="p-12 text-center text-muted space-y-2">
                                                                    <div className="text-3xl"></div>
                                                                    <div className="font-bold text-ink-2 text-sm">
                                                                        {translate("No Shift Transactions Found")}</div>
                                                                    <div className="text-xs text-muted max-w-md mx-auto">
                                                                        {journalShiftScope === "ACTIVE_SHIFT"
                                                                            ? translate("No transactions have been recorded in the current active shift yet. Try switching to 'All Shift Records' to inspect past drawer movements.")
                                                                            : translate("No counter movements match the current filter or search criteria.")}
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
                                                                                className="px-3 py-1 text-xs font-semibold text-accent bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                                                                            >
                                                                                {translate("Clear Filters & Show All Movements")}</button>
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
                title={translate("Start Shift / Open Teller Till")}
                size="2xl"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
                        <div>
                            {translate("Opening drawer")}{' '}<strong>{activeDrawer?.name} ({activeDrawer?.code})</strong> {translate("for cashier")}{' '}<strong>{user?.username}</strong>.
                        </div>
                        {latestRefill && (
                            <div className="text-[11px] text-emerald-700 flex items-center gap-1.5 pt-1 border-t border-emerald-200">
                                <span>
                                    <strong>{translate("Verified Float Refill #")}{latestRefill.transfer_number}:</strong> {formatMoney(latestRefill.amount)} {activeDrawer?.currency_code} ({latestRefill.status})
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("Shift Session Number")}>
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

                    <div className="border border-rule rounded-xl p-3 bg-paper-3 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-ink"> {translate("Physical Float Denomination Count")}</span>
                            <span className="font-extrabold text-accent">
                                {translate("Counted:")}{' '}{formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs max-h-48 overflow-y-auto p-1">
                            {denominations.map((d) => (
                                <div key={d.id} className="p-2 bg-paper-2 rounded-lg border border-rule space-y-1">
                                    <span className="text-[11px] font-bold text-ink block">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                    <input
                                        type="number"
                                        min="0"
                                        placeholder={translate("Qty")}
                                        value={denomQuantities[d.id] || ""}
                                        onChange={(e) => {
                                            const val = parseInt(e.target.value) || 0;
                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                        }}
                                        className="w-full text-xs p-1 border border-rule-2 rounded font-bold text-center"
                                    />
                                    <span className="text-[10px] text-muted block text-right">
                                        = {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                    </span>
                                </div>
                            ))}
                        </div>

                        {calculatedDenomTotal > 0 && (
                            <button
                                type="button"
                                onClick={() => setOpenShiftForm({ ...openShiftForm, opening_balance: calculatedDenomTotal })}
                                className="text-[11px] text-accent font-bold hover:underline"
                            >
                                {translate("↳ Use Counted Total (")}{formatMoney(calculatedDenomTotal)}{translate(") as Opening Float")}</button>
                        )}
                    </div>

                    <Field label={translate("Shift Notes")}>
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
                                    <span>{translate("Counter Authorization PIN *")}</span>
                                </span>
                                <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                            </div>
                            <div className="relative">
                                <Input
                                    type={showTxPin ? "text" : "password"}
                                    placeholder={translate("Enter counter security PIN...")}
                                    value={counterPin}
                                    onChange={(e) => setCounterPin(e.target.value)}
                                    className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowTxPin(!showTxPin)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                    title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                >
                                    {showTxPin ? translate("") : translate("")}
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                        <Button variant="ghost" onClick={() => setShowOpenShiftModal(false)}>
                            {translate("Cancel")}</Button>
                        <Button
                            variant="primary"
                            disabled={openShiftMutation.isPending || !openShiftForm.session_number}
                            onClick={() => openShiftMutation.mutate(openShiftForm)}
                            className="bg-emerald-600 hover:bg-emerald-700 font-bold"
                        >
                            {openShiftMutation.isPending ? translate("Opening Shift...") : translate("Confirm & Open Shift")}
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 2: CLOSE SHIFT & RECONCILIATION ═══════════════════ */}
            <Modal
                open={showCloseShiftModal}
                onClose={() => setShowCloseShiftModal(false)}
                title={translate("End Shift & Till Cash Reconciliation")}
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
                                        <div className="p-3 bg-paper-3 rounded-xl border border-rule">
                                            <span className="text-muted block text-[11px]">{translate("System Expected Balance")}</span>
                                            <strong className="text-base text-ink font-black block mt-0.5">
                                                {formatMoney(expected)} {currentSession.currency_code}
                                            </strong>
                                        </div>
                                        <div className="p-3 bg-indigo-50 rounded-xl border border-indigo-200">
                                            <span className="text-accent block text-[11px] font-medium">{translate("Physical Counted Cash")}</span>
                                            <strong className="text-base text-indigo-900 font-black block mt-0.5">
                                                {formatMoney(counted)} {currentSession.currency_code}
                                            </strong>
                                        </div>
                                        <div className={`p-3 rounded-xl border ${isBalanced ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
                                            <span className={`block text-[11px] font-medium ${isBalanced ? "text-emerald-700" : "text-rose-700"}`}>
                                                {translate("Reconciliation Status")}</span>
                                            <strong className={`text-base font-black block mt-0.5 ${isBalanced ? "text-emerald-900" : "text-rose-900"}`}>
                                                {isBalanced ? translate("BALANCED (0.00)") : diff > 0 ? ` OVERAGE (+${formatMoney(diff)})` : ` SHORTAGE (${formatMoney(diff)})`}
                                            </strong>
                                        </div>
                                    </div>

                                    <div className="border border-rule rounded-xl p-3 bg-paper-3 space-y-2">
                                        <div className="flex items-center justify-between text-xs">
                                            <span className="font-bold text-ink"> {translate("Physical Denomination Closing Count")}</span>
                                            <span className="font-extrabold text-accent">
                                                {translate("Sum:")}{' '}{formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs max-h-48 overflow-y-auto p-1">
                                            {denominations.map((d) => (
                                                <div key={d.id} className="p-2 bg-paper-2 rounded-lg border border-rule space-y-1">
                                                    <span className="text-[11px] font-bold text-ink block">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        placeholder={translate("Qty")}
                                                        value={denomQuantities[d.id] || ""}
                                                        onChange={(e) => {
                                                            const val = parseInt(e.target.value) || 0;
                                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                                        }}
                                                        className="w-full text-xs p-1 border border-rule-2 rounded font-bold text-center"
                                                    />
                                                    <span className="text-[10px] text-muted block text-right">
                                                        = {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>

                                        {calculatedDenomTotal > 0 && (
                                            <button
                                                type="button"
                                                onClick={() => setCloseShiftForm({ ...closeShiftForm, counted_balance: calculatedDenomTotal })}
                                                className="text-[11px] text-accent font-bold hover:underline"
                                            >
                                                {translate("↳ Set Counted Total (")}{formatMoney(calculatedDenomTotal)}{translate(") as Physical Balance")}</button>
                                        )}
                                    </div>

                                    {/* Strict Zero-Balance Notice & Repatriation Action */}
                                    {drawerBalance > 0.01 && (
                                        <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 space-y-2">
                                            <div className="flex items-start gap-2">
                                                <div>
                                                    <strong className="block font-bold">{translate("Cash Repatriation Required Before Closing")}</strong>
                                                    <p className="text-[11px] text-amber-800 mt-0.5">
                                                        {translate("Till currently holds")}{' '}<strong>{formatMoney(drawerBalance)} {currentSession.currency_code}</strong>{translate(". Shift cannot be closed while the till still has a cash balance. All funds must be returned to the master vault safe.")}</p>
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
                                                >{translate("Repatriate")}{' '}{formatMoney(drawerBalance)} {currentSession.currency_code} {translate("to Master Vault")}</Button>
                                            )}
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-3">
                                        <Field label={translate("Physical Counted Balance")}>
                                            <Input
                                                type="number"
                                                step="0.01"
                                                value={closeShiftForm.counted_balance}
                                                onChange={(e) => setCloseShiftForm({ ...closeShiftForm, counted_balance: parseFloat(e.target.value) || 0 })}
                                                className="font-bold text-base text-indigo-900"
                                            />
                                        </Field>
                                        <Field label={translate("Reconciliation / Closing Notes")}>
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
                                                    <span>{translate("Counter Authorization PIN *")}</span>
                                                </span>
                                                <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                            </div>
                                            <div className="relative">
                                                <Input
                                                    type={showTxPin ? "text" : "password"}
                                                    placeholder={translate("Enter counter security PIN...")}
                                                    value={counterPin}
                                                    onChange={(e) => setCounterPin(e.target.value)}
                                                    className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowTxPin(!showTxPin)}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                                    title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                                >
                                                    {showTxPin ? translate("") : translate("")}
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                                        <Button variant="ghost" onClick={() => setShowCloseShiftModal(false)}>
                                            {translate("Cancel")}</Button>
                                        <Button
                                            variant="primary"
                                            disabled={
                                                closeShiftMutation.isPending ||
                                                drawerBalance > 0.01 ||
                                                closeShiftForm.counted_balance > 0.01
                                            }
                                            onClick={() => closeShiftMutation.mutate(closeShiftForm)}
                                            className="bg-accent hover:bg-accent-hover font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                            title={
                                                drawerBalance > 0.01
                                                    ? translate("Transfer remaining till cash to the vault safe to enable shift closure")
                                                    : translate("Submit reconciliation and close shift")
                                            }
                                        >
                                            {closeShiftMutation.isPending
                                                ? translate("Balancing & Closing...")
                                                : drawerBalance > 0.01
                                                    ? translate("Transfer Cash to Vault First")
                                                    : translate("Submit Zero Balance & Close Shift")}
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
                title={translate("Request Vault Cash Movement / Till Float Refill")}
                size="lg"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 space-y-1.5">
                        <span className="font-bold block">{translate("Dual-Control Cash Handover & Confirmation Policy")}</span>
                        <p className="text-ink-2">
                            {vaultTransferForm.direction === "VAULT_TO_DRAWER"
                                ? translate("In Float Refill: Supervisor performs physical cash handover from the Vault safe. The receiving Teller counts and confirms exact notes & coins received into the till drawer.")
                                : translate("In Cash Skim: Teller performs physical cash handover of surplus till money to the Vault. The receiving Vault Supervisor counts and confirms exact notes & coins received into the master safe.")}
                        </p>
                    </div>

                    <Field label={translate("Transfer Movement Direction")}>
                        <Select
                            value={vaultTransferForm.direction}
                            onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, direction: e.target.value as any })}
                            className="font-bold text-indigo-900"
                        >
                            <option value="VAULT_TO_DRAWER"> {translate("Vault Till Drawer (Float Replenishment / Refill)")}</option>
                            <option value="DRAWER_TO_VAULT"> {translate("Till Drawer Vault (Surplus Cash Skim)")}</option>
                        </Select>
                    </Field>

                    <Field label={translate("Branch Master Vault")}>
                        <Select
                            value={vaultTransferForm.vault_id}
                            onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, vault_id: e.target.value })}
                        >
                            {vaults.map((v) => (
                                <option key={v.id} value={v.id}>
                                    {v.name} ({v.code}{translate("), Balance:")}{' '}{formatMoney(v.balance)} {v.currency_code}
                                </option>
                            ))}
                        </Select>
                    </Field>

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={`Transfer Amount (${activeDrawer?.currency_code || "RWF"})`}>
                            <Input
                                type="number"
                                step="0.01"
                                placeholder={translate("0.00")}
                                value={vaultTransferForm.amount}
                                onChange={(e) => setVaultTransferForm({ ...vaultTransferForm, amount: e.target.value })}
                                className="font-bold text-base text-indigo-900"
                            />
                        </Field>
                        <Field label={translate("Transfer Request Slip #")}>
                            <div className="flex gap-1.5">
                                <Input
                                    placeholder={translate("e.g. VT-1002")}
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
                                    {translate("Auto")}</Button>
                            </div>
                        </Field>
                    </div>

                    <Field label={translate("Business Justification / Request Reason")}>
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
                                    <span>{translate("Counter Authorization PIN *")}</span>
                                </span>
                                <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                            </div>
                            <div className="relative">
                                <Input
                                    type={showTxPin ? "text" : "password"}
                                    placeholder={translate("Enter counter security PIN...")}
                                    value={counterPin}
                                    onChange={(e) => setCounterPin(e.target.value)}
                                    className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowTxPin(!showTxPin)}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                    title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                >
                                    {showTxPin ? translate("") : translate("")}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Warning Notice if this direction already has an initiated transfer */}
                    {vaultTransferForm.direction === "DRAWER_TO_VAULT" && pendingSkimTransfer && (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1 text-xs text-amber-950">
                            <span className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⏳</span>
                                <span>{translate("Cash Skim Already Initiated:")}</span>
                            </span>
                            <p>
                                {translate("A cash skim request (")}<strong>#{pendingSkimTransfer.transfer_number}</strong> {translate("for")}{' '}<strong>{formatMoney(pendingSkimTransfer.amount)} {activeDrawer?.currency_code}</strong>{translate(") has already been initiated for till")}{' '}<strong>{activeDrawer?.name}</strong> {translate("and is currently")}{' '}<strong>{pendingSkimTransfer.status}</strong>{translate(". Multiple requests on an already initiated movement are blocked under CBS policy. Please await supervisor authorization or complete handover.")}</p>
                        </div>
                    )}
                    {vaultTransferForm.direction === "VAULT_TO_DRAWER" && pendingRefillTransfer && (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1 text-xs text-amber-950">
                            <span className="font-bold flex items-center gap-1.5 text-amber-950">
                                <span>⏳</span>
                                <span>{translate("Float Refill Already Initiated:")}</span>
                            </span>
                            <p>
                                {translate("A float replenishment request (")}<strong>#{pendingRefillTransfer.transfer_number}</strong> {translate("for")}{' '}<strong>{formatMoney(pendingRefillTransfer.amount)} {activeDrawer?.currency_code}</strong>{translate(") has already been initiated for till")}{' '}<strong>{activeDrawer?.name}</strong> {translate("and is currently")}{' '}<strong>{pendingRefillTransfer.status}</strong>{translate(". Multiple requests on an already initiated movement are blocked under CBS policy. Please await supervisor authorization or complete handover.")}</p>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                        <Button
                            variant="ghost"
                            disabled={requestVaultTransferMutation.isPending}
                            onClick={() => setShowVaultTransferModal(false)}
                        >
                            {translate("Cancel")}</Button>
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
                                    : "bg-accent hover:bg-accent-hover font-bold"
                            }
                        >
                            {requestVaultTransferMutation.isPending
                                ? translate("Submitting Request...")
                                : (vaultTransferForm.direction === "DRAWER_TO_VAULT" && Boolean(pendingSkimTransfer))
                                    ? translate("Cash Skim Already Initiated")
                                    : (vaultTransferForm.direction === "VAULT_TO_DRAWER" && Boolean(pendingRefillTransfer))
                                        ? translate("Float Refill Already Initiated")
                                        : translate(" Submit Transfer Request (Stage 1)")}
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
                title={translate("Reject Vault Transfer Request")}
                size="md"
            >
                {rejectTransferItem && (
                    <div className="space-y-4">
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 space-y-1">
                            <span className="font-bold block">{translate("Rejecting Transfer Request #")}{rejectTransferItem.transfer_number}</span>
                            <p className="text-ink-2">
                                {translate("Amount:")}{' '}<strong>{formatMoney(rejectTransferItem.amount)} {rejectTransferItem.currency_code}</strong> ({rejectTransferItem.direction === "VAULT_TO_DRAWER" ? translate("Float Refill") : translate("Cash Skim")}).
                            </p>
                        </div>

                        <Field label={translate("Rejection Reason / Remarks (Required)")}>
                            <Input
                                placeholder={translate("e.g. Insufficient master vault balance, limit exceeded, incorrect teller till selected...")}
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                className="font-medium"
                                autoFocus
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    setShowRejectModal(false);
                                    setRejectTransferItem(null);
                                    setRejectReason("");
                                }}
                            >
                                {translate("Cancel")}</Button>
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
                                {rejectVaultTransferMutation.isPending ? translate("Rejecting...") : translate("Confirm Rejection")}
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
                        ? translate(" Cash Deposit Verification, Specify Received Notes & Coins")
                        : pendingCashTxn?.type === "WITHDRAWAL"
                            ? translate(" Cash Withdrawal Verification, Specify Dispensed Notes & Coins")
                            : translate(" FX Conversion, Specify Cash Notes & Coins")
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
                                ? "bg-chrome border-emerald-200/90 text-emerald-950"
                                : pendingCashTxn.type === "WITHDRAWAL"
                                    ? "bg-chrome border-rose-200/90 text-rose-950"
                                    : "bg-chrome border-indigo-200/90 text-indigo-950"
                                }`}>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-black  text-white shadow-2xs ${pendingCashTxn.type === "DEPOSIT"
                                            ? "bg-emerald-600"
                                            : pendingCashTxn.type === "WITHDRAWAL"
                                                ? "bg-rose-600"
                                                : "bg-accent"
                                            }`}>
                                            {pendingCashTxn.type === "DEPOSIT"
                                                ? translate(" Receiving Cash from Customer")
                                                : pendingCashTxn.type === "WITHDRAWAL"
                                                    ? translate(" Dispensing Cash to Customer")
                                                    : translate(" Disbursing FX Cash Payout")}
                                        </span>
                                        <span className="font-mono text-[11px] text-ink-2 font-bold">
                                            {translate("Slip #")}{pendingCashTxn.reference_number}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-muted  font-semibold mr-1.5">{translate("Counter Drawer:")}</span>
                                        <strong className="text-ink font-bold text-[11px]">{activeDrawer?.name} ({activeDrawer?.currency_code})</strong>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Customer")}</span>
                                        <strong className="text-xs text-ink truncate block font-bold mt-0.5" title={pendingCashTxn.client_name}>
                                            {pendingCashTxn.client_name || "Counter Customer"}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Account")}</span>
                                        <strong className="text-xs font-mono text-ink truncate block font-bold mt-0.5">
                                            {pendingCashTxn.account_number || "Counter Cash"}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">
                                            {pendingCashTxn.type === "DEPOSIT" ? translate("Amount to Receive") : translate("Amount to Dispense")}
                                        </span>
                                        <strong className="text-sm font-black text-slate-950 font-mono block mt-0.5">
                                            {formatMoney(pendingCashTxn.amount)} {pendingCashTxn.currency_code}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Tariff Fee")}</span>
                                        <strong className="text-xs font-bold text-amber-700 block font-mono mt-0.5">
                                            {pendingCashTxn.fee_amount && pendingCashTxn.fee_amount > 0
                                                ? `+${formatMoney(pendingCashTxn.fee_amount)} ${pendingCashTxn.currency_code}`
                                                : translate("0.00 (No Tariff)")}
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
                                        ? translate(" Specify Exact Physical Notes & Coins Received")
                                        : translate(" Specify Exact Physical Notes & Coins Disbursed")
                                }
                                subtitle="Policy: Specify note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) counts. Total must match exact amount."
                            />

                            {/* Counter PIN Security Verification if required */}
                            {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                            <span>{translate("Counter Authorization PIN *")}</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder={translate("Enter counter security PIN...")}
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1 cursor-pointer"
                                            title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                        >
                                            {showTxPin ? translate("") : translate("")}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Modal Action Buttons */}
                            <div className="flex justify-end gap-2 pt-2.5 border-t border-rule">
                                <Button
                                    variant="ghost"
                                    disabled={postTxnMutation.isPending}
                                    onClick={() => {
                                        setShowCashDenomModal(false);
                                        setPendingCashTxn(null);
                                    }}
                                >
                                    {translate("Cancel / Back")}</Button>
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
                                            : "bg-accent hover:bg-accent-hover"
                                        }`}
                                >
                                    {postTxnMutation.isPending ? (
                                        "Posting Transaction..."
                                    ) : !isMatched ? (
                                        `Counts (${formatMoney(modalDenomTotal)}) != Target (${formatMoney(targetAmt)})`
                                    ) : pendingCashTxn.type === "DEPOSIT" ? (
                                        ` Confirm & Post Deposit of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
                                    ) : pendingCashTxn.type === "WITHDRAWAL" ? (
                                        ` Confirm & Dispense Withdrawal of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
                                    ) : (
                                        ` Confirm & Disburse FX Payout of ${formatMoney(pendingCashTxn.amount)} ${pendingCashTxn.currency_code}`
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
                        ? translate(" Till Float Refill, Confirm Physical Notes Received into Till")
                        : translate(" Vault Cash Skim, Confirm Physical Notes Received into Vault Safe")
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
                                ? "bg-chrome border-emerald-200/90 text-emerald-950"
                                : "bg-chrome border-indigo-200/90 text-indigo-950"
                                }`}>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2">
                                    <div className="flex items-center gap-2">
                                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-black  text-white shadow-2xs ${isRefill ? "bg-emerald-600" : "bg-accent"
                                            }`}>
                                            {isRefill ? translate(" Till Float Refill Handover") : translate(" Vault Cash Skim Handover")}
                                        </span>
                                        <span className="font-mono text-[11px] text-ink-2 font-bold">
                                            {translate("Transfer #")}{selectedTransferForReceipt.transfer_number}
                                        </span>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[10px] text-muted  font-semibold mr-1.5">{translate("Dual-Control Policy:")}</span>
                                        <strong className="text-indigo-950 font-bold text-[11px]">
                                            {isRefill ? translate("Supervisor Handed Over  Awaiting Teller Receipt") : translate("Teller Handed Over  Awaiting Vault Safe Receipt")}
                                        </strong>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Cash Handed Over By")}</span>
                                        <strong className="text-xs text-ink truncate block font-bold mt-0.5" title={senderStaff?.employee_name || senderStaff?.username || (isRefill ? "Supervisor / Custodian" : "Teller / Cashier")}>
                                            {senderStaff?.employee_name || senderStaff?.username || (isRefill ? "Supervisor / Custodian" : "Teller / Cashier")}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Receiving Into")}</span>
                                        <strong className="text-xs text-ink truncate block font-bold mt-0.5">
                                            {isRefill
                                                ? `Till: ${transferDrawer?.name || "Cashier Till"}`
                                                : `Vault: ${transferVault?.name || "Master Vault Safe"}`}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Amount to Receive")}</span>
                                        <strong className="text-sm font-black text-emerald-800 font-mono block mt-0.5">
                                            {formatMoney(targetAmt)} {selectedTransferForReceipt.currency_code}
                                        </strong>
                                    </div>
                                    <div className="bg-paper-2/90 p-2.5 rounded-xl border border-black/5 shadow-2xs">
                                        <span className="text-[10px] text-muted block  font-bold tracking-tight">{translate("Movement Purpose")}</span>
                                        <strong className="text-xs text-ink-2 truncate block font-semibold mt-0.5" title={selectedTransferForReceipt.reason || (isRefill ? "Till Cash Float Replenishment Request" : "Vault Cash Skim Movement")}>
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
                                        ? translate(" Specify Exact Physical Notes & Coins Received into Till")
                                        : translate(" Specify Exact Physical Notes & Coins Received into Master Vault")
                                }
                                subtitle="Policy: The receiving party must count and specify each note (5000, 2000, 1000, 500) and coin (100, 50, 20, 10, 5) count before accepting handover."
                            />

                            {/* Counter PIN Security Verification if required */}
                            {isMyDrawer && activeDrawer?.has_pin && activeDrawer?.is_pin_required && (
                                <div className="p-3 bg-violet-50/80 border border-violet-200 rounded-xl space-y-1.5 animate-fade-in">
                                    <div className="flex items-center justify-between text-xs">
                                        <span className="font-bold text-violet-950 flex items-center gap-1.5">
                                            <span>{translate("Counter Authorization PIN *")}</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder={translate("Enter counter security PIN...")}
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1 cursor-pointer"
                                            title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                        >
                                            {showTxPin ? translate("") : translate("")}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Modal Action Buttons */}
                            <div className="flex justify-end gap-2 pt-2.5 border-t border-rule">
                                <Button
                                    variant="ghost"
                                    disabled={executeVaultTransferMutation.isPending}
                                    onClick={() => {
                                        setShowTransferReceiptModal(false);
                                        setSelectedTransferForReceipt(null);
                                        setTransferDenomCounts({});
                                    }}
                                >
                                    {translate("Cancel / Back")}</Button>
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
                                        : "bg-accent hover:bg-accent-hover"
                                        }`}
                                >
                                    {executeVaultTransferMutation.isPending ? (
                                        "Confirming Receipt..."
                                    ) : !isMatched ? (
                                        `Counts (${formatMoney(transferDenomTotal)}) != Target (${formatMoney(targetAmt)})`
                                    ) : isRefill ? (
                                        ` Confirm Physical Cash Received into Till (${formatMoney(targetAmt)} ${selectedTransferForReceipt.currency_code})`
                                    ) : (
                                        ` Confirm Physical Cash Received into Vault Safe (${formatMoney(targetAmt)} ${selectedTransferForReceipt.currency_code})`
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
                title={translate(" Physical Cash & Denomination Counter")}
                size="2xl"
            >
                <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-slate-900 text-white rounded-xl">
                        <div>
                            <span className="text-xs text-muted block ">{translate("Total Counted Cash")}</span>
                            <span className="text-lg xl:text-xl font-bold tabular-nums break-words text-emerald-400">
                                {formatMoney(calculatedDenomTotal)} {activeDrawer?.currency_code}
                            </span>
                        </div>
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setDenomQuantities({})}
                            className="text-white hover:bg-paper-2/20 border-white/20 text-xs"
                        >
                            {translate("Reset Quantities")}</Button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs max-h-72 overflow-y-auto p-1">
                        {denominations.map((d) => (
                            <div key={d.id} className="p-3 bg-paper-3 rounded-xl border border-rule space-y-1.5">
                                <span className="font-extrabold text-ink block text-xs">{d.label || `${d.denomination} ${d.currency_code}`}</span>
                                <div className="flex items-center gap-1">
                                    <input
                                        type="number"
                                        min="0"
                                        placeholder={translate("0")}
                                        value={denomQuantities[d.id] || ""}
                                        onChange={(e) => {
                                            const val = parseInt(e.target.value) || 0;
                                            setDenomQuantities((prev) => ({ ...prev, [d.id]: Math.max(0, val) }));
                                        }}
                                        className="w-full text-xs p-1.5 border border-rule-2 rounded font-bold text-center bg-paper-2"
                                    />
                                </div>
                                <div className="flex justify-between text-[10px] text-muted pt-0.5">
                                    <span>{translate("Subtotal:")}</span>
                                    <span className="font-bold text-accent">
                                        {formatMoney((denomQuantities[d.id] || 0) * Number(d.denomination))}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-end pt-2 border-t border-rule">
                        <Button variant="primary" onClick={() => setShowDenomCalcModal(false)}>
                            {translate("Done")}</Button>
                    </div>
                </div>
            </Modal>

            {/* ═══════════════════ MODAL 5: TRANSACTION RECEIPT / SLIP ═══════════════════ */}
            <Modal
                open={showReceiptModal}
                onClose={() => setShowReceiptModal(false)}
                title={translate("Transaction Voucher Receipt")}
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
                            <style>{"\n                                @media print {\n                                    @page {\n                                        size: A4 portrait;\n                                        margin: 10mm 15mm;\n                                    }\n                                    body * {\n                                        visibility: hidden !important;\n                                    }\n                                    .printable-receipt, .printable-receipt * {\n                                        visibility: visible !important;\n                                    }\n                                    .printable-receipt {\n                                        position: absolute !important;\n                                        left: 0 !important;\n                                        right: 0 !important;\n                                        top: 0 !important;\n                                        margin: 0 auto !important;\n                                        width: 100% !important;\n                                        max-width: 480px !important;\n                                        border: 1px solid #94a3b8 !important;\n                                        padding: 18px !important;\n                                        box-shadow: none !important;\n                                        page-break-inside: avoid !important;\n                                        break-inside: avoid !important;\n                                    }\n                                }\n                            "}</style>

                            <div className="printable-document printable-receipt p-4 sm:p-5 bg-paper-2 border border-rule-2 rounded-xl space-y-3 text-ink shadow-xs">
                                <div className="text-center border-b border-rule-2 pb-2 space-y-0.5">
                                    <div className="font-extrabold text-sm sm:text-base  text-slate-950">
                                        {institutions.find((i) => i.id === selectedInstId)?.name || "DOEZ CORE BANKING SYSTEM"}
                                    </div>
                                    <div className="text-[10px] font-semibold text-ink-2  tracking-wide">
                                        {translate("Official Counter Cash Voucher")}</div>
                                    <div className="text-[9px] text-muted font-mono">
                                        {translate("Branch:")}{' '}{branches.find((b) => b.id === selectedBranchId)?.name || "Main Branch"} {translate("• Till:")}{' '}{activeDrawer?.code || "TILL-01"}
                                    </div>
                                </div>

                                <div className="divide-y divide-rule text-[11px] font-mono space-y-1 pt-0.5">
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-muted">{translate("Voucher Ref:")}</span>
                                        <strong className="text-slate-950 font-bold">{receiptTxn.reference_number}</strong>
                                    </div>
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-muted">{translate("Operation:")}</span>
                                        <strong className="text-indigo-900  font-bold">
                                            {receiptTxn.transaction_type} ({receiptTxn.direction === "IN" ? translate("CASH IN") : translate("CASH OUT")})
                                        </strong>
                                    </div>
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-muted">{translate("Date & Time:")}</span>
                                        <span className="text-ink">
                                            {new Date(receiptTxn.posted_at || receiptTxn.created_at || "").toLocaleString()}
                                        </span>
                                    </div>
                                    {receiptTxn.account_id && (
                                        <div className="flex justify-between py-0.5">
                                            <span className="text-muted">{translate("Account #:")}</span>
                                            <strong className="text-ink">
                                                {accounts.find((a) => a.id === receiptTxn.account_id)?.account_number || receiptTxn.account_id}
                                            </strong>
                                        </div>
                                    )}
                                    {(receiptTxn.client_id || selectedClientId) && (
                                        <div className="flex justify-between py-0.5">
                                            <span className="text-muted">{translate("Customer:")}</span>
                                            <span className="text-ink font-medium">
                                                {clientMap.get(receiptTxn.client_id || selectedClientId || "") || (selectedClient ? getClientDisplayName(selectedClient) : "Counter Customer")}
                                            </span>
                                        </div>
                                    )}
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-muted">{translate("Principal Cash:")}</span>
                                        <strong className="text-ink font-bold">
                                            {formatMoney(receiptPrincipal)} {receiptTxn.currency_code}
                                        </strong>
                                    </div>
                                    <div className="flex justify-between py-0.5 text-amber-900 font-semibold bg-amber-50/70 px-1.5 rounded">
                                        <span className="text-amber-800">{translate("Tariff Fee:")}</span>
                                        <span>
                                            {receiptFee > 0 ? `+${formatMoney(receiptFee)} ${receiptTxn.currency_code}` : `0.00 ${receiptTxn.currency_code} (Free)`}
                                        </span>
                                    </div>
                                    <div className="flex justify-between py-0.5 text-slate-950 font-bold bg-paper-3/80 px-1.5 rounded">
                                        <span className="text-ink-2">{isDebitOut ? translate("Total Account Debit:") : translate("Net Account Credit:")}</span>
                                        <span>{formatMoney(netAccountImpact)} {receiptTxn.currency_code}</span>
                                    </div>
                                    {receiptTxn.fx_rate && (
                                        <div className="flex justify-between py-0.5 text-[10px] bg-paper-3 px-2 rounded">
                                            <span className="text-muted">{translate("FX Exchange:")}</span>
                                            <span className="text-ink-2">
                                                {translate("Rate:")}{' '}{receiptTxn.fx_rate} {receiptTxn.fx_currency_code} / {receiptTxn.currency_code}
                                            </span>
                                        </div>
                                    )}
                                    {receiptTxn.description && (
                                        <div className="flex justify-between py-0.5 text-[10px]">
                                            <span className="text-muted">{translate("Narration:")}</span>
                                            <span className="text-ink-2 max-w-[200px] text-right truncate">
                                                {receiptTxn.description}
                                            </span>
                                        </div>
                                    )}
                                    <div className="flex justify-between py-0.5">
                                        <span className="text-muted">{translate("Cashier:")}</span>
                                        <span className="text-ink">{user?.username || "Teller"}</span>
                                    </div>
                                </div>

                                {/* Prominent 3-Column Financial Summary Breakdown */}
                                <div className="p-2.5 bg-paper-3 rounded-lg border border-rule-2/80 space-y-1.5 my-1.5 font-mono">
                                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                                        <div>
                                            <span className="text-[9px] text-muted block  font-bold">
                                                {isDebitOut ? translate("Cash Payout") : translate("Cash Received")}
                                            </span>
                                            <span className="font-bold text-ink">
                                                {formatMoney(receiptPrincipal)}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] text-amber-700 block  font-bold">
                                                {translate("Tariff Fee")}</span>
                                            <span className="font-bold text-amber-800">
                                                {receiptFee > 0 ? `+${formatMoney(receiptFee)}` : translate("0.00")}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[9px] text-muted block  font-bold">
                                                {isDebitOut ? translate("Total Debit") : translate("Net Credit")}
                                            </span>
                                            <span className="font-black text-slate-950 text-sm">
                                                {formatMoney(netAccountImpact)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="text-center text-[10px] text-muted font-semibold border-t border-rule pt-1">
                                        {translate("Currency:")}{' '}<strong>{receiptTxn.currency_code}</strong>
                                    </div>
                                </div>

                                {/* Physical Cash Denomination Breakdown on Receipt Voucher */}
                                {receiptTxn.denominations && Object.keys(receiptTxn.denominations).length > 0 && (
                                    <div className="p-2.5 bg-paper-3 rounded-lg border border-rule-2/80 space-y-1.5 my-1.5">
                                        <div className="flex items-center justify-between text-[10px] font-bold text-ink border-b border-rule pb-1">
                                            <span className="flex items-center gap-1">
                                                <span>{translate("Physical Cash Breakdown")}</span>
                                            </span>
                                            <span className="text-[9px] text-muted ">{translate("Denomination Count")}</span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                                            {Object.entries(receiptTxn.denominations)
                                                .filter(([_, qty]) => Number(qty) > 0)
                                                .sort(([a], [b]) => Number(b) - Number(a))
                                                .map(([denom, qty]) => {
                                                    const dVal = Number(denom);
                                                    const qVal = Number(qty);
                                                    return (
                                                        <div key={denom} className="flex justify-between items-center bg-paper-2 px-1.5 py-0.5 rounded border border-rule text-ink">
                                                            <span className="font-semibold text-ink-2">{formatMoney(dVal)} × {qVal}</span>
                                                            <span className="text-ink font-bold">{formatMoney(dVal * qVal)}</span>
                                                        </div>
                                                    );
                                                })}
                                        </div>
                                        <div className="flex justify-between text-[10px] font-bold text-ink-2 pt-1 border-t border-rule">
                                            <span>{translate("Total Pieces:")}{' '}{Object.values(receiptTxn.denominations).reduce((acc, q) => acc + (Number(q) || 0), 0)}</span>
                                            <span className="text-slate-950 font-mono">
                                                {translate("Breakdown Total:")}{' '}{formatMoney(Object.entries(receiptTxn.denominations).reduce((acc, [d, q]) => acc + (Number(d) * (Number(q) || 0)), 0))} {receiptTxn.currency_code}
                                            </span>
                                        </div>
                                    </div>
                                )}

                                <div className="pt-2 border-t border-dashed border-rule-2 text-[10px] text-ink-2 space-y-3">
                                    <div className="grid grid-cols-2 gap-4 pt-1">
                                        <div>
                                            <div className="border-b border-slate-400 mb-0.5 h-6" />
                                            <span className="block font-medium text-[9px]">{translate("Customer Signature")}</span>
                                        </div>
                                        <div className="text-right">
                                            <div className="border-b border-slate-400 mb-0.5 h-6" />
                                            <span className="block font-medium text-[9px]">{translate("Teller Stamp & Sign")}</span>
                                        </div>
                                    </div>
                                    <div className="text-center space-y-0.5 border-t border-rule pt-1.5">
                                        <p className="text-[8px] text-muted font-mono ">
                                            {translate("*** OFFICIAL ELECTRONIC RECEIPT ***")}</p>
                                        <p className="text-[9px] text-muted italic">
                                            {translate("Thank you for banking with us. Retain this slip for your records.")}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="no-print flex justify-end gap-2 pt-2 border-t border-rule">
                                <Button variant="ghost" onClick={() => setShowReceiptModal(false)}>
                                    {translate("Close")}</Button>
                                <Button
                                    variant="primary"
                                    onClick={() => {
                                        window.print();
                                    }}
                                    className="font-bold shadow-md bg-accent hover:bg-accent-hover text-white"
                                >{translate("Print Receipt Slip")}</Button>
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
                        ? reversingTxn?.transaction_type === "LOAN_DISBURSEMENT"
                            ? translate("Supervisory Review: Authorize Full Loan Cash Reversal")
                            : translate("Supervisory Review: Authorize Transaction Reversal")
                        : reversalModalMode === "DIRECT_SUPERVISOR"
                            ? translate("↩ Authorize Counter Transaction Reversal (Supervisor Override)")
                            : reversingTxn?.transaction_type === "LOAN_DISBURSEMENT"
                                ? translate("Request Full Loan Cash Reversal (Maker-Checker)")
                                : translate("↩ Request Counter Transaction Reversal (Maker-Checker)")
                }
                size="lg"
            >
                {reversingTxn && (() => {
                    const isSelfRequested = reversingTxn.reversal_requested_by === user?.id;
                    const isLoanCashPayout = reversingTxn.transaction_type === "LOAN_DISBURSEMENT";
                    const returnedAmountMatches = Math.abs(
                        Number(reversalCashReturnedAmount) - Number(reversingTxn.amount),
                    ) < 0.00005;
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
 {translate("Maker-Checker Dual-Control Verification")}</span>
                                        <Badge color="amber">{translate("PENDING APPROVAL")}</Badge>
                                    </div>
                                    <div className="p-2.5 bg-paper-2 border border-indigo-100 rounded-lg space-y-1.5">
                                        <div className="flex justify-between text-[11px] text-muted">
                                            <span>{translate("Requested by:")}{' '}<strong className="text-ink">{reversingTxn.teller_name || staffUserMap.get(reversingTxn.reversal_requested_by || "")?.full_name || "Teller"}</strong></span>
                                            {reversingTxn.reversal_requested_at && (
                                                <span>{new Date(reversingTxn.reversal_requested_at).toLocaleString()}</span>
                                            )}
                                        </div>
                                        <div className="text-xs text-ink font-medium">
                                            <span className="text-muted">{translate("Teller Stated Reason:")}{' '}</span>
                                            <span className="font-semibold text-ink">"{reversingTxn.reversal_reason || "Correction requested"}"</span>
                                        </div>
                                        {isLoanCashPayout && (
                                            <div className="space-y-1 text-xs font-semibold text-ink">
                                                <div>
                                                    {translate("Cash returned and confirmed:")}{" "}
                                                    {reversingTxn.reversal_cash_return_confirmed
                                                        ? `${formatMoney(reversingTxn.reversal_cash_returned_amount || 0)} ${reversingTxn.currency_code}`
                                                        : translate("Not confirmed")}
                                                </div>
                                                <div>
                                                    {translate("Full loan cancellation:")}{" "}
                                                    {translate("Loan and schedule will be cancelled; funding and original journals will be reversed.")}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <p className="text-ink-2 leading-relaxed text-[11px]">
                                        {isLoanCashPayout
                                            ? translate("Approval will reverse the loan balance and both original disbursement journals, return the cash to the loan product funding source, and cancel the loan and schedule. Original entries remain in the audit trail.")
                                            : translate("Approving this request will execute automated ledger corrections: the customer account and physical till drawer cash will be updated, and balancing journal entries posted.")}</p>
                                    {isSelfRequested && (
                                        <div className="p-2 bg-rose-100 border border-rose-300 rounded-lg text-rose-900 text-xs font-semibold flex items-center gap-2">
                                            <span>{translate("Segregation of Duties Enforced: You submitted this reversal request. Another branch supervisor or administrator must approve it.")}</span>
                                        </div>
                                    )}
                                </div>
                            ) : reversalModalMode === "REQUEST" ? (
                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1">
                                    <span className="font-bold flex items-center gap-1.5 text-amber-900">
 {translate("Dual-Control Maker-Checker Reversal Protocol")}</span>
                                    <p className="text-ink-2 leading-relaxed">
                                        {isLoanCashPayout
                                            ? translate("Confirm the full payout was physically returned. An independent supervisor must approve before the loan, drawer, funding source, or journals change.")
                                            : <>{translate("Teller transactions require supervisory authorization to be reversed. Submitting this request will place it into the")}{' '}<strong>{translate("Supervisor Approval Queue")}</strong>{translate(". No funds or till balances will be adjusted until a supervisor signs off.")}</>}</p>
                                </div>
                            ) : (
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 space-y-1">
                                    <span className="font-bold flex items-center gap-1.5 text-rose-900">
 {translate("Supervisor / Vault Custodian Direct Override")}</span>
                                    <p className="text-ink-2 leading-relaxed">
                                        {translate("As a Branch Supervisor or Administrator, you are directly executing this reversal. The customer account, physical till cash, and General Ledger will be updated immediately.")}</p>
                                </div>
                            )}

                            {/* Transaction Summary Card */}
                            <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-2 text-xs">
                                <div className="flex justify-between items-center pb-2 border-b border-rule">
                                    <span className="text-muted">{translate("Transaction Slip Ref #:")}</span>
                                    <span className="font-mono font-bold text-ink">{reversingTxn.reference_number}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-muted">{translate("Transaction Type:")}</span>
                                    <Badge color={reversingTxn.direction === "IN" ? "green" : "red"}>
                                        {reversingTxn.transaction_type} ({reversingTxn.direction === "IN" ? translate("CASH IN") : translate("CASH OUT")})
                                    </Badge>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-muted">{translate("Amount:")}</span>
                                    <span className="text-base font-black font-mono text-ink">
                                        {formatMoney(reversingTxn.amount)} {reversingTxn.currency_code}
                                    </span>
                                </div>
                                {reversingTxn.account_id && (
                                    <div className="flex justify-between items-center">
                                        <span className="text-muted">{translate("Linked Account #:")}</span>
                                        <span className="font-mono font-semibold text-ink">
                                            {accounts.find((a) => a.id === reversingTxn.account_id)?.account_number || reversingTxn.account_id}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Inputs by mode */}
                            {reversalModalMode !== "REVIEW" ? (
                                <>
                                    {isLoanCashPayout && reversalModalMode === "REQUEST" && (
                                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-3">
                                            <Field label={translate("Cash returned to drawer")} required>
                                                <Input
                                                    type="number"
                                                    min="0"
                                                    step="0.01"
                                                    value={reversalCashReturnedAmount}
                                                    onChange={(event) => setReversalCashReturnedAmount(event.target.value)}
                                                />
                                            </Field>
                                            <label className="flex items-start gap-2 text-sm text-amber-950">
                                                <input
                                                    type="checkbox"
                                                    checked={reversalCashReturnConfirmed}
                                                    onChange={(event) => setReversalCashReturnConfirmed(event.target.checked)}
                                                    className="mt-1"
                                                />
                                                <span>
                                                    {translate("I physically counted and received the full returned cash amount in this drawer.")}
                                                </span>
                                            </label>
                                        </div>
                                    )}
                                    <Field label={translate("Reversal Reason / Operational Justification *")} required>
                                        <Input
                                            placeholder={translate("e.g. Teller keying error on counter deposit slip / cashier correction")}
                                            value={reversalReason}
                                            onChange={(e) => setReversalReason(e.target.value)}
                                            className="font-medium"
                                        />
                                    </Field>

                                    {reversalModalMode === "REQUEST" && (
                                        <Field label={translate("Notify Approving Branch Supervisor (Optional)")}>
                                            <Select
                                                value={selectedSupervisorId}
                                                onChange={(e) => setSelectedSupervisorId(e.target.value)}
                                            >
                                                <option value="">{translate("-- All Branch Supervisors (Broadcast Queue) --")}</option>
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
                                <Field label={translate("Supervisor Notes / Remarks (Optional)")}>
                                    <Input
                                        placeholder={translate("e.g. Verified customer voucher and drawer physical count. Approved.")}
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
                                            <span>{translate("Counter Authorization PIN *")}</span>
                                        </span>
                                        <span className="text-[10px] text-violet-600 font-medium">{translate("Till Security Protected")}</span>
                                    </div>
                                    <div className="relative">
                                        <Input
                                            type={showTxPin ? "text" : "password"}
                                            placeholder={translate("Enter counter security PIN...")}
                                            value={counterPin}
                                            onChange={(e) => setCounterPin(e.target.value)}
                                            className="font-mono text-sm  bg-paper-2 border-violet-200 focus:border-violet-500 pr-10"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowTxPin(!showTxPin)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                            title={showTxPin ? translate("Hide PIN") : translate("Show PIN")}
                                        >
                                            {showTxPin ? translate("") : translate("")}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Footer Buttons */}
                            <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                                <Button
                                    variant="ghost"
                                    disabled={isAnyPending}
                                    onClick={() => {
                                        setShowReverseModal(false);
                                        setReversingTxn(null);
                                    }}
                                >
                                    {translate("Cancel")}</Button>

                                {reversalModalMode === "REQUEST" ? (
                                    <Button
                                        variant="primary"
                                        disabled={
                                            !reversalReason.trim()
                                            || isAnyPending
                                            || (isLoanCashPayout && (
                                                !reversalCashReturnConfirmed
                                                || !returnedAmountMatches
                                            ))
                                        }
                                        onClick={() => {
                                            requestReversalMutation.mutate({
                                                txnId: reversingTxn.id,
                                                reason: reversalReason.trim(),
                                                supervisor_id: selectedSupervisorId || undefined,
                                                cash_returned_amount: isLoanCashPayout
                                                    ? Number(reversalCashReturnedAmount)
                                                    : undefined,
                                                cash_return_confirmed: isLoanCashPayout
                                                    ? reversalCashReturnConfirmed
                                                    : undefined,
                                            });
                                        }}
                                        className="font-bold shadow-md bg-accent hover:bg-accent-hover text-white"
                                    >
                                        {requestReversalMutation.isPending
                                            ? translate("Submitting Request...")
                                            : isLoanCashPayout
                                                ? translate(" Submit Full Loan Reversal")
                                                : translate(" Submit Reversal Request")}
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
                                            {rejectReversalMutation.isPending ? translate("Rejecting...") : translate("Reject Request")}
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
                                            {approveReversalMutation.isPending
                                                ? translate("Authorizing...")
                                                : isLoanCashPayout
                                                    ? translate("Approve Account Credit")
                                                    : translate("Authorize & Approve Reversal")}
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
                                        {reverseTxnMutation.isPending ? translate("Executing Reversal...") : translate("↩ Confirm & Authorize Reversal")}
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
                title={translate(" Configure Counter Transaction PIN")}
                size="md"
            >
                <div className="space-y-4">
                    <div className="p-3 bg-violet-50 border border-violet-200 rounded-xl text-xs text-violet-950 space-y-1">
                        <span className="font-bold block text-violet-900">{translate("Till Security & Cash Counter Password")}</span>
                        <p className="text-ink-2">
                            {translate("Set or update the authorization PIN for drawer")}{' '}<strong>{activeDrawer?.name} ({activeDrawer?.code})</strong>{translate(". When active, this PIN must be entered to authorize deposits, cash withdrawals, FX exchanges, float refills, and shift balancing.")}</p>
                    </div>

                    {pinError && (
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 flex items-center gap-2">
                            <span>{pinError}</span>
                        </div>
                    )}

                    {/* Current PIN field (if PIN is already set and not supervisor override) */}
                    {activeDrawer?.has_pin && !isAdmin && !canViewOtherVaults && (
                        <Field label={translate("Current Counter PIN *")} required>
                            <Input
                                type={showPinPassword ? "text" : "password"}
                                placeholder={translate("Enter current counter PIN...")}
                                value={pinForm.current_pin}
                                onChange={(e) => setPinForm({ ...pinForm, current_pin: e.target.value })}
                                className="font-mono text-sm "
                            />
                        </Field>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                        <Field label={translate("New Counter PIN *")} required>
                            <div className="relative">
                                <Input
                                    type={showPinPassword ? "text" : "password"}
                                    placeholder={translate("4-8 digits/characters")}
                                    value={pinForm.new_pin}
                                    onChange={(e) => setPinForm({ ...pinForm, new_pin: e.target.value })}
                                    className="font-mono text-sm  pr-8"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPinPassword(!showPinPassword)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink-2 text-xs p-1"
                                    title={showPinPassword ? translate("Hide password") : translate("Show password")}
                                >
                                    {showPinPassword ? translate("") : translate("")}
                                </button>
                            </div>
                        </Field>

                        <Field label={translate("Confirm New PIN *")} required>
                            <Input
                                type={showPinPassword ? "text" : "password"}
                                placeholder={translate("Confirm new PIN")}
                                value={pinForm.confirm_pin}
                                onChange={(e) => setPinForm({ ...pinForm, confirm_pin: e.target.value })}
                                className="font-mono text-sm "
                            />
                        </Field>
                    </div>

                    {/* PIN Security Enforcement Checkbox */}
                    <div className="p-3 bg-paper-3 border border-rule rounded-xl space-y-2">
                        <label className="flex items-start gap-2.5 cursor-pointer text-xs">
                            <input
                                type="checkbox"
                                checked={pinForm.enable_pin_auth}
                                onChange={(e) => setPinForm({ ...pinForm, enable_pin_auth: e.target.checked })}
                                className="mt-0.5 rounded border-rule-2 text-violet-600 focus:ring-violet-500"
                            />
                            <div>
                                <strong className="text-ink block font-semibold">{translate("Enforce Counter PIN for all transactions")}</strong>
                                <span className="text-muted text-[11px]">
                                    {translate("When enabled, any financial operation on this till requires entering this PIN for verification.")}</span>
                            </div>
                        </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-2 border-t border-rule">
                        <Button
                            variant="ghost"
                            onClick={() => {
                                setShowPinModal(false);
                                setPinError("");
                            }}
                        >
                            {translate("Cancel")}</Button>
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
                            {setDrawerPinMutation.isPending ? translate("Configuring PIN...") : translate(" Save & Activate Counter PIN")}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
