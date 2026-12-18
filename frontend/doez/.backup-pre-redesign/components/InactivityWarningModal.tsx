import React, { useEffect } from "react";

interface InactivityWarningModalProps {
    isOpen: boolean;
    secondsRemaining: number;
    totalWarningSeconds?: number;
    onStayLoggedIn: () => void;
    onLogout: () => void;
}

export const InactivityWarningModal: React.FC<InactivityWarningModalProps> = ({
    isOpen,
    secondsRemaining,
    totalWarningSeconds = 60,
    onStayLoggedIn,
    onLogout,
}) => {
    // Handle keyboard shortcuts (Enter or Space to stay logged in, Escape to stay logged in)
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
                e.preventDefault();
                onStayLoggedIn();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, onStayLoggedIn]);

    if (!isOpen) return null;

    const progressPct = Math.max(0, Math.min(100, (secondsRemaining / totalWarningSeconds) * 100));
    const isUrgent = secondsRemaining <= 15;

    return (
        <div
            className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="inactivity-modal-title"
            aria-describedby="inactivity-modal-desc"
        >
            <div className="relative w-full max-w-md bg-slate-900 border border-amber-500/30 rounded-3xl p-6 sm:p-7 shadow-2xl shadow-amber-950/40 text-slate-100 overflow-hidden animate-scale-up">
                {/* Ambient Top Glow */}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-1.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
                <div className="absolute -top-16 -right-16 w-36 h-36 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />

                {/* Header Icon + Badge */}
                <div className="flex items-center justify-between mb-4">
                    <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-2xl shadow-inner">
                        <span className={isUrgent ? "animate-bounce" : "animate-pulse"}>⏳</span>
                    </div>
                    <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase border ${
                            isUrgent
                                ? "bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse"
                                : "bg-amber-500/10 text-amber-300 border-amber-500/30"
                        }`}
                    >
                        <span
                            className={`w-2 h-2 rounded-full ${
                                isUrgent ? "bg-rose-400" : "bg-amber-400"
                            } animate-ping`}
                        />
                        Session Idle
                    </span>
                </div>

                {/* Title & Description */}
                <h3 id="inactivity-modal-title" className="text-lg font-bold text-white tracking-tight">
                    Session Inactivity Warning
                </h3>
                <p id="inactivity-modal-desc" className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                    You have been inactive. In accordance with banking security protocols, your token will expire and
                    you will be automatically signed out in:
                </p>

                {/* Big Countdown Box */}
                <div className="my-5 p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-center relative overflow-hidden">
                    <div className="flex items-baseline justify-center gap-1.5">
                        <span
                            className={`text-4xl sm:text-5xl font-mono font-extrabold tracking-tight ${
                                isUrgent ? "text-rose-400" : "text-amber-400"
                            }`}
                        >
                            {secondsRemaining}
                        </span>
                        <span className="text-xs text-slate-400 font-medium uppercase tracking-wider">
                            seconds
                        </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full bg-slate-800 h-1.5 rounded-full mt-3 overflow-hidden">
                        <div
                            className={`h-full transition-all duration-1000 ease-linear rounded-full ${
                                isUrgent ? "bg-rose-500" : "bg-gradient-to-r from-amber-500 to-amber-300"
                            }`}
                            style={{ width: `${progressPct}%` }}
                        />
                    </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col-reverse sm:flex-row items-center gap-2.5 mt-5">
                    <button
                        type="button"
                        onClick={onLogout}
                        className="w-full sm:w-1/3 py-2.5 px-3 rounded-xl bg-slate-800/80 hover:bg-rose-950/60 hover:text-rose-200 hover:border-rose-700/50 border border-slate-700 text-xs font-semibold text-slate-300 transition cursor-pointer text-center"
                    >
                        Sign Out
                    </button>
                    <button
                        type="button"
                        onClick={onStayLoggedIn}
                        autoFocus
                        className="w-full sm:w-2/3 py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-500 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white text-xs font-bold shadow-lg shadow-indigo-900/40 border border-indigo-400/30 transition transform hover:-translate-y-0.5 active:translate-y-0 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                        <span>🛡️</span>
                        <span>Stay Logged In</span>
                    </button>
                </div>

                <p className="text-[10px] text-slate-500 text-center mt-3">
                    Tip: Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">Enter</kbd> or move mouse to continue
                </p>
            </div>
        </div>
    );
};
