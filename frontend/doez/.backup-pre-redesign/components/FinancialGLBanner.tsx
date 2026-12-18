import React from "react";
import { Link } from "react-router-dom";
import { usePermissions } from "../hooks/usePermissions";

interface FinancialGLBannerProps {
    actionContext?: string;
    className?: string;
}

export const FinancialGLBanner: React.FC<FinancialGLBannerProps> = ({
    actionContext = "performing financial transactions (deposits, withdrawals, transfers, cashier sessions, or postings)",
    className = "",
}) => {
    const { hasFinancialGLAccount, isAdmin, user } = usePermissions();

    if (hasFinancialGLAccount) {
        return null;
    }

    return (
        <div
            className={`p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-rose-500/10 to-amber-500/10 border border-amber-300 text-amber-950 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 ${className}`}
        >
            <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold text-xl flex-shrink-0 shadow-xs">
                    ⚠️
                </div>
                <div>
                    <div className="font-extrabold text-sm flex items-center gap-2 text-slate-900">
                        <span>Financial Operations Disabled</span>
                        <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
                            No Linked Chart of Accounts
                        </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                        Your user account <strong className="text-slate-800">@{user?.username}</strong> is not related to any <strong>Chart of Accounts (GL) Operating Ledger</strong>. 
                        You cannot perform {actionContext} until a GL account is assigned to your profile.
                    </p>
                </div>
            </div>

            {isAdmin ? (
                <Link
                    to="/users"
                    className="px-3.5 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-xs transition flex-shrink-0 flex items-center gap-1.5"
                >
                    <span>👥 Manage Staff & Assign GL</span>
                    <span>→</span>
                </Link>
            ) : (
                <div className="text-[11px] font-semibold text-amber-800 bg-amber-100/80 px-3 py-1.5 rounded-xl border border-amber-200 flex-shrink-0">
                    Contact Bank Admin to link GL Ledger
                </div>
            )}
        </div>
    );
};
