import React, { useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CurrencyAPI } from "../api/currencies";
import { Badge, Button, Card, Empty, Field, Input, Modal, Spinner, Select } from "../components/ui";

type Tab = "denominations" | "rates";

export const CurrencyDetailPage: React.FC = () => {
    const { code = "" } = useParams();
    const [tab, setTab] = useState<Tab>("denominations");

    const { data: currency, isLoading } = useQuery({
        queryKey: ["currency", code],
        queryFn: () => CurrencyAPI.get(code),
        enabled: !!code,
    });

    if (isLoading || !currency) {
        return (
            <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto flex items-center justify-center min-h-[300px]">
                <Spinner />
            </div>
        );
    }

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-4">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-semibold">{currency.code} — {currency.name}</h2>
                    <p className="text-sm text-slate-500">
                        Symbol: {currency.symbol ?? "—"} · Decimals: {currency.decimal_places}
                    </p>
                </div>
                <Badge color={currency.is_active ? "green" : "gray"}>
                    {currency.is_active ? "ACTIVE" : "INACTIVE"}
                </Badge>
            </div>

            <div className="flex gap-1 border-b">
                {(["denominations", "rates"] as Tab[]).map((t) => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={`px-4 py-2 text-sm capitalize border-b-2 -mb-px ${tab === t ? "border-indigo-600 text-indigo-600 font-medium" : "border-transparent text-slate-600 hover:text-slate-900"
                            }`}
                    >
                        {t}
                    </button>
                ))}
            </div>

            {tab === "denominations" && <DenominationsTab code={currency.code} />}
            {tab === "rates" && <RatesTab defaultBase={currency.code} />}
        </div>
    );
};

const DenominationsTab: React.FC<{ code: string }> = ({ code }) => {
    const qc = useQueryClient();
    const { data } = useQuery({
        queryKey: ["denominations", code],
        queryFn: () => CurrencyAPI.listDenominations(code),
    });
    const [open, setOpen] = useState(false);
    const [value, setValue] = useState("");
    const [type, setType] = useState("NOTES");

    const createMut = useMutation({
        mutationFn: () =>
            CurrencyAPI.createDenomination({ currency_code: code, denomination_value: value, type_code: type } as any),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["denominations", code] });
            setOpen(false); setValue("");
        },
    });

    const delMut = useMutation({
        mutationFn: CurrencyAPI.deleteDenomination,
        onSuccess: () => qc.invalidateQueries({ queryKey: ["denominations", code] }),
    });

    return (
        <Card className="p-5">
            <div className="flex justify-between items-center mb-3">
                <h4 className="font-medium">Denominations</h4>
                <Button size="sm" onClick={() => setOpen(true)}>+ Add</Button>
            </div>
            {!data?.length ? <Empty /> : (
                <table className="w-full text-sm">
                    <thead className="text-xs text-slate-500 uppercase border-b">
                        <tr>
                            <th className="text-left py-2">Value</th>
                            <th className="text-left py-2">Type</th>
                            <th className="py-2"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.map((d) => (
                            <tr key={d.id} className="border-b last:border-0">
                                <td className="py-2 font-mono">{d.denomination_value}</td>
                                <td className="py-2"><Badge color={d.type_code === "NOTES" ? "blue" : "gray"}>{d.type_code}</Badge></td>
                                <td className="py-2 text-right">
                                    <Button size="sm" variant="danger" onClick={() => delMut.mutate(d.id)}>Delete</Button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <Modal open={open} title="New Denomination" onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <Field label="Value"><Input type="number" step="0.01" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
                    <Field label="Type">
                        <Select value={type} onChange={(e) => setType(e.target.value)}>
                            <option value="NOTES">NOTES</option>
                            <option value="COINS">COINS</option>
                        </Select>
                    </Field>
                </div>
                <div className="flex justify-end gap-2 mt-4">
                    <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                    <Button onClick={() => createMut.mutate()} disabled={!value}>Save</Button>
                </div>
            </Modal>
        </Card>
    );
};

const RatesTab: React.FC<{ defaultBase: string }> = ({ defaultBase }) => {
    const qc = useQueryClient();
    const [base, setBase] = useState(defaultBase);
    const [target, setTarget] = useState("USD");
    const [rate, setRate] = useState("");
    const [historyId, setHistoryId] = useState<string | null>(null);

    const rateQ = useQuery({
        queryKey: ["rate", base, target],
        queryFn: () => CurrencyAPI.getRate(base, target),
        enabled: !!base && !!target && base !== target,
        retry: false,
    });

    const historyQ = useQuery({
        queryKey: ["rate-history", historyId],
        queryFn: () => CurrencyAPI.getRateHistory(historyId!),
        enabled: !!historyId,
    });

    const mut = useMutation({
        mutationFn: () => CurrencyAPI.setRate({ base_currency_code: base, target_currency_code: target, rate }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["rate", base, target] });
            setRate("");
        },
    });

    return (
        <Card className="p-5 space-y-4">
            <h4 className="font-medium">Set Exchange Rate</h4>
            <div className="grid grid-cols-4 gap-3 items-end">
                <Field label="Base"><Input value={base} onChange={(e) => setBase(e.target.value.toUpperCase())} /></Field>
                <Field label="Target"><Input value={target} onChange={(e) => setTarget(e.target.value.toUpperCase())} /></Field>
                <Field label="Rate"><Input type="number" step="0.00000001" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
                <Button onClick={() => mut.mutate()} disabled={!rate || base === target}>Save</Button>
            </div>
            {mut.error && <p className="text-sm text-red-600">{(mut.error as any).message}</p>}

            <div className="border-t pt-4">
                <h5 className="font-medium mb-2 text-sm">Current Rate</h5>
                {rateQ.isLoading ? <Spinner /> : rateQ.error ? (
                    <p className="text-sm text-slate-500">No rate found for {base} → {target}</p>
                ) : rateQ.data ? (
                    <div className="flex items-center gap-4 text-sm">
                        <div>
                            <span className="font-mono text-lg font-semibold">{rateQ.data.rate}</span>
                            <span className="text-slate-500 ml-2">({base} → {target})</span>
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => setHistoryId(rateQ.data!.id)}>History</Button>
                    </div>
                ) : null}
            </div>

            {historyId && (
                <div className="border-t pt-4">
                    <div className="flex justify-between items-center mb-2">
                        <h5 className="font-medium text-sm">Rate History</h5>
                        <Button size="sm" variant="ghost" onClick={() => setHistoryId(null)}>Close</Button>
                    </div>
                    {historyQ.isLoading ? <Spinner /> : !historyQ.data?.length ? <Empty /> : (
                        <table className="w-full text-sm">
                            <thead className="text-xs text-slate-500 uppercase border-b">
                                <tr><th className="text-left py-2">Rate</th><th className="text-left py-2">Recorded</th></tr>
                            </thead>
                            <tbody>
                                {historyQ.data.map((h) => (
                                    <tr key={h.id} className="border-b last:border-0">
                                        <td className="py-2 font-mono">{h.rate}</td>
                                        <td className="py-2 text-slate-600">{new Date(h.recorded_at).toLocaleString()}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
        </Card>
    );
};