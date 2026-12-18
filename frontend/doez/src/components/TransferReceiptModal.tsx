import React, { useRef } from "react";
import { Modal, Button, Badge } from "./ui";
import { BrandLogo } from "./BrandLogo";
import { useLanguage } from "../context/LanguageContext";

export interface TransferReceiptData {
    referenceNumber: string;
    transferId?: string;
    transactionId?: string;
    date: string | Date;
    transferType?: string; // "INTERNAL" | "EXTERNAL"
    
    // Sender / Source Details
    sourceAccountNumber: string;
    sourceAccountType?: string;
    sourceClientName?: string;
    sourceBranch?: string;
    
    // Beneficiary / Destination Details
    destAccountNumber: string;
    destAccountType?: string;
    destClientName?: string;
    destBranch?: string;
    
    // Amounts
    amount: number;
    fee?: number;
    currency: string;
    
    // Metadata
    narration?: string;
    status?: string;
    operatorName?: string;
    institutionName?: string;
    institutionCode?: string;
    institutionLogo?: string;
}

interface TransferReceiptModalProps {
    isOpen: boolean;
    onClose: () => void;
    receipt: TransferReceiptData | null;
}

export const TransferReceiptModal: React.FC<TransferReceiptModalProps> = ({
    isOpen,
    onClose,
    receipt,
}) => {
    const { t } = useLanguage();
    const receiptRef = useRef<HTMLDivElement>(null);

    if (!isOpen || !receipt) return null;

    const principal = Number(receipt.amount) || 0;
    const fee = Number(receipt.fee) || 0;
    const totalDebited = principal + fee;
    const curr = receipt.currency || "RWF";
    const receiptStatus = receipt.status || "COMPLETED";
    const statusClass = receiptStatus === "COMPLETED"
        ? "bg-emerald-100 text-emerald-800 border-emerald-200"
        : receiptStatus === "PENDING_APPROVAL"
            ? "bg-amber-100 text-amber-800 border-amber-200"
            : receiptStatus === "FAILED"
                ? "bg-rose-100 text-rose-800 border-rose-200"
                : "bg-paper-3 text-ink-2 border-rule";
    const formattedDate = new Date(receipt.date || new Date()).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });

    const handlePrint = () => {
        window.print();
    };

    const handleCopyRef = () => {
        if (receipt.referenceNumber) {
            navigator.clipboard.writeText(receipt.referenceNumber);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={receiptStatus === "PENDING_APPROVAL" ? t("Transfer Submitted for Approval") : t("Official Transfer Receipt")}
            className="max-w-xl"
        >
            <div className="space-y-4">
                {/* Visual Printable Receipt Slip */}
                <div
                    ref={receiptRef}
                    className="printable-receipt space-y-4 mx-auto p-5 bg-paper-2 border border-rule rounded-xl font-sans text-xs text-ink shadow-sm print:m-0 print:p-0 print:border-none print:shadow-none print:w-full print:max-w-none"
                >
                    {/* Header */}
                    <div className="text-center pb-3 border-b border-dashed border-rule-2">
                        {receipt.institutionLogo ? (
                            <div className="flex justify-center mb-1.5">
                                <BrandLogo
                                    src={receipt.institutionLogo}
                                    alt={receipt.institutionName || "Institution Logo"}
                                    className="max-h-12 max-w-[150px] object-contain"
                                    removeBackground
                                />
                            </div>
                        ) : (
                            <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 text-xl font-bold mb-1 shadow-inner">
                                
                            </div>
                        )}
                        <h3 className="font-extrabold text-base tracking-wide text-ink ">
                            {receipt.institutionName || "DOEZ CORE BANKING"}
                        </h3>
                        <p className="text-[10px] text-muted font-mono ">
                            {t("ELECTRONIC FUNDS TRANSFER ADVICE & RECEIPT")}</p>
                        <div className="mt-1 flex items-center justify-center gap-2">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusClass}`}>
                                ● {receiptStatus}
                            </span>
                            <span className="text-[10px] font-mono text-muted">
                                {formattedDate}
                            </span>
                        </div>
                    </div>

                    {/* Transaction Reference & Identifier Box */}
                    <div className="bg-paper-3/80 p-2.5 rounded-lg border border-rule/80 font-mono text-[11px] space-y-1">
                        <div className="flex justify-between items-center">
                            <span className="text-muted font-medium">{t("Transfer Reference:")}</span>
                            <span className="font-bold text-slate-950 flex items-center gap-1.5">
                                <span>{receipt.referenceNumber}</span>
                                <button
                                    type="button"
                                    onClick={handleCopyRef}
                                    title={t("Copy reference")}
                                    className="no-print text-muted hover:text-accent text-[10px] transition"
                                >
                                    
                                </button>
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-muted font-medium">{t("Channel / Operation:")}</span>
                            <span className="text-ink font-semibold ">
                                {receipt.transferType === "EXTERNAL" ? "Interbank External Transfer" : "Account-to-Account Transfer"}
                            </span>
                        </div>
                        {receipt.transactionId && (
                            <div className="flex justify-between items-center text-[10px] text-muted">
                                <span>{t("Ledger Txn ID:")}</span>
                                <span className="text-ink-2 truncate max-w-[200px]">{receipt.transactionId}</span>
                            </div>
                        )}
                    </div>

                    {/* Account Flow Cards (Source -> Destination) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {/* Source / Debited Account */}
                        <div className="p-2.5 bg-rose-50/40 rounded-lg border border-rose-200/60 text-[11px] space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-bold text-rose-700  border-b border-rose-200/50 pb-1">
                                <span> {t("From (Sender)")}</span>
                                <span>{t("DEBIT")}</span>
                            </div>
                            <div>
                                <span className="text-muted text-[10px] block">{t("Account Number:")}</span>
                                <strong className="font-mono text-ink font-bold block text-xs">
                                    {receipt.sourceAccountNumber}
                                </strong>
                            </div>
                            {receipt.sourceClientName && (
                                <div>
                                    <span className="text-muted text-[10px] block">{t("Account Holder:")}</span>
                                    <span className="font-medium text-ink truncate block">
                                        {receipt.sourceClientName}
                                    </span>
                                </div>
                            )}
                            {receipt.sourceAccountType && (
                                <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-semibold bg-rose-100/70 text-rose-800">
                                    {receipt.sourceAccountType}
                                </span>
                            )}
                        </div>

                        {/* Destination / Credited Account */}
                        <div className="p-2.5 bg-emerald-50/40 rounded-lg border border-emerald-200/60 text-[11px] space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-bold text-emerald-700  border-b border-emerald-200/50 pb-1">
                                <span> {t("To (Beneficiary)")}</span>
                                <span>{t("CREDIT")}</span>
                            </div>
                            <div>
                                <span className="text-muted text-[10px] block">{t("Account Number:")}</span>
                                <strong className="font-mono text-ink font-bold block text-xs">
                                    {receipt.destAccountNumber}
                                </strong>
                            </div>
                            {receipt.destClientName && (
                                <div>
                                    <span className="text-muted text-[10px] block">{t("Beneficiary Name:")}</span>
                                    <span className="font-medium text-ink truncate block">
                                        {receipt.destClientName}
                                    </span>
                                </div>
                            )}
                            {receipt.destAccountType && (
                                <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-semibold bg-emerald-100/70 text-emerald-800">
                                    {receipt.destAccountType}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Financial Summary Breakdown (3-Column) */}
                    <div className="p-3 bg-paper-3 rounded-lg border border-rule-2/80 font-mono space-y-1.5">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div>
                                <span className="text-[9px] text-muted block  font-bold">
                                    {t("Transfer Amount")}</span>
                                <span className="font-extrabold text-ink text-sm">
                                    {principal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div>
                                <span className="text-[9px] text-amber-700 block  font-bold">
                                    {t("Transfer Fee")}</span>
                                <span className="font-bold text-amber-800">
                                    {fee > 0 ? `+${fee.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : t("0.00 (Free)")}
                                </span>
                            </div>
                            <div>
                                <span className="text-[9px] text-rose-700 block  font-bold">
                                    {t("Total Debit")}</span>
                                <span className="font-black text-rose-950 text-sm">
                                    {totalDebited.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>
                        <div className="text-center text-[10px] text-muted font-semibold border-t border-rule pt-1">
                            {t("Currency:")}<strong>{curr}</strong>
                        </div>
                    </div>

                    {/* Narration & Narrative */}
                    {receipt.narration && (
                        <div className="p-2 bg-paper-3/50 rounded border border-rule text-[11px]">
                            <span className="text-muted font-medium block text-[10px]">{t("Payment Narrative / Memo:")}</span>
                            <span className="text-ink-2 font-mono italic">{receipt.narration}</span>
                        </div>
                    )}

                    {/* Audit / Operator Info */}
                    <div className="flex justify-between items-center text-[10px] text-muted pt-1 border-t border-rule">
                        <span>{t("Authorized By:")}<strong>{receipt.operatorName || "System Cashier"}</strong></span>
                        <span className="font-mono">{receipt.institutionCode || "CBS-ONLINE"}</span>
                    </div>

                    {/* Signature Endorsements */}
                    <div className="pt-3 border-t border-dashed border-rule-2 text-[10px] text-ink-2 space-y-3">
                        <div className="grid grid-cols-2 gap-6 pt-1">
                            <div>
                                <div className="border-b border-slate-400 mb-1 h-7" />
                                <span className="block font-medium text-[9px]  tracking-wide text-ink-2">
                                    {t("Customer / Sender Signature")}</span>
                            </div>
                            <div className="text-right">
                                <div className="border-b border-slate-400 mb-1 h-7" />
                                <span className="block font-medium text-[9px]  tracking-wide text-ink-2">
                                    {t("Bank Teller / Officer Stamp & Sign")}</span>
                            </div>
                        </div>

                        <div className="text-center space-y-0.5 border-t border-rule pt-2">
                            <p className="text-[8px] text-muted font-mono ">
                                {t("*** OFFICIAL ELECTRONIC FUNDS TRANSFER RECEIPT ***")}</p>
                            <p className="text-[9px] text-muted italic">
                                {t("Thank you for banking with us. Retain this transaction voucher for your records.")}</p>
                        </div>
                    </div>
                </div>

                {/* Modal Footer Controls */}
                <div className="no-print flex items-center justify-between pt-2 border-t border-rule">
                    <Button variant="ghost" onClick={onClose}>
                        {t("Close")}</Button>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="secondary"
                            onClick={handleCopyRef}
                            className="text-xs"
                        >
                             {t("Copy Reference")}</Button>
                        <Button
                            variant="primary"
                            onClick={handlePrint}
                            className="font-bold shadow-md bg-accent hover:bg-accent-hover text-white flex items-center gap-1.5"
                        >
                            <span></span>
                            <span>{t("Print Receipt Slip")}</span>
                        </Button>
                    </div>
                </div>
            </div>
        </Modal>
    );
};
