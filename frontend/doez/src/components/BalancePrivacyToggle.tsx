import React from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { useBalancePrivacy } from "../context/BalancePrivacyContext";
import { useLanguage } from "../context/LanguageContext";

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
    const { t } = useLanguage();

    if (variant === "icon") {
        return (
            <button
                type="button"
                onClick={toggleMasking}
                aria-label={t(isMasked ? "Show sensitive balances" : "Hide sensitive balances")}
                title={
                    isMasked
                        ? t("Privacy mode on: balances are masked (Alt+M to show)")
                        : t("Privacy mode off: click to mask sensitive balances (Alt+M)")
                }
                className={`p-2 rounded-lg transition-colors duration-150 cursor-pointer flex items-center justify-center focus-visible:outline-2 focus-visible:outline-focus ${
                    isMasked
                        ? "bg-amber-500/15 text-warning border border-amber-500/30 hover:bg-amber-500/20"
                        : "bg-paper-3 text-ink-2 hover:bg-paper-2 hover:text-ink border border-rule"
                } ${className}`}
            >
                {isMasked ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
        );
    }

    if (variant === "minimal") {
        return (
            <button
                type="button"
                onClick={toggleMasking}
                title={t(isMasked ? "Click to reveal balance (Alt+M)" : "Click to hide balance (Alt+M)")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors duration-150 ${
                    isMasked
                        ? "bg-amber-500/15 text-warning border border-amber-500/30"
                        : "bg-paper-3 text-ink-2 hover:bg-paper-2 border border-rule"
                } ${className}`}
            >
                {isMasked ? <Lock className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showLabel && <span>{t(isMasked ? "Masked" : "Visible")}</span>}
            </button>
        );
    }

    return (
        <button
            type="button"
            onClick={toggleMasking}
            title={
                isMasked
                    ? t("Privacy mode on: sensitive figures and balances are hidden (Alt+M)")
                    : t("Privacy mode off: click to mask balances on screen (Alt+M)")
            }
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-focus ${
                isMasked
                    ? "bg-amber-500/10 text-warning border-amber-500/30 hover:bg-amber-500/15"
                    : "bg-paper-2 text-ink-2 border-rule hover:bg-paper-3 hover:text-ink"
            } ${className}`}
        >
            {isMasked ? <EyeOff className="w-3.5 h-3.5 shrink-0" /> : <Eye className="w-3.5 h-3.5 shrink-0" />}
            {showLabel && (
                <span className="flex items-center gap-1.5">
                    <span className="font-semibold">{t(isMasked ? "Balances Hidden" : "Balances Visible")}</span>
                    <span
                        className={`text-xs px-1.5 py-0.5 rounded font-mono ${
                            isMasked ? "bg-amber-500/20 text-warning" : "bg-paper-3 text-muted"
                        }`}
                    >
                        {t(isMasked ? "On" : "Alt+M")}
                    </span>
                </span>
            )}
        </button>
    );
};
