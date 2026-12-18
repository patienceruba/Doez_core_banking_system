import React from "react";
import { useBalancePrivacy } from "../context/BalancePrivacyContext";

interface BalancePrivacyToggleProps {
    variant?: "pill" | "icon" | "minimal";
    className?: string;
    showLabel?: boolean;
}

export const BalancePrivacyToggle: React.FC<BalancePrivacyToggleProps> = ({
    variant = "pill",
    className = "",
    showLabel = true,
}) => {
    const { isMasked, toggleMasking } = useBalancePrivacy();

    if (variant === "icon") {
        return (
            <button
                type="button"
                onClick={toggleMasking}
                title={
                    isMasked
                        ? "Privacy Mode ON: Balances are masked (Press Alt+M to show)"
                        : "Privacy Mode OFF: Click to mask sensitive balances (Press Alt+M)"
                }
                className={`p-2 rounded-xl transition-all duration-200 cursor-pointer flex items-center justify-center ${
                    isMasked
                        ? "bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 border border-amber-500/30"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 border border-slate-200"
                } ${className}`}
            >
                <span className="text-base select-none leading-none">{isMasked ? "🙈" : "👁️"}</span>
            </button>
        );
    }

    if (variant === "minimal") {
        return (
            <button
                type="button"
                onClick={toggleMasking}
                title={isMasked ? "Click to reveal balance (Alt+M)" : "Click to hide balance (Alt+M)"}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    isMasked
                        ? "bg-amber-100 text-amber-800 border border-amber-300"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
                } ${className}`}
            >
                <span>{isMasked ? "🔒" : "👁️"}</span>
                {showLabel && <span>{isMasked ? "Masked" : "Visible"}</span>}
            </button>
        );
    }

    // Default: "pill" variant for header / navigation
    return (
        <button
            type="button"
            onClick={toggleMasking}
            title={
                isMasked
                    ? "Privacy Mode ON: Sensitive figures and balances are hidden (Alt+M)"
                    : "Privacy Mode OFF: Click to mask balances on screen (Alt+M)"
            }
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all duration-200 cursor-pointer group shadow-xs select-none ${
                isMasked
                    ? "bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100 hover:border-amber-400"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-slate-900"
            } ${className}`}
        >
            <span className="text-sm select-none group-hover:scale-110 transition-transform">
                {isMasked ? "🙈" : "👁️"}
            </span>
            {showLabel && (
                <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold">
                        {isMasked ? "Balances Hidden" : "Balances Visible"}
                    </span>
                    <span
                        className={`text-[9px] px-1.5 py-0.2 rounded font-mono uppercase tracking-wider font-bold ${
                            isMasked
                                ? "bg-amber-200 text-amber-900"
                                : "bg-slate-100 text-slate-500"
                        }`}
                    >
                        {isMasked ? "Privacy ON" : "Alt+M"}
                    </span>
                </div>
            )}
        </button>
    );
};
