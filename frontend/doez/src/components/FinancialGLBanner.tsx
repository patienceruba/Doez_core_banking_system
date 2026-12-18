import React from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Users } from "lucide-react";
import { usePermissions } from "../hooks/usePermissions";
import { useLanguage } from "../context/LanguageContext";

interface FinancialGLBannerProps {
    actionContext?: string;
    className?: string;
}

export const FinancialGLBanner: React.FC<FinancialGLBannerProps> = ({
    actionContext = "performing financial transactions (deposits, withdrawals, transfers, cashier sessions, or postings)",
    className = "",
}) => {
    const { hasFinancialGLAccount, isAdmin, user } = usePermissions();
    const { t } = useLanguage();

    if (hasFinancialGLAccount) {
        return null;
    }

    return (
        <div
            className={`p-4 rounded-card bg-amber-500/10 border border-amber-500/30 text-ink flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 ${className}`}
        >
            <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-warning border border-amber-500/30 flex items-center justify-center flex-shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                    <div className="font-semibold text-sm flex flex-wrap items-center gap-2 text-ink">
                        <span>{t("Financial Operations Disabled")}</span>
                        <span className="text-xs font-medium bg-amber-500/15 text-warning px-2 py-0.5 rounded-md border border-amber-500/30">
                            {t("No Linked Chart of Accounts")}
                        </span>
                    </div>
                    <p className="text-xs text-ink-2 mt-1">
                        {t("Your user account")} <strong className="text-ink">@{user?.username}</strong> {t("is not linked to a")}{" "}
                        <strong>{t("Chart of Accounts (GL) Operating Ledger")}</strong>. {t("You cannot perform")} {t(actionContext)} {t("until a GL account is assigned to your profile.")}
                    </p>
                </div>
            </div>

            {isAdmin ? (
                <Link
                    to="/users"
                    className="px-3.5 py-2 text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-ink rounded-lg transition-colors flex-shrink-0 inline-flex items-center gap-1.5"
                >
                    <Users className="w-3.5 h-3.5" />
                    <span>{t("Manage Staff & Assign GL")}</span>
                </Link>
            ) : (
                <div className="text-xs font-medium text-warning bg-amber-500/10 px-3 py-1.5 rounded-lg border border-amber-500/25 flex-shrink-0">
                    {t("Contact Bank Admin to link GL Ledger")}
                </div>
            )}
        </div>
    );
};
