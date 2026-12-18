import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
    LicenseAuthorityAPI,
    LicensingAPI,
    LicenseAuthorityStorage,
    type LicenseVerifyResponse,
} from "../../api/licensing";
import { Button, Spinner } from "../ui";
import { CBS_MODULE_DEFINITIONS } from "./LicenseAuthorityStudio";

interface LicenseAuditPanelProps {
    initialToken?: string;
    onDeployToCbs?: (licenseToken: string) => void;
}

export const LicenseAuditPanel: React.FC<LicenseAuditPanelProps> = ({
    initialToken = "",
    onDeployToCbs,
}) => {
    const [tokenInput, setTokenInput] = useState<string>(initialToken);
    const [auditResult, setAuditResult] = useState<LicenseVerifyResponse | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    // Audit Mutation
    const auditMutation = useMutation({
        mutationFn: async (tokenToAudit: string) => {
            const trimmed = tokenToAudit.trim();
            if (!trimmed) throw new Error("Please enter or upload an armored license token.");

            try {
                // Try Authority Engine Port 8005 verifier first
                return await LicenseAuthorityAPI.verifyLicense(
                    trimmed,
                    LicenseAuthorityStorage.getAuthorityKey(),
                    LicenseAuthorityStorage.getEngineUrl()
                );
            } catch (authErr: any) {
                // Fallback to Core CBS Port 8000 validator
                try {
                    const fallback = await LicensingAPI.validateToken(trimmed);
                    return {
                        valid: fallback.valid ?? true,
                        is_expired: fallback.is_expired ?? false,
                        days_remaining: fallback.days_remaining ?? null,
                        signature: fallback.signature || "",
                        payload: fallback.payload || {},
                        algorithm: fallback.algorithm || ((fallback.signature?.length || 0) >= 80 ? "Ed25519" : "HMAC-SHA256"),
                    } as LicenseVerifyResponse;
                } catch {
                    throw authErr;
                }
            }
        },
        onSuccess: (data) => {
            setAuditResult(data);
            setErrorMessage(null);
        },
        onError: (err: any) => {
            setErrorMessage(err.message || "Failed to audit license package.");
            setAuditResult(null);
        },
    });

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            const content = (event.target?.result as string) || "";
            setTokenInput(content.trim());
            auditMutation.mutate(content.trim());
        };
        reader.readAsText(file);
    };

    const handleRunAudit = () => {
        if (!tokenInput.trim()) return;
        auditMutation.mutate(tokenInput.trim());
    };

    const handleClear = () => {
        setTokenInput("");
        setAuditResult(null);
        setErrorMessage(null);
    };

    return (
        <div className="space-y-6 max-w-5xl mx-auto">
            {/* Header / Description */}
            <div className="bg-[var(--panel)] rounded-2xl p-6 sm:p-7 border border-[var(--line)] shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-700 flex items-center justify-center text-xl font-bold text-white shadow-md">
                            🔍
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-white">
                                Cryptographic License Token Auditor & Inspector
                            </h2>
                            <p className="text-xs text-[var(--muted)]">
                                Decodes armored <strong>.lic</strong> packages and cryptographically audits Ed25519 asymmetric signatures against sovereign root authority keys.
                            </p>
                        </div>
                    </div>
                    <span className="text-[10px] font-mono px-2.5 py-1 rounded-md bg-blue-500/15 text-blue-300 border border-blue-500/30 self-start sm:self-auto">
                        Non-Repudiation Audit
                    </span>
                </div>

                {/* Dropzone & Text Area */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
                    {/* Left: Dropzone (4 cols) */}
                    <div className="md:col-span-5 border-2 border-dashed border-indigo-500/30 hover:border-indigo-400 rounded-2xl p-6 text-center cursor-pointer transition bg-[var(--panel-2)]/60 relative group flex flex-col items-center justify-center min-h-[160px]">
                        <input
                            type="file"
                            accept=".lic,.txt,.json"
                            onChange={handleFileUpload}
                            className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                        />
                        <span className="text-3xl block group-hover:scale-110 transition-transform mb-2">
                            📂
                        </span>
                        <p className="text-xs font-bold text-white">
                            Drag & Drop <strong>.lic</strong> Certificate
                        </p>
                        <p className="text-[11px] text-[var(--muted)] mt-0.5">
                            or click to browse local files
                        </p>
                    </div>

                    {/* Right: Text Input (7 cols) */}
                    <div className="md:col-span-7 flex flex-col justify-between space-y-3">
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-300 block">
                                Or Paste Armored Token Package:
                            </label>
                            <textarea
                                rows={4}
                                value={tokenInput}
                                onChange={(e) => setTokenInput(e.target.value)}
                                placeholder="Paste armored Base64 license token (eyJhbGciOiJITUFDLVNIQTI1NiI...)"
                                className="w-full p-3 font-mono text-xs bg-[var(--panel-2)] border border-[var(--line)] rounded-xl text-emerald-400 placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                            />
                        </div>

                        <div className="flex items-center justify-end gap-2.5">
                            {tokenInput && (
                                <button
                                    type="button"
                                    onClick={handleClear}
                                    className="px-3 py-1.5 rounded-xl text-xs text-[var(--muted)] hover:text-white transition"
                                >
                                    Clear
                                </button>
                            )}

                            <Button
                                type="button"
                                onClick={handleRunAudit}
                                loading={auditMutation.isPending}
                                disabled={!tokenInput.trim()}
                                className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs py-2 px-5 rounded-xl shadow-md shadow-indigo-600/25 flex items-center gap-1.5"
                            >
                                <span>🔍</span> Inspect & Audit Token
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Error Banner */}
                {errorMessage && (
                    <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2.5 animate-fadeIn">
                        <span className="text-base">⚠️</span>
                        <span>{errorMessage}</span>
                    </div>
                )}
            </div>

            {/* Audit Results View */}
            {auditResult && (
                <div className="bg-[var(--panel)] rounded-2xl p-6 sm:p-7 border border-[var(--line)] space-y-6 shadow-xs animate-fadeIn">
                    {/* Status Ribbon */}
                    <div
                        className={`p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                            auditResult.valid
                                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                                : "bg-rose-500/15 border-rose-500/30 text-rose-300"
                        }`}
                    >
                        <div className="flex items-center gap-3.5">
                            <span className="text-3xl">
                                {auditResult.valid ? "✓" : "✗"}
                            </span>
                            <div>
                                <h3 className="text-base font-extrabold tracking-tight">
                                    {auditResult.valid
                                        ? "Cryptographic Signature Verified Authentic"
                                        : "Invalid / Forged Cryptographic Signature"}
                                </h3>
                                <p className="text-xs opacity-90 mt-0.5">
                                    {auditResult.valid
                                        ? (auditResult.algorithm === "Ed25519"
                                            ? "Ed25519 asymmetric signature verified authentic against Sovereign Root Public Key."
                                            : "HMAC-SHA256 signature verified authentic against Legacy Master Sovereign Authority Seed.")
                                        : "Token integrity compromised or altered. Port 8000 nodes will reject this package."}
                                </p>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-auto font-mono text-xs">
                            <span className="px-3 py-1 rounded-full bg-black/30 font-bold border border-current">
                                {auditResult.algorithm || "HMAC-SHA256"}
                            </span>
                            {auditResult.is_expired ? (
                                <span className="px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/40">
                                    EXPIRED
                                </span>
                            ) : (
                                <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/40">
                                    {auditResult.days_remaining !== null
                                        ? `${auditResult.days_remaining} Days Remaining`
                                        : "Perpetual Lifetime"}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Claims Summary Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3.5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)]">
                            <span className="text-[10px] text-[var(--muted)] uppercase block font-bold">Licensed Entity</span>
                            <span className="font-bold text-white text-sm mt-0.5 block truncate">
                                {auditResult.payload.institution_name || auditResult.payload.issued_to || "—"}
                            </span>
                        </div>

                        <div className="p-3.5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)]">
                            <span className="text-[10px] text-[var(--muted)] uppercase block font-bold">Serial Number</span>
                            <span className="font-mono text-blue-300 text-xs mt-0.5 block truncate">
                                {auditResult.payload.serial_number || "—"}
                            </span>
                        </div>

                        <div className="p-3.5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)]">
                            <span className="text-[10px] text-[var(--muted)] uppercase block font-bold">Tier / Edition</span>
                            <span className="font-bold text-white text-xs mt-0.5 block">
                                {auditResult.payload.license_type} ({auditResult.payload.tier})
                            </span>
                        </div>

                        <div className="p-3.5 bg-[var(--panel-2)] rounded-xl border border-[var(--line)]">
                            <span className="text-[10px] text-[var(--muted)] uppercase block font-bold">Environment</span>
                            <span className="font-bold text-indigo-400 text-xs mt-0.5 block">
                                {auditResult.payload.environment}
                            </span>
                        </div>
                    </div>

                    {/* Hardware Node Lock Claim */}
                    {auditResult.payload.hardware_fingerprint && (
                        <div className="p-4 bg-[var(--panel-2)] rounded-xl border border-[var(--line)] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <span className="text-[10px] text-blue-300 uppercase font-bold block">
                                    Host Hardware Binding Signature
                                </span>
                                <span className="font-mono text-emerald-400 font-bold break-all block mt-0.5">
                                    {auditResult.payload.hardware_fingerprint}
                                </span>
                            </div>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                                Locked to Machine
                            </span>
                        </div>
                    )}

                    {/* Module Entitlements Breakdown */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                                Entitled Banking Modules ({auditResult.payload.enabled_modules?.length || 0} / 21)
                            </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {Object.entries(CBS_MODULE_DEFINITIONS).map(([code, def]) => {
                                const isEntitled = auditResult.payload.enabled_modules?.includes(code);
                                return (
                                    <div
                                        key={code}
                                        className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1.5 ${
                                            isEntitled
                                                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                                                : "bg-slate-800/40 border-slate-800 text-slate-500 opacity-40 line-through"
                                        }`}
                                    >
                                        <span>{def.icon}</span>
                                        <span className="font-bold">{def.name}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Raw Canonical Payload Inspector */}
                    <div className="space-y-2">
                        <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                            Decoded Claims Payload (JSON)
                        </span>
                        <pre className="p-4 bg-black/40 border border-[var(--line)] rounded-xl text-[11px] font-mono text-slate-300 overflow-x-auto max-h-56 leading-relaxed">
                            {JSON.stringify(auditResult.payload, null, 2)}
                        </pre>
                    </div>

                    {/* Deploy Action */}
                    {auditResult.valid && onDeployToCbs && (
                        <div className="pt-3 border-t border-[var(--line)] flex justify-end">
                            <Button
                                onClick={() => onDeployToCbs(tokenInput.trim())}
                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs py-2.5 px-6 rounded-xl shadow-md shadow-emerald-600/20 flex items-center gap-2"
                            >
                                <span>⚡</span> Deploy & Activate This Verified Token into CBS Node
                            </Button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
