import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { formatErrorMessage } from "../api/client";
import { useLanguage } from "./LanguageContext";

export type ToastType = "success" | "error" | "warning" | "info";

export interface ToastItem {
    id: string;
    type: ToastType;
    title: string;
    message?: string;
    duration?: number;
    createdAt: number;
}

export interface ToastContextType {
    show: (type: ToastType, title: string, message?: string | any, duration?: number) => void;
    success: (title: string, message?: string, duration?: number) => void;
    error: (title: string, message?: string | any, duration?: number) => void;
    warning: (title: string, message?: string, duration?: number) => void;
    info: (title: string, message?: string, duration?: number) => void;
    remove: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// Global static reference for calling toast from outside React component tree
let globalToastHandler: ((type: ToastType, title: string, message?: string | any, duration?: number) => void) | null = null;

export const toast = {
    show: (type: ToastType, title: string, message?: string | any, duration?: number) => {
        if (globalToastHandler) {
            globalToastHandler(type, title, message, duration);
        } else {
            console.log(`[Toast ${type.toUpperCase()}] ${title}:`, message);
        }
    },
    success: (title: string, message?: string, duration?: number) => {
        toast.show("success", title, message, duration);
    },
    error: (title: string, message?: string | any, duration?: number) => {
        toast.show("error", title, message, duration);
    },
    warning: (title: string, message?: string, duration?: number) => {
        toast.show("warning", title, message, duration);
    },
    info: (title: string, message?: string, duration?: number) => {
        toast.show("info", title, message, duration);
    },
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [toasts, setToasts] = useState<ToastItem[]>([]);

    const remove = useCallback((id: string) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const show = useCallback((type: ToastType, title: string, message?: string | any, duration?: number) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        let resolvedMessage = message;

        if (type === "error" && message && typeof message === "object") {
            resolvedMessage = formatErrorMessage(message);
        } else if (typeof message === "string") {
            resolvedMessage = message;
        }

        // Default durations: 4s for success/info, 6s for warning, 8s for errors so user can read message
        const defaultDuration = type === "error" ? 8000 : type === "warning" ? 6000 : 4500;
        const finalDuration = duration ?? defaultDuration;

        const newToast: ToastItem = {
            id,
            type,
            title,
            message: resolvedMessage || undefined,
            duration: finalDuration,
            createdAt: Date.now(),
        };

        setToasts((prev) => [newToast, ...prev.slice(0, 4)]); // Keep max 5 visible toasts
    }, []);

    const success = useCallback((title: string, message?: string, duration?: number) => {
        show("success", title, message, duration);
    }, [show]);

    const error = useCallback((title: string, message?: string | any, duration?: number) => {
        show("error", title, message, duration);
    }, [show]);

    const warning = useCallback((title: string, message?: string, duration?: number) => {
        show("warning", title, message, duration);
    }, [show]);

    const info = useCallback((title: string, message?: string, duration?: number) => {
        show("info", title, message, duration);
    }, [show]);

    useEffect(() => {
        globalToastHandler = show;
        return () => {
            globalToastHandler = null;
        };
    }, [show]);

    return (
        <ToastContext.Provider value={{ show, success, error, warning, info, remove }}>
            {children}
            <ToastContainer toasts={toasts} onRemove={remove} />
        </ToastContext.Provider>
    );
};

export const useToast = (): ToastContextType => {
    const ctx = useContext(ToastContext);
    if (!ctx) {
        return {
            show: toast.show,
            success: toast.success,
            error: toast.error,
            warning: toast.warning,
            info: toast.info,
            remove: () => {},
        };
    }
    return ctx;
};

// ── Toast Container & Animated Card ──
const ToastContainer: React.FC<{ toasts: ToastItem[]; onRemove: (id: string) => void }> = ({ toasts, onRemove }) => {
    const { t } = useLanguage();
    return (
        <aside
            aria-live="polite"
            aria-atomic="false"
            aria-label={t("Notifications")}
            className="fixed top-4 right-4 z-[99999] flex flex-col gap-2.5 max-w-md w-full pointer-events-none p-2 sm:p-0"
        >
            <AnimatePresence mode="popLayout">
                {toasts.map((t) => (
                    <ToastCard key={t.id} toast={t} onClose={() => onRemove(t.id)} />
                ))}
            </AnimatePresence>
        </aside>
    );
};

const ToastCard: React.FC<{ toast: ToastItem; onClose: () => void }> = ({ toast, onClose }) => {
    const { t } = useLanguage();
    const [isHovered, setIsHovered] = useState(false);
    const duration = toast.duration || 5000;
    const timerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        if (isHovered) {
            if (timerRef.current) clearTimeout(timerRef.current);
            return;
        }

        timerRef.current = setTimeout(() => {
            onClose();
        }, duration);

        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, [isHovered, duration, onClose]);

    const config = {
        success: {
            bg: "bg-emerald-950/95 border-emerald-500/40 text-emerald-50 shadow-emerald-950/50",
            iconBg: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40",
            progressBar: "bg-emerald-500",
            icon: "",
            label: "Success",
        },
        error: {
            bg: "bg-rose-950/95 border-rose-500/40 text-rose-50 shadow-rose-950/50",
            iconBg: "bg-rose-500/20 text-rose-400 border border-rose-500/40",
            progressBar: "bg-rose-500",
            icon: "",
            label: "Error",
        },
        warning: {
            bg: "bg-amber-950/95 border-amber-500/40 text-amber-50 shadow-amber-950/50",
            iconBg: "bg-amber-500/20 text-amber-400 border border-amber-500/40",
            progressBar: "bg-amber-500",
            icon: "",
            label: "Warning",
        },
        info: {
            bg: "bg-slate-900/95 border-accent/40 text-slate-50 shadow-slate-950/50",
            iconBg: "bg-indigo-500/20 text-indigo-400 border border-accent/40",
            progressBar: "bg-indigo-500",
            icon: "ℹ",
            label: "Notice",
        },
    }[toast.type];

    return (
        <motion.div
            layout
            initial={{ opacity: 0, y: -20, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 450, damping: 30 }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            className={`pointer-events-auto relative overflow-hidden rounded-2xl border p-4 shadow-2xl backdrop-blur-md ${config.bg}`}
        >
            <div className="flex items-start gap-3">
                <span
                    className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 select-none ${config.iconBg}`}
                >
                    {config.icon}
                </span>

                <div className="flex-1 min-w-0 pr-2">
                    <div className="flex items-center gap-2">
                        <h4 className="font-bold text-sm tracking-tight leading-tight">{t(toast.title)}</h4>
                    </div>

                    {toast.message && (
                        <p className="mt-1 text-xs opacity-90 leading-relaxed font-normal whitespace-pre-wrap break-words">
                            {t(toast.message)}
                        </p>
                    )}
                </div>

                <button
                    type="button"
                    onClick={onClose}
                    className="shrink-0 p-1 text-xs opacity-60 hover:opacity-100 hover:bg-paper-2/10 rounded-lg transition"
                    title={t("Dismiss")}
                >
                    
                </button>
            </div>

            {/* Timed progress bar */}
            {!isHovered && (
                <motion.div
                    initial={{ width: "100%" }}
                    animate={{ width: "0%" }}
                    transition={{ duration: duration / 1000, ease: "linear" }}
                    className={`absolute bottom-0 left-0 h-0.5 opacity-80 ${config.progressBar}`}
                />
            )}
        </motion.div>
    );
};
