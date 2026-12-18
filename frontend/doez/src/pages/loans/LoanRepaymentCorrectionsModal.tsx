import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../../api/loans";
import type { Loan, LoanRepaymentCorrectionCandidates } from "../../api/loans";
import { formatErrorMessage } from "../../api/client";
import { Button, Field, Input, Modal, Select, Spinner } from "../../components/ui";
import { useAuth } from "../../context";

interface LoanRepaymentCorrectionsModalProps {
    loan: Loan;
    canRequest: boolean;
    canApprove: boolean;
    onClose: () => void;
}

const money = (value: number | string) =>
    Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const LoanRepaymentCorrectionsModal: React.FC<LoanRepaymentCorrectionsModalProps> = ({
    loan,
    canRequest,
    canApprove,
    onClose,
}) => {
    const qc = useQueryClient();
    const { user } = useAuth();
    const [target, setTarget] = useState("");
    const [applyToLoan, setApplyToLoan] = useState(false);
    const [amount, setAmount] = useState("");
    const [reason, setReason] = useState("");
    const [message, setMessage] = useState("");

    const candidatesQuery = useQuery({
        queryKey: ["loan-repayment-correction-candidates", loan.id],
        queryFn: () => LoanAPI.getRepaymentCorrectionCandidates(loan.id),
    });
    const correctionsQuery = useQuery({
        queryKey: ["loan-repayment-corrections", loan.id],
        queryFn: () => LoanAPI.listRepaymentCorrections(loan.id),
    });

    const choices = useMemo(() => {
        const candidates = candidatesQuery.data as LoanRepaymentCorrectionCandidates | undefined;
        if (!candidates) return [];
        return [
            ...candidates.repayments.flatMap((repayment) => {
                if (repayment.orphaned) {
                    return [{
                        value: `orphan:${repayment.repayment_id}`,
                        label: `Failed loan-only posting · ${repayment.value_date} · ${money(repayment.remaining_amount)} ${repayment.currency_code} · reverse without account movement`,
                        remaining: Number(repayment.remaining_amount),
                    }];
                }
                return repayment.source_debit_candidates.map((transactionId) => ({
                    value: `repayment:${repayment.repayment_id}:${transactionId}`,
                    label: `Recorded repayment · ${repayment.value_date} · ${money(repayment.remaining_amount)} ${repayment.currency_code} · debit ${transactionId.slice(0, 8)}`,
                    remaining: Number(repayment.remaining_amount),
                }));
            }),
            ...candidates.unlinked_account_debits.map((debit) => ({
                value: `debit:${debit.transaction_id}`,
                label: `Unlinked debit · ${debit.value_date} · ${debit.account_number} · ${money(debit.remaining_amount)} ${debit.currency_code} · ${debit.transaction_id.slice(0, 8)}`,
                remaining: Number(debit.remaining_amount),
            })),
        ];
    }, [candidatesQuery.data]);

    const selectedChoice = choices.find((choice) => choice.value === target);
    const refresh = async () => {
        await Promise.all([
            qc.invalidateQueries({ queryKey: ["loan-repayment-correction-candidates", loan.id] }),
            qc.invalidateQueries({ queryKey: ["loan-repayment-corrections", loan.id] }),
            qc.invalidateQueries({ queryKey: ["loans-list"] }),
            qc.invalidateQueries({ queryKey: ["accounts-for-loans"] }),
            qc.invalidateQueries({ queryKey: ["accounts-all"] }),
            qc.invalidateQueries({ queryKey: ["gl-summary"] }),
            qc.invalidateQueries({ queryKey: ["gl-trial-balance"] }),
        ]);
    };

    const requestMutation = useMutation({
        mutationFn: () => {
            if (!target || !reason.trim()) throw new Error("Select a transaction and enter a reason.");
            const [type, repaymentId, transactionId] = target.split(":");
            const enteredAmount = amount.trim() ? Number(amount) : undefined;
            if (enteredAmount !== undefined && (!Number.isFinite(enteredAmount) || enteredAmount <= 0)) {
                throw new Error("Correction amount must be greater than zero.");
            }
            if (enteredAmount !== undefined && selectedChoice && enteredAmount > selectedChoice.remaining) {
                throw new Error("Correction amount cannot exceed the remaining amount.");
            }
            return LoanAPI.requestRepaymentCorrection(loan.id, {
                ...(type === "orphan"
                    ? { repayment_id: repaymentId, reverse_orphan_repayment: true }
                    : type === "repayment"
                        ? { repayment_id: repaymentId, account_transaction_id: transactionId }
                        : { account_transaction_id: repaymentId }),
                ...(type === "debit" ? { apply_to_loan: applyToLoan } : {}),
                ...(enteredAmount !== undefined ? { amount: enteredAmount } : {}),
                reason: reason.trim(),
            });
        },
        onSuccess: async () => {
            setTarget("");
            setApplyToLoan(false);
            setAmount("");
            setReason("");
            setMessage("Correction submitted for supervisor approval.");
            await refresh();
        },
        onError: (error) => setMessage(formatErrorMessage(error)),
    });

    const approveMutation = useMutation({
        mutationFn: (correctionId: string) => LoanAPI.approveRepaymentCorrection(loan.id, correctionId),
        onSuccess: async () => {
            setMessage("Correction approved and posted.");
            await refresh();
        },
        onError: (error) => setMessage(formatErrorMessage(error)),
    });

    const rejectMutation = useMutation({
        mutationFn: ({ correctionId, rejectReason }: { correctionId: string; rejectReason: string }) =>
            LoanAPI.rejectRepaymentCorrection(loan.id, correctionId, rejectReason),
        onSuccess: async () => {
            setMessage("Correction request rejected.");
            await refresh();
        },
        onError: (error) => setMessage(formatErrorMessage(error)),
    });

    const corrections = correctionsQuery.data || [];
    const isLoading = candidatesQuery.isLoading || correctionsQuery.isLoading;
    const loadError = candidatesQuery.error || correctionsQuery.error;

    return (
        <Modal open title={`Repayment corrections — ${loan.loan_number}`} onClose={onClose}>
            <div className="space-y-5">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                    Corrections are not posted immediately. A different supervisor must approve them. Reversing a failed loan-only posting restores the loan schedule without debiting or crediting the current account.
                </div>

                {canRequest && (
                    <form
                        className="space-y-3 rounded-xl border border-rule p-4"
                        onSubmit={(event) => {
                            event.preventDefault();
                            requestMutation.mutate();
                        }}
                    >
                        <h3 className="text-sm font-bold text-ink">Request correction</h3>
                        <Field label="Repayment or unlinked debit">
                            <Select
                                value={target}
                                onChange={(event) => {
                                    setTarget(event.target.value);
                                    if (!event.target.value.startsWith("debit:")) setApplyToLoan(false);
                                }}
                                required
                            >
                                <option value="">Select a posted item</option>
                                {choices.map((choice) => (
                                    <option key={choice.value} value={choice.value}>
                                        {choice.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        {target.startsWith("debit:") && (
                            <Field label="Correction action">
                                <Select
                                    value={applyToLoan ? "APPLY" : "REFUND"}
                                    onChange={(event) => setApplyToLoan(event.target.value === "APPLY")}
                                >
                                    <option value="REFUND">Refund debit to account</option>
                                    <option value="APPLY">Apply existing debit to this loan</option>
                                </Select>
                            </Field>
                        )}
                        {target.startsWith("orphan:") && (
                            <p className="text-xs text-amber-800">
                                This reverses the failed loan-side allocation only. No account debit or refund will be created.
                            </p>
                        )}
                        <Field label="Amount (leave blank to correct the remaining full amount)">
                            <Input
                                type="number"
                                min="0.0001"
                                step="0.0001"
                                max={selectedChoice?.remaining}
                                value={amount}
                                onChange={(event) => setAmount(event.target.value)}
                                placeholder={selectedChoice ? money(selectedChoice.remaining) : ""}
                                disabled={target.startsWith("orphan:")}
                            />
                        </Field>
                        <Field label="Reason">
                            <Input
                                value={reason}
                                onChange={(event) => setReason(event.target.value)}
                                minLength={5}
                                maxLength={1000}
                                required
                                placeholder="Explain the error or overcharge"
                            />
                        </Field>
                        <Button
                            type="submit"
                            disabled={requestMutation.isPending || !choices.length}
                        >
                            {requestMutation.isPending ? "Submitting..." : "Submit for approval"}
                        </Button>
                    </form>
                )}

                <section className="space-y-2">
                    <h3 className="text-sm font-bold text-ink">Correction requests</h3>
                    {isLoading ? (
                        <Spinner />
                    ) : loadError ? (
                        <p className="text-sm text-red-600">{formatErrorMessage(loadError)}</p>
                    ) : corrections.length === 0 ? (
                        <p className="text-sm text-muted">No correction requests for this loan.</p>
                    ) : (
                        <div className="max-h-72 space-y-2 overflow-y-auto">
                            {corrections.map((correction) => (
                                <div key={correction.id} className="rounded-lg border border-rule p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <p className="text-sm font-semibold text-ink">
                                                {correction.reason.startsWith("[LOAN_ONLY_REVERSAL] ")
                                                    ? "Failed loan-only repayment reversal"
                                                    : correction.correction_type_code === "REPAYMENT"
                                                    ? correction.repayment_id
                                                        ? "Repayment reversal / refund"
                                                        : "Unlinked debit applied to loan"
                                                    : "Unlinked account debit refund"}
                                                {" · "}{money(correction.amount)} {correction.currency_code}
                                            </p>
                                            <p className="text-xs text-muted">
                                                {correction.status_code.replace(/_/g, " ")} · {new Date(correction.requested_at).toLocaleString()}
                                            </p>
                                        </div>
                                        {canApprove && ["PENDING_APPROVAL", "PROCESSING"].includes(correction.status_code) && (
                                            <div className="flex gap-2">
                                                <Button
                                                    size="sm"
                                                    disabled={correction.requested_by === user?.id || approveMutation.isPending}
                                                    onClick={() => approveMutation.mutate(correction.id)}
                                                >
                                                    {correction.status_code === "PROCESSING" ? "Retry approval" : "Approve"}
                                                </Button>
                                                {correction.status_code === "PENDING_APPROVAL" && (
                                                    <Button
                                                        size="sm"
                                                        variant="danger"
                                                        onClick={() => {
                                                            const rejectReason = window.prompt("Reason for rejection");
                                                            if (rejectReason?.trim()) {
                                                                rejectMutation.mutate({
                                                                    correctionId: correction.id,
                                                                    rejectReason: rejectReason.trim(),
                                                                });
                                                            }
                                                        }}
                                                    >
                                                        Reject
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <p className="mt-1 text-xs text-muted">
                                        {correction.reason.replace("[LOAN_ONLY_REVERSAL] ", "")}
                                    </p>
                                    {correction.last_error && (
                                        <p className="mt-1 text-xs text-red-600">{correction.last_error}</p>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {message && <p className="text-sm text-ink">{message}</p>}
                <div className="flex justify-end border-t border-rule pt-3">
                    <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
                </div>
            </div>
        </Modal>
    );
};
