import React, { useState, useRef, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import type { Account, Client } from "../api/type";

export interface AccountSearchInputProps {
    value: string;
    onChange: (accountNumber: string, account?: Account | null) => void;
    accounts: Account[];
    clients?: Client[];
    clientMap?: Map<string, string>;
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    excludeAccountId?: string;
    filterAccountType?: string[];
    autoFocus?: boolean;
    className?: string;
    id?: string;
    name?: string;
}

export const AccountSearchInput: React.FC<AccountSearchInputProps> = ({
    value,
    onChange,
    accounts,
    clients = [],
    clientMap,
    placeholder = "Search by account number, client name, national ID, or client ID...",
    required = false,
    disabled = false,
    excludeAccountId,
    filterAccountType,
    autoFocus = false,
    className = "",
    id,
    name,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState<number>(-1);
    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Fast lookup map for client entities
    const clientEntityMap = useMemo(() => {
        const map = new Map<string, Client>();
        clients.forEach((c) => {
            if (c.id) map.set(c.id, c);
        });
        return map;
    }, [clients]);

    // Check if the current value already matches an exact account
    const exactMatchAccount = useMemo(() => {
        const q = value.trim().toLowerCase();
        if (!q) return null;
        return accounts.find((a) => a.account_number.toLowerCase() === q || a.id.toLowerCase() === q) || null;
    }, [accounts, value]);

    // Filter suggestions matching the typed query
    const suggestions = useMemo(() => {
        const query = value.trim().toLowerCase();
        if (!query) return [];

        return accounts
            .filter((acc) => {
                if (excludeAccountId && acc.id === excludeAccountId) return false;
                if (filterAccountType && filterAccountType.length > 0) {
                    const accType = (acc.account_type_code || "").toUpperCase();
                    if (!filterAccountType.includes(accType)) return false;
                }

                // 1. Match account number
                if (acc.account_number.toLowerCase().includes(query)) return true;

                // 2. Match client properties
                const client = acc.client_id ? clientEntityMap.get(acc.client_id) : null;
                if (client) {
                    const clientNum = (client.client_number || "").toLowerCase();
                    if (clientNum.includes(query)) return true;

                    const fullName = `${client.f_name || ""} ${client.l_name || ""}`.toLowerCase();
                    if (fullName.includes(query)) return true;

                    const nationalId = ((client as any).national_identity || (client as any).national_id || "").toLowerCase();
                    if (nationalId.includes(query)) return true;

                    const phone = ((client as any).phone || "").toLowerCase();
                    if (phone.includes(query)) return true;
                } else if (acc.client_id && clientMap) {
                    const displayName = (clientMap.get(acc.client_id) || "").toLowerCase();
                    if (displayName.includes(query)) return true;
                }

                return false;
            })
            .slice(0, 8); // Top 8 relevant matches
    }, [accounts, value, excludeAccountId, filterAccountType, clientEntityMap, clientMap]);

    // Close dropdown on click outside
    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const handleSelect = (account: Account) => {
        onChange(account.account_number, account);
        setIsOpen(false);
        setSelectedIndex(-1);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!isOpen || suggestions.length === 0) {
            if (e.key === "ArrowDown" && suggestions.length > 0) {
                setIsOpen(true);
                setSelectedIndex(0);
                e.preventDefault();
            }
            return;
        }

        if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
        } else if (e.key === "Enter") {
            if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
                e.preventDefault();
                handleSelect(suggestions[selectedIndex]);
            }
        } else if (e.key === "Escape") {
            setIsOpen(false);
            setSelectedIndex(-1);
        }
    };

    return (
        <div ref={containerRef} className={`relative w-full ${className}`}>
            <div className="relative flex items-center">
                <span className="absolute left-3 text-slate-400 pointer-events-none select-none text-xs">
                    🔍
                </span>

                <input
                    ref={inputRef}
                    id={id}
                    name={name}
                    type="text"
                    required={required}
                    disabled={disabled}
                    autoFocus={autoFocus}
                    value={value}
                    onChange={(e) => {
                        onChange(e.target.value, null);
                        setIsOpen(true);
                        setSelectedIndex(-1);
                    }}
                    onFocus={() => {
                        if (value.trim().length > 0 && !exactMatchAccount) {
                            setIsOpen(true);
                        }
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={placeholder}
                    className="w-full pl-8 pr-8 py-2 border rounded-lg text-sm transition font-mono bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-hidden focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:bg-slate-100 disabled:cursor-not-allowed"
                />

                {value && !disabled && (
                    <button
                        type="button"
                        onClick={() => {
                            onChange("", null);
                            setIsOpen(false);
                            inputRef.current?.focus();
                        }}
                        className="absolute right-2.5 text-slate-400 hover:text-slate-600 p-1 text-xs rounded-full hover:bg-slate-100 transition"
                        title="Clear account input"
                    >
                        ✕
                    </button>
                )}
            </div>

            {/* Suggestions Dropdown */}
            <AnimatePresence>
                {isOpen && value.trim().length >= 1 && (
                    <motion.div
                        initial={{ opacity: 0, y: -4, scale: 0.99 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -4, scale: 0.99 }}
                        transition={{ duration: 0.15 }}
                        className="absolute z-50 left-0 right-0 mt-1.5 bg-white border border-slate-200/90 rounded-xl shadow-xl overflow-hidden max-h-72 overflow-y-auto"
                    >
                        <div className="p-2 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                            <span>
                                {suggestions.length > 0
                                    ? `Suggested Accounts (${suggestions.length})`
                                    : "No matching accounts"}
                            </span>
                            <span className="text-[10px] text-slate-400">Search by Name, ID, or Account #</span>
                        </div>

                        {suggestions.length > 0 ? (
                            <div className="divide-y divide-slate-100">
                                {suggestions.map((acc, idx) => {
                                    const client = acc.client_id ? clientEntityMap.get(acc.client_id) : null;
                                    const clientName = client
                                        ? `${client.f_name} ${client.l_name || ""}`.trim()
                                        : acc.client_id && clientMap
                                        ? clientMap.get(acc.client_id)
                                        : "Standard Account";
                                    const nationalId = (client as any)?.national_identity || (client as any)?.national_id;
                                    const clientNumber = client?.client_number;
                                    const availBal = Number(acc.balance?.available_balance ?? 0);
                                    const isSelected = idx === selectedIndex;

                                    return (
                                        <button
                                            key={acc.id}
                                            type="button"
                                            onClick={() => handleSelect(acc)}
                                            onMouseEnter={() => setSelectedIndex(idx)}
                                            className={`w-full text-left p-2.5 transition flex items-center justify-between gap-3 text-xs ${
                                                isSelected ? "bg-indigo-50/80 text-indigo-950" : "hover:bg-slate-50 text-slate-800"
                                            }`}
                                        >
                                            <div className="min-w-0 space-y-0.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="font-mono font-bold text-slate-900 text-xs">
                                                        {acc.account_number}
                                                    </span>
                                                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                                        {acc.account_type_code}
                                                    </span>
                                                    {clientNumber && (
                                                        <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-medium bg-indigo-50 text-indigo-700">
                                                            {clientNumber}
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-2 text-[11px] text-slate-600 truncate">
                                                    <strong className="text-slate-900 font-semibold">{clientName}</strong>
                                                    {nationalId && (
                                                        <span className="text-slate-400 font-mono">
                                                            • ID: {nationalId}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="text-right shrink-0">
                                                <span className="text-[10px] text-slate-400 block uppercase font-medium">Available</span>
                                                <span className="font-mono font-bold text-emerald-700 text-xs">
                                                    {availBal.toLocaleString()} {acc.currency_code}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="p-4 text-center text-xs text-slate-500 space-y-1">
                                <p className="font-medium text-slate-700">No account found matching "{value}"</p>
                                <p className="text-[11px] text-slate-400">
                                    Try typing the client's name, National ID, client number, or account digits.
                                </p>
                            </div>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

