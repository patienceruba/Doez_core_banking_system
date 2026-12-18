import React, { useRef } from "react";
import { Modal, Button, Badge } from "./ui";
import { BrandLogo } from "./BrandLogo";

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
    const receiptRef = useRef<HTMLDivElement>(null);

    if (!isOpen || !receipt) return null;

    const principal = Number(receipt.amount) || 0;
    const fee = Number(receipt.fee) || 0;
    const totalDebited = principal + fee;
    const curr = receipt.currency || "RWF";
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
            title="Official Transfer Receipt"
            className="max-w-xl"
        >
            <div className="space-y-4">
                {/* Visual Printable Receipt Slip */}
                <div
                    ref={receiptRef}
                    className="printable-receipt space-y-4 mx-auto p-5 bg-white border border-slate-200 rounded-xl font-sans text-xs text-slate-800 shadow-sm print:m-0 print:p-0 print:border-none print:shadow-none print:w-full print:max-w-none"
                >
                    {/* Header */}
                    <div className="text-center pb-3 border-b border-dashed border-slate-300">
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
                                💸
                            </div>
                        )}
                        <h3 className="font-extrabold text-base tracking-wide text-slate-900 uppercase">
                            {receipt.institutionName || "DOEZ CORE BANKING"}
                        </h3>
                        <p className="text-[10px] text-slate-500 font-mono tracking-widest uppercase">
                            ELECTRONIC FUNDS TRANSFER ADVICE & RECEIPT
                        </p>
                        <div className="mt-1 flex items-center justify-center gap-2">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase tracking-wider">
                                ● {receipt.status || "COMPLETED"}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400">
                                {formattedDate}
                            </span>
                        </div>
                    </div>

                    {/* Transaction Reference & Identifier Box */}
                    <div className="bg-slate-50/80 p-2.5 rounded-lg border border-slate-200/80 font-mono text-[11px] space-y-1">
                        <div className="flex justify-between items-center">
                            <span className="text-slate-500 font-medium">Transfer Reference:</span>
                            <span className="font-bold text-slate-950 flex items-center gap-1.5">
                                <span>{receipt.referenceNumber}</span>
                                <button
                                    type="button"
                                    onClick={handleCopyRef}
                                    title="Copy reference"
                                    className="no-print text-slate-400 hover:text-indigo-600 text-[10px] transition"
                                >
                                    📋
                                </button>
                            </span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span className="text-slate-500 font-medium">Channel / Operation:</span>
                            <span className="text-slate-800 font-semibold uppercase">
                                {receipt.transferType === "EXTERNAL" ? "Interbank External Transfer" : "Account-to-Account Transfer"}
                            </span>
                        </div>
                        {receipt.transactionId && (
                            <div className="flex justify-between items-center text-[10px] text-slate-500">
                                <span>Ledger Txn ID:</span>
                                <span className="text-slate-700 truncate max-w-[200px]">{receipt.transactionId}</span>
                            </div>
                        )}
                    </div>

                    {/* Account Flow Cards (Source -> Destination) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {/* Source / Debited Account */}
                        <div className="p-2.5 bg-rose-50/40 rounded-lg border border-rose-200/60 text-[11px] space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-bold text-rose-700 uppercase tracking-wider border-b border-rose-200/50 pb-1">
                                <span>📤 From (Sender)</span>
                                <span>DEBIT</span>
                            </div>
                            <div>
                                <span className="text-slate-500 text-[10px] block">Account Number:</span>
                                <strong className="font-mono text-slate-900 font-bold block text-xs">
                                    {receipt.sourceAccountNumber}
                                </strong>
                            </div>
                            {receipt.sourceClientName && (
                                <div>
                                    <span className="text-slate-500 text-[10px] block">Account Holder:</span>
                                    <span className="font-medium text-slate-800 truncate block">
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
                            <div className="flex items-center justify-between text-[10px] font-bold text-emerald-700 uppercase tracking-wider border-b border-emerald-200/50 pb-1">
                                <span>📥 To (Beneficiary)</span>
                                <span>CREDIT</span>
                            </div>
                            <div>
                                <span className="text-slate-500 text-[10px] block">Account Number:</span>
                                <strong className="font-mono text-slate-900 font-bold block text-xs">
                                    {receipt.destAccountNumber}
                                </strong>
                            </div>
                            {receipt.destClientName && (
                                <div>
                                    <span className="text-slate-500 text-[10px] block">Beneficiary Name:</span>
                                    <span className="font-medium text-slate-800 truncate block">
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
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-300/80 font-mono space-y-1.5">
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                            <div>
                                <span className="text-[9px] text-slate-500 block uppercase font-bold">
                                    Transfer Amount
                                </span>
                                <span className="font-extrabold text-slate-900 text-sm">
                                    {principal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div>
                                <span className="text-[9px] text-amber-700 block uppercase font-bold">
                                    Transfer Fee
                                </span>
                                <span className="font-bold text-amber-800">
                                    {fee > 0 ? `+${fee.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "0.00 (Free)"}
                                </span>
                            </div>
                            <div>
                                <span className="text-[9px] text-rose-700 block uppercase font-bold">
                                    Total Debit
                                </span>
                                <span className="font-black text-rose-950 text-sm">
                                    {totalDebited.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>
                        <div className="text-center text-[10px] text-slate-500 font-semibold border-t border-slate-200 pt-1">
                            Currency: <strong>{curr}</strong>
                        </div>
                    </div>

                    {/* Narration & Narrative */}
                    {receipt.narration && (
                        <div className="p-2 bg-slate-50/50 rounded border border-slate-100 text-[11px]">
                            <span className="text-slate-400 font-medium block text-[10px]">Payment Narrative / Memo:</span>
                            <span className="text-slate-700 font-mono italic">{receipt.narration}</span>
                        </div>
                    )}

                    {/* Audit / Operator Info */}
                    <div className="flex justify-between items-center text-[10px] text-slate-500 pt-1 border-t border-slate-100">
                        <span>Authorized By: <strong>{receipt.operatorName || "System Cashier"}</strong></span>
                        <span className="font-mono">{receipt.institutionCode || "CBS-ONLINE"}</span>
                    </div>

                    {/* Signature Endorsements */}
                    <div className="pt-3 border-t border-dashed border-slate-300 text-[10px] text-slate-600 space-y-3">
                        <div className="grid grid-cols-2 gap-6 pt-1">
                            <div>
                                <div className="border-b border-slate-400 mb-1 h-7" />
                                <span className="block font-medium text-[9px] uppercase tracking-wide text-slate-600">
                                    Customer / Sender Signature
                                </span>
                            </div>
                            <div className="text-right">
                                <div className="border-b border-slate-400 mb-1 h-7" />
                                <span className="block font-medium text-[9px] uppercase tracking-wide text-slate-600">
                                    Bank Teller / Officer Stamp & Sign
                                </span>
                            </div>
                        </div>

                        <div className="text-center space-y-0.5 border-t border-slate-200 pt-2">
                            <p className="text-[8px] text-slate-400 font-mono tracking-widest uppercase">
                                *** OFFICIAL ELECTRONIC FUNDS TRANSFER RECEIPT ***
                            </p>
                            <p className="text-[9px] text-slate-500 italic">
                                Thank you for banking with us. Retain this transaction voucher for your records.
                            </p>
                        </div>
                    </div>
                </div>

                {/* Modal Footer Controls */}
                <div className="no-print flex items-center justify-between pt-2 border-t border-slate-100">
                    <Button variant="ghost" onClick={onClose}>
                        Close
                    </Button>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="secondary"
                            onClick={handleCopyRef}
                            className="text-xs"
                        >
                            📋 Copy Reference
                        </Button>
                        <Button
                            variant="primary"
                            onClick={handlePrint}
                            className="font-bold shadow-md bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
                        >
                            <span>🖨️</span>
                            <span>Print Receipt Slip</span>
                        </Button>
                    </div>
                </div>
            </div>
        </Modal>
    );
};

