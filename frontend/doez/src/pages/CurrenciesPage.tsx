import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CurrencyAPI } from "../api/currencies";
import { usePermissions } from "../hooks/usePermissions";
import { Badge, Button, Card, Empty, Field, Input, Modal, Spinner } from "../components/ui";
import type { Currency } from "../api/types";
import { useLanguage } from "../context/LanguageContext";

const empty = { code: "", name: "", symbol: "", decimal_places: 2, is_active: true };

export const CurrenciesPage: React.FC = () => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const { hasPermission, isAdmin } = usePermissions();
    const canCreateCurrency = isAdmin || hasPermission("CURRENCY_CURRENCY_CREATE");
    const canSyncRates = isAdmin || hasPermission("CURRENCY_EXCHANGERATE_UPDATE") || hasPermission("CURRENCY_CURRENCY_UPDATE");

    const [open, setOpen] = useState(false);
    const [form, setForm] = useState<Partial<Currency>>(empty);
    const [error, setError] = useState<string | null>(null);

    const [syncMsg, setSyncMsg] = useState<string | null>(null);

    const { data, isLoading, isError, error: queryError, refetch } = useQuery({
        queryKey: ["currencies"],
        queryFn: () => CurrencyAPI.list(),
    });

    const syncMut = useMutation({
        mutationFn: () => CurrencyAPI.syncLiveRates("USD"),
        onSuccess: (res: any) => {
            qc.invalidateQueries({ queryKey: ["currencies"] });
            setSyncMsg(`Market Rates Synced (${res.synced_pairs_count || 0} pairs updated)`);
            setTimeout(() => setSyncMsg(null), 4000);
        },
        onError: (err: any) => {
            setSyncMsg(`Sync failed: ${err.message}`);
        }
    });

    const mut = useMutation({
        mutationFn: CurrencyAPI.create,
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["currencies"] });
            setOpen(false); setForm(empty); setError(null);
        },
        onError: (e: any) => setError(e.message),
    });

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-2xl font-semibold">{t("Currencies & FX Rates")}</h2>
                    <p className="text-sm text-muted">{t("ISO 4217 currencies, denominations and real-time ExchangeRate-API feeds")}</p>
                </div>
                <div className="flex items-center gap-2">
                    {canSyncRates && (
                        <Button
                            variant="secondary"
                            onClick={() => syncMut.mutate()}
                            disabled={syncMut.isPending}
                            className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-300 text-xs font-semibold"
                        >
                            {syncMut.isPending ? "Syncing Rates..." : "Sync Live Market Rates"}
                        </Button>
                    )}
                    {canCreateCurrency && (
                        <Button onClick={() => setOpen(true)}>{t("+ New Currency")}</Button>
                    )}
                </div>
            </div>

            {syncMsg && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-success text-xs flex items-center justify-between">
                    <span className="font-semibold">{syncMsg}</span>
                    <button
                        type="button"
                        onClick={() => setSyncMsg(null)}
                        className="text-success hover:underline font-medium cursor-pointer"
                    >
                        {t("Dismiss")}</button>
                </div>
            )}

            <Card>
                {isLoading ? (
                    <Spinner />
                ) : isError ? (
                    <div className="p-8 text-center space-y-3">
                        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 text-amber-600 text-xl font-bold">!</div>
                        <p className="text-sm text-ink-2 font-medium">
                            {(queryError as any)?.message?.includes("401") || (queryError as any)?.message?.includes("Not authenticated")
                                ? "Authentication Required: Please log in from the sidebar using your CBS credentials."
                                : (queryError as any)?.message || "Failed to load currencies"}
                        </p>
                        <Button size="sm" variant="ghost" onClick={() => refetch()}>{t("Retry")}</Button>
                    </div>
                ) : !data?.length ? (
                    <Empty message={t("No currencies found")} />
                ) : (
                    <table className="w-full text-sm">
                        <thead className="text-left text-xs  text-muted border-b">
                            <tr>
                                <th className="px-4 py-3">{t("Code")}</th>
                                <th className="px-4 py-3">{t("Name")}</th>
                                <th className="px-4 py-3">{t("Symbol")}</th>
                                <th className="px-4 py-3">{t("Decimals")}</th>
                                <th className="px-4 py-3">{t("Status")}</th>
                                <th className="px-4 py-3"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((c) => (
                                <tr key={c.id} className="border-b last:border-0 hover:bg-paper-3">
                                    <td className="px-4 py-3 font-mono font-medium">{c.code}</td>
                                    <td className="px-4 py-3">{c.name}</td>
                                    <td className="px-4 py-3">{c.symbol ?? "—"}</td>
                                    <td className="px-4 py-3">{c.decimal_places}</td>
                                    <td className="px-4 py-3">
                                        <Badge color={c.is_active ? "green" : "gray"}>{c.is_active ? t("ACTIVE") : t("INACTIVE")}</Badge>
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        <Link to={`/currencies/${c.code}`} className="text-accent hover:underline">{t("Open")}</Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </Card>

            <Modal open={open} title={t("Create Currency")} onClose={() => setOpen(false)}>
                <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label={t("Code *")}><Input value={form.code ?? ""} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></Field>
                        <Field label={t("Symbol")}><Input value={form.symbol ?? ""} onChange={(e) => setForm({ ...form, symbol: e.target.value })} /></Field>
                    </div>
                    <Field label={t("Name *")}><Input value={form.name ?? ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                    <Field label={t("Decimal Places")}>
                        <Input type="number" min={0} max={4} value={form.decimal_places ?? 2}
                            onChange={(e) => setForm({ ...form, decimal_places: Number(e.target.value) })} />
                    </Field>
                    {error && <p className="text-sm text-red-600">{error}</p>}
                    <div className="flex justify-end gap-2 pt-2">
                        <Button variant="ghost" onClick={() => setOpen(false)}>{t("Cancel")}</Button>
                        <Button onClick={() => mut.mutate(form)} disabled={!form.code || !form.name}>{t("Save")}</Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};