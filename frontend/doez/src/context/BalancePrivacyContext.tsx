import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

export interface BalancePrivacyContextType {
    isMasked: boolean;
    toggleMasking: () => void;
    setMasked: (val: boolean) => void;
    formatBalance: (
        val?: number | string | null,
        currency?: string,
        options?: { decimals?: number; maskPlaceholder?: string; hideCurrencyWhenMasked?: boolean }
    ) => string;
}

const BalancePrivacyContext = createContext<BalancePrivacyContextType | undefined>(undefined);

const STORAGE_KEY = "doez_balance_masking_enabled";

export const BalancePrivacyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [isMasked, setIsMasked] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved === "true";
        } catch {
            return false;
        }
    });

    const setMasked = useCallback((val: boolean) => {
        setIsMasked(val);
        try {
            localStorage.setItem(STORAGE_KEY, String(val));
        } catch {
            // ignore localStorage errors
        }
    }, []);

    const toggleMasking = useCallback(() => {
        setMasked(!isMasked);
    }, [isMasked, setMasked]);

    // Global keyboard shortcut: Alt + M to quickly toggle balance masking
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.altKey && (e.key === "m" || e.key === "M" || e.key === "p" || e.key === "P")) {
                e.preventDefault();
                toggleMasking();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [toggleMasking]);

    const formatBalance = useCallback(
        (
            val?: number | string | null,
            currency?: string,
            options?: { decimals?: number; maskPlaceholder?: string; hideCurrencyWhenMasked?: boolean }
        ): string => {
            const maskPlaceholder = options?.maskPlaceholder ?? "••••••";
            const decimals = options?.decimals ?? 2;

            if (isMasked) {
                if (options?.hideCurrencyWhenMasked || !currency) {
                    return maskPlaceholder;
                }
                return `${maskPlaceholder} ${currency}`;
            }

            if (val === undefined || val === null || val === "") {
                const zeroStr = (0).toLocaleString(undefined, {
                    minimumFractionDigits: decimals,
                    maximumFractionDigits: decimals,
                });
                return currency ? `${zeroStr} ${currency}` : zeroStr;
            }

            const num = typeof val === "number" ? val : parseFloat(String(val).replace(/,/g, ""));
            if (isNaN(num)) {
                return currency ? `0.00 ${currency}` : "0.00";
            }

            const formatted = num.toLocaleString(undefined, {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
            });

            return currency ? `${formatted} ${currency}` : formatted;
        },
        [isMasked]
    );

    return (
        <BalancePrivacyContext.Provider
            value={{
                isMasked,
                toggleMasking,
                setMasked,
                formatBalance,
            }}
        >
            {children}
        </BalancePrivacyContext.Provider>
    );
};

export const useBalancePrivacy = (): BalancePrivacyContextType => {
    const context = useContext(BalancePrivacyContext);
    if (!context) {
        throw new Error("useBalancePrivacy must be used within a BalancePrivacyProvider");
    }
    return context;
};
