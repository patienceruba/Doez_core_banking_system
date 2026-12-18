import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { LoanAPI } from "../../api/loans";
import type { CollateralTypeSetting } from "../../api/loans";
import { Button, Card, Field, Input, Modal, Select, Spinner, Badge } from "../../components/ui";
import { COLLATERAL_TYPE_OPTIONS, getCollateralTypeLabel } from "../../constants/cbsLookups";
import { formatErrorMessage } from "../../api/client";

interface CollateralSettingsTabProps {
    institutionId: string;
    isAdmin?: boolean;
}

export const CollateralSettingsTab: React.FC<CollateralSettingsTabProps> = ({
    institutionId,
}) => {
    const qc = useQueryClient();
    const [editingSetting, setEditingSetting] = useState<CollateralTypeSetting | null>(null);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [actionMessage, setActionMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

    // Form state for add/edit
    const [formData, setFormData] = useState({
        collateral_type_code: "",
        haircut_percentage: 20,
        max_ltv_percentage: 80,
        valuation_validity_months: 24,
        is_insurance_mandatory: true,
        is_lien_mandatory: true,
        depreciation_rate_annual: 0,
        description: "",
    });

    // Query collateral settings
    const {
        data: settings = [],
        isLoading,
        error,
        refetch,
    } = useQuery({
        queryKey: ["collateral-settings", institutionId],
        queryFn: () => LoanAPI.getCollateralSettings(institutionId),
        enabled: !!institutionId,
    });

    // Mutations
    const updateMutation = useMutation({
        mutationFn: ({ id, payload }: { id: string; payload: Partial<CollateralTypeSetting> }) =>
            LoanAPI.updateCollateralSetting(id, payload),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collateral-settings", institutionId] });
            setEditingSetting(null);
            setActionMessage({ type: "success", text: "Collateral preferences updated successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const createMutation = useMutation({
        mutationFn: (payload: Partial<CollateralTypeSetting>) =>
            LoanAPI.createCollateralSetting({ ...payload, institution_id: institutionId }),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collateral-settings", institutionId] });
            setIsAddModalOpen(false);
            setActionMessage({ type: "success", text: "New collateral setting added successfully!" });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const resetMutation = useMutation({
        mutationFn: () => LoanAPI.resetCollateralSettings(institutionId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["collateral-settings", institutionId] });
            setActionMessage({
                type: "success",
                text: "Collateral settings reset to central bank & regulatory defaults!",
            });
            setTimeout(() => setActionMessage(null), 4000);
        },
        onError: (err) => {
            setActionMessage({ type: "error", text: formatErrorMessage(err) });
        },
    });

    const handleOpenEdit = (setting: CollateralTypeSetting) => {
        setEditingSetting(setting);
        setFormData({
            collateral_type_code: setting.collateral_type_code,
            haircut_percentage: Number(setting.haircut_percentage),
            max_ltv_percentage: Number(setting.max_ltv_percentage),
            valuation_validity_months: Number(setting.valuation_validity_months),
            is_insurance_mandatory: Boolean(setting.is_insurance_mandatory),
            is_lien_mandatory: Boolean(setting.is_lien_mandatory),
            depreciation_rate_annual: Number(setting.depreciation_rate_annual || 0),
            description: setting.description || "",
        });
    };

    const handleOpenAdd = () => {
        setFormData({
            collateral_type_code: COLLATERAL_TYPE_OPTIONS[0]?.code || "IMA2",
            haircut_percentage: 25,
            max_ltv_percentage: 75,
            valuation_validity_months: 24,
            is_insurance_mandatory: true,
            is_lien_mandatory: true,
            depreciation_rate_annual: 0,
            description: "",
        });
        setIsAddModalOpen(true);
    };

    const handleSaveEdit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingSetting) return;
        updateMutation.mutate({
            id: editingSetting.id,
            payload: {
                haircut_percentage: formData.haircut_percentage,
                max_ltv_percentage: formData.max_ltv_percentage,
                valuation_validity_months: formData.valuation_validity_months,
                is_insurance_mandatory: formData.is_insurance_mandatory,
                is_lien_mandatory: formData.is_lien_mandatory,
                depreciation_rate_annual: formData.depreciation_rate_annual,
                description: formData.description,
            },
        });
    };

    const handleSaveAdd = (e: React.FormEvent) => {
        e.preventDefault();
        createMutation.mutate(formData);
    };

    return (
        <div className="space-y-6">
            {/* Header info bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 to-indigo-950 p-6 rounded-2xl text-white shadow-lg">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <span className="text-xl">🛡️</span>
                        <h2 className="text-lg font-bold tracking-tight">Collateral Valuation & Haircut Preferences</h2>
                    </div>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                        Configure institutional haircuts, maximum Loan-to-Value (LTV) limits, appraisal validity horizons, 
                        and security registration rules in compliance with Central Bank prudential lending regulations and IFRS 9 ECL models.
                    </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    <Button
                        variant="secondary"
                        onClick={() => {
                            if (window.confirm("Reset all collateral parameters to regulatory standards (Central Bank BNR guidelines)?")) {
                                resetMutation.mutate();
                            }
                        }}
                        disabled={resetMutation.isPending}
                        className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs py-2"
                    >
                        {resetMutation.isPending ? "Resetting..." : "↺ Reset to Regulatory Standards"}
                    </Button>
                    <Button
                        onClick={handleOpenAdd}
                        className="bg-emerald-500 hover:bg-emerald-600 text-white text-xs py-2 font-semibold shadow-md"
                    >
                        + Add Collateral Rule
                    </Button>
                </div>
            </div>

            {actionMessage && (
                <div
                    className={`p-4 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                        actionMessage.type === "success"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                    }`}
                >
                    <span>{actionMessage.type === "success" ? "✓" : "⚠️"}</span>
                    <span>{actionMessage.text}</span>
                </div>
            )}

            {/* Settings Table Card */}
            <Card className="overflow-hidden border border-slate-200 shadow-sm rounded-xl">
                {isLoading ? (
                    <div className="p-12 text-center">
                        <Spinner label="Loading collateral preferences..." />
                    </div>
                ) : error ? (
                    <div className="p-8 text-center text-rose-600">
                        <p className="text-sm font-semibold">Failed to load collateral settings</p>
                        <p className="text-xs text-slate-500 mt-1">{formatErrorMessage(error)}</p>
                        <Button variant="secondary" onClick={() => refetch()} className="mt-3 text-xs">
                            Retry
                        </Button>
                    </div>
                ) : settings.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                        <div className="text-3xl text-slate-400">🛡️</div>
                        <p className="text-sm font-bold text-slate-700">No Collateral Rules Configured</p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                            No rules have been established for this institution yet. You can initialize with standard central bank guidelines.
                        </p>
                        <Button
                            onClick={() => resetMutation.mutate()}
                            disabled={resetMutation.isPending}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                        >
                            Initialize Standard Rules
                        </Button>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider">
                                    <th className="p-3.5">Collateral Type</th>
                                    <th className="p-3.5 text-center">Regulatory Haircut</th>
                                    <th className="p-3.5 text-center">Max LTV %</th>
                                    <th className="p-3.5 text-center">Appraisal Validity</th>
                                    <th className="p-3.5 text-center">Annual Depr.</th>
                                    <th className="p-3.5 text-center">Mandatory Insurance</th>
                                    <th className="p-3.5 text-center">Mandatory Lien</th>
                                    <th className="p-3.5 text-center">Status</th>
                                    <th className="p-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {settings.map((item) => (
                                    <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                                        <td className="p-3.5">
                                            <div className="flex items-center gap-2.5">
                                                <span className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center font-mono font-bold text-indigo-700 text-xs">
                                                    {item.collateral_type_code}
                                                </span>
                                                <div>
                                                    <p className="font-bold text-slate-900">
                                                        {getCollateralTypeLabel(item.collateral_type_code)}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500">
                                                        {item.description || "Regulatory approved security type"}
                                                    </p>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                {Number(item.haircut_percentage).toFixed(1)}%
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <span className="font-semibold text-slate-800">
                                                {Number(item.max_ltv_percentage).toFixed(1)}%
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-center text-slate-700">
                                            <span className="font-medium">{item.valuation_validity_months} months</span>
                                        </td>
                                        <td className="p-3.5 text-center text-slate-600">
                                            {Number(item.depreciation_rate_annual) > 0 ? (
                                                <span className="text-rose-600 font-medium">{Number(item.depreciation_rate_annual).toFixed(1)}%/yr</span>
                                            ) : (
                                                <span className="text-slate-400">—</span>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            {item.is_insurance_mandatory ? (
                                                <Badge color="green">Required</Badge>
                                            ) : (
                                                <Badge color="gray">Optional</Badge>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            {item.is_lien_mandatory ? (
                                                <Badge color="blue">Mandatory</Badge>
                                            ) : (
                                                <Badge color="gray">Optional</Badge>
                                            )}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <Badge color={item.is_active ? "green" : "gray"}>
                                                {item.is_active ? "ACTIVE" : "INACTIVE"}
                                            </Badge>
                                        </td>
                                        <td className="p-3.5 text-right">
                                            <Button
                                                variant="secondary"
                                                size="sm"
                                                onClick={() => handleOpenEdit(item)}
                                                className="text-xs py-1 px-3"
                                            >
                                                Edit Rules
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {/* Edit Modal */}
            {editingSetting && (
                <Modal
                    isOpen={!!editingSetting}
                    onClose={() => setEditingSetting(null)}
                    title={`Edit Preferences: ${getCollateralTypeLabel(editingSetting.collateral_type_code)} (${editingSetting.collateral_type_code})`}
                >
                    <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Field label="Standard Haircut (%)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="0"
                                    max="100"
                                    value={formData.haircut_percentage}
                                    onChange={(e) => setFormData({ ...formData, haircut_percentage: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                                <span className="text-[10px] text-slate-500">Discount percentage applied to market value for FSV computation</span>
                            </Field>

                            <Field label="Maximum Loan-to-Value (LTV) %">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="100"
                                    value={formData.max_ltv_percentage}
                                    onChange={(e) => setFormData({ ...formData, max_ltv_percentage: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                                <span className="text-[10px] text-slate-500">Maximum permitted loan proportion against forced sale value</span>
                            </Field>

                            <Field label="Valuation Validity (Months)">
                                <Input
                                    type="number"
                                    min="1"
                                    max="120"
                                    value={formData.valuation_validity_months}
                                    onChange={(e) => setFormData({ ...formData, valuation_validity_months: parseInt(e.target.value) || 12 })}
                                    required
                                />
                                <span className="text-[10px] text-slate-500">Frequency after which fresh professional appraisal is mandatory</span>
                            </Field>

                            <Field label="Annual Depreciation Rate (%)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="0"
                                    max="100"
                                    value={formData.depreciation_rate_annual}
                                    onChange={(e) => setFormData({ ...formData, depreciation_rate_annual: parseFloat(e.target.value) || 0 })}
                                />
                                <span className="text-[10px] text-slate-500">Default annual value erosion (vehicles/machinery)</span>
                            </Field>
                        </div>

                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={formData.is_insurance_mandatory}
                                    onChange={(e) => setFormData({ ...formData, is_insurance_mandatory: e.target.checked })}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                />
                                <div>
                                    <span className="font-semibold text-slate-800">Mandatory Comprehensive Insurance</span>
                                    <p className="text-[11px] text-slate-500">Requires active valid insurance policy assigned to institution</p>
                                </div>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={formData.is_lien_mandatory}
                                    onChange={(e) => setFormData({ ...formData, is_lien_mandatory: e.target.checked })}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                />
                                <div>
                                    <span className="font-semibold text-slate-800">Mandatory Official Lien / Mortgage Registration</span>
                                    <p className="text-[11px] text-slate-500">Must be officially recorded with land registry / RDB / national registrar</p>
                                </div>
                            </label>
                        </div>

                        <Field label="Policy Notes / Operational Description">
                            <Input
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                placeholder="e.g. Applicable to titled residential developments in urban jurisdictions"
                            />
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setEditingSetting(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={updateMutation.isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                                {updateMutation.isPending ? "Saving..." : "Save Preferences"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}

            {/* Add Custom Type Modal */}
            {isAddModalOpen && (
                <Modal
                    isOpen={isAddModalOpen}
                    onClose={() => setIsAddModalOpen(false)}
                    title="Add Custom Collateral Policy Rule"
                >
                    <form onSubmit={handleSaveAdd} className="space-y-4 text-xs">
                        <Field label="Collateral Type">
                            <Select
                                value={formData.collateral_type_code}
                                onChange={(e) => setFormData({ ...formData, collateral_type_code: e.target.value })}
                                required
                            >
                                {COLLATERAL_TYPE_OPTIONS.map((opt) => (
                                    <option key={opt.code} value={opt.code}>
                                        {opt.label} ({opt.code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Field label="Standard Haircut (%)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="0"
                                    max="100"
                                    value={formData.haircut_percentage}
                                    onChange={(e) => setFormData({ ...formData, haircut_percentage: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                            </Field>

                            <Field label="Maximum LTV (%)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="100"
                                    value={formData.max_ltv_percentage}
                                    onChange={(e) => setFormData({ ...formData, max_ltv_percentage: parseFloat(e.target.value) || 0 })}
                                    required
                                />
                            </Field>

                            <Field label="Valuation Validity (Months)">
                                <Input
                                    type="number"
                                    min="1"
                                    max="120"
                                    value={formData.valuation_validity_months}
                                    onChange={(e) => setFormData({ ...formData, valuation_validity_months: parseInt(e.target.value) || 12 })}
                                    required
                                />
                            </Field>

                            <Field label="Annual Depreciation Rate (%)">
                                <Input
                                    type="number"
                                    step="0.1"
                                    min="0"
                                    max="100"
                                    value={formData.depreciation_rate_annual}
                                    onChange={(e) => setFormData({ ...formData, depreciation_rate_annual: parseFloat(e.target.value) || 0 })}
                                />
                            </Field>
                        </div>

                        <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={formData.is_insurance_mandatory}
                                    onChange={(e) => setFormData({ ...formData, is_insurance_mandatory: e.target.checked })}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                />
                                <span className="font-semibold text-slate-800">Mandatory Insurance</span>
                            </label>

                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={formData.is_lien_mandatory}
                                    onChange={(e) => setFormData({ ...formData, is_lien_mandatory: e.target.checked })}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                                />
                                <span className="font-semibold text-slate-800">Mandatory Lien / Mortgage Registration</span>
                            </label>
                        </div>

                        <Field label="Description">
                            <Input
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                placeholder="Rule notes or regulatory rationale..."
                            />
                        </Field>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-200">
                            <Button variant="secondary" type="button" onClick={() => setIsAddModalOpen(false)}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={createMutation.isPending} className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                                {createMutation.isPending ? "Creating..." : "Create Rule"}
                            </Button>
                        </div>
                    </form>
                </Modal>
            )}
        </div>
    );
};
