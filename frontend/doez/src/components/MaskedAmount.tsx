import React from "react";
import { useBalancePrivacy } from "../context/BalancePrivacyContext";
import { useLanguage } from "../context/LanguageContext";

interface MaskedAmountProps {
    value?: number | string | null;
    amount?: number | string | null;
    currency?: string;
    decimals?: number;
    className?: string;
    currencyClassName?: string;
    prefix?: string;
    hideCurrencyWhenMasked?: boolean;
}

export const MaskedAmount: React.FC<MaskedAmountProps> = ({
    value,
    amount,
    currency,
    decimals = 2,
    className = "",
    currencyClassName = "",
    prefix = "",
    hideCurrencyWhenMasked = false,
}) => {
    const { isMasked, formatBalance } = useBalancePrivacy();
    const { t } = useLanguage();
    const resolvedValue = value !== undefined ? value : amount;

    if (isMasked) {
        return (
            <span
                className={`inline-flex items-center gap-1 font-mono  text-muted select-none ${className}`}
                title={t("Balance masked for privacy (Press Alt+M to reveal)")}
            >
                {prefix && <span>{prefix}</span>}
                <span className="font-sans text-xs tracking-tight">••••••</span>
                {currency && !hideCurrencyWhenMasked && (
                    <span className={`text-[10px] font-sans font-semibold text-muted tracking-normal ${currencyClassName}`}>
                        {currency}
                    </span>
                )}
            </span>
        );
    }

    const formatted = formatBalance(resolvedValue, undefined, { decimals });

    return (
        <span className={`inline-flex items-baseline gap-1 font-mono ${className}`}>
            {prefix && <span>{prefix}</span>}
            <span>{formatted}</span>
            {currency && (
                <span className={`text-[10px] font-sans font-semibold ${currencyClassName}`}>
                    {currency}
                </span>
            )}
        </span>
    );
};

export default MaskedAmount;
