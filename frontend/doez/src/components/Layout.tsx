import React, { useState, useEffect, useMemo, useRef } from "react";
import { NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "motion/react";
import { NotificationBell } from "./NotificationBell";
import { BalancePrivacyToggle } from "./BalancePrivacyToggle";
import { useAuth, useBalancePrivacy, useTheme, useLanguage, LanguageSelector } from "../context";
import {
    AlertTriangle,
    Calendar,
    ChevronDown,
    KeyRound,
    Lock,
    LogOut,
    Menu,
    Moon,
    RotateCw,
    Search,
    ShieldCheck,
    Sun,
    X,
    Zap,
} from "lucide-react";
import { usePermissions } from "../hooks/usePermissions";
import { TellerAPI } from "../api/teller";
import { eodApi } from "../api/eod";
import { LicensingAPI } from "../api/licensing";
import { InstitutionAPI } from "../api/institution";
import { ProvisioningAPI } from "../api/provisioning";
import { AuthAPI } from "../api/auth";
import { Modal, Button, Input, Field } from "./ui";
import { BrandLogo } from "./BrandLogo";
import axios from "axios";

interface NavSubItem {
    to: string;
    label: string;
    children?: Array<{ to: string; label: string }>;
}

interface NavItem {
    to: string;
    label: string;
    tip: string;
    icon: React.ReactNode;
    badge?: string;
    children?: NavSubItem[];
}

interface NavSection {
    title: string;
    items: NavItem[];
}

export const Layout: React.FC = () => {
    const { user, logout } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const { t } = useLanguage();
    const { canAccessRoute, canShowOnSidebar, canShowSubItemOnSidebar, isAdmin, departmentName, employeeName, getDefaultRoute } = usePermissions();
    const { formatBalance } = useBalancePrivacy();
    const navigate = useNavigate();
    const location = useLocation();

    const [backendStatus, setBackendStatus] = useState<"connected" | "disconnected">("connected");
    const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
        try {
            return localStorage.getItem("doez_sidebar_collapsed") === "true";
        } catch {
            return false;
        }
    });

    // ── PASSWORD ROTATION / EXPIRY STATE ──
    const [showChangePasswordModal, setShowChangePasswordModal] = useState<boolean>(false);
    const [currentPassword, setCurrentPassword] = useState<string>("");
    const [newPassword, setNewPassword] = useState<string>("");
    const [confirmPassword, setConfirmPassword] = useState<string>("");
    const [passwordChangeError, setPasswordChangeError] = useState<string>("");
    const [isSubmittingPassword, setIsSubmittingPassword] = useState<boolean>(false);

    // Automatically prompt modal if password has expired
    useEffect(() => {
        if (user?.password_expired) {
            setShowChangePasswordModal(true);
        }
    }, [user?.password_expired]);
    const [isOpenMobile, setIsOpenMobile] = useState<boolean>(false);
    const [isUserMenuOpen, setIsUserMenuOpen] = useState<boolean>(false);
    const userMenuRef = useRef<HTMLDivElement>(null);
    const [menuSearch, setMenuSearch] = useState<string>("");
    const [mobileSearchOpen, setMobileSearchOpen] = useState<boolean>(false);
    const [expandedMenus, setExpandedMenus] = useState<Record<string, boolean>>(() => ({
        "/clients": location.pathname.startsWith("/clients"),
        "/clients#onboard": location.pathname.startsWith("/clients") && location.search.includes("onboard="),
        "/teller": location.pathname.startsWith("/teller"),
        "/reports": location.pathname.startsWith("/reports"),
    }));

    const toggleCollapsed = () => {
        setIsCollapsed((prev) => {
            const next = !prev;
            try {
                localStorage.setItem("doez_sidebar_collapsed", String(next));
            } catch {
                // ignore
            }
            return next;
        });
    };

    // Close mobile sidebar and search on route change
    useEffect(() => {
        setIsOpenMobile(false);
        setMobileSearchOpen(false);
    }, [location.pathname]);

    useEffect(() => {
        const handlePointerDown = (event: MouseEvent) => {
            if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
                setIsUserMenuOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setIsUserMenuOpen(false);
        };
        document.addEventListener("mousedown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, []);

    // Handle screen resize across 861px boundary
    useEffect(() => {
        const mql = window.matchMedia("(min-width: 861px)");
        const handler = (e: MediaQueryListEvent) => {
            if (e.matches) setIsOpenMobile(false);
        };
        mql.addEventListener("change", handler);
        return () => mql.removeEventListener("change", handler);
    }, []);

    // Check backend health
    useEffect(() => {
        axios
            .get("/api/v1/health")
            .then(() => setBackendStatus("connected"))
            .catch(() => setBackendStatus("disconnected"));
    }, []);

    // Fetch live teller till balance if user has an assigned drawer
    const { data: myTill } = useQuery({
        queryKey: ["my-till", user?.id],
        queryFn: () => TellerAPI.getMyTill(),
        enabled: !!user?.id,
        refetchInterval: 8000,
        staleTime: 4000,
    });

    // Fetch active institution business date & EOD status
    const { data: businessDate } = useQuery({
        queryKey: ["eod-business-date-global", user?.institution_id],
        queryFn: () => (user?.institution_id ? eodApi.getBusinessDate(user.institution_id) : Promise.resolve(null)),
        enabled: !!user?.institution_id,
        refetchInterval: 15000,
        staleTime: 8000,
    });

    // Fetch real-time license validity status
    const { data: licenseStatus } = useQuery({
        queryKey: ["licensing-status", user?.institution_id],
        queryFn: () => (user?.institution_id ? LicensingAPI.getStatus(user.institution_id) : Promise.resolve(null)),
        enabled: !!user?.institution_id,
        refetchInterval: 15000,
        staleTime: 8000,
    });

    // Fetch active institution loan provisioning status (only for users with provisioning access)
    const { data: provStatus } = useQuery({
        queryKey: ["provisioning-status-global", user?.institution_id],
        queryFn: () => (user?.institution_id ? ProvisioningAPI.getStatus(user.institution_id) : Promise.resolve(null)),
        enabled: !!user?.institution_id && canAccessRoute("/provisioning"),
        refetchInterval: 15000,
        staleTime: 8000,
    });

    // Fetch active institution details (including logo & branding)
    const { data: currentInst } = useQuery({
        queryKey: ["current-institution-branding", user?.institution_id],
        queryFn: async () => {
            if (user?.institution_id) {
                try {
                    return await InstitutionAPI.get(user.institution_id);
                } catch {
                    return null;
                }
            }
            try {
                const list = await InstitutionAPI.list();
                return list && list.length > 0 ? list[0] : null;
            } catch {
                return null;
            }
        },
        staleTime: 60000,
    });

    const activeLogo = user?.institution_logo || currentInst?.logo;
    const activeInstitutionName = user?.institution_name || currentInst?.name || "CoreBank";
    const activeInstitutionCode = user?.institution_code || currentInst?.code || "CBS Platform";

    const isLicensed = Boolean(
        licenseStatus &&
        licenseStatus.is_licensed &&
        licenseStatus.signature_valid &&
        licenseStatus.hardware_fingerprint_match &&
        licenseStatus.status_code !== "EXPIRED" &&
        licenseStatus.status_code !== "UNLICENSED" &&
        licenseStatus.status_code !== "INVALID"
    );

    // Compute dynamic badge counts
    const eodBadge = (businessDate?.is_eod_overdue || businessDate?.latest_run_failed) ? "EOD" : undefined;
    const licenseBadge = !isLicensed ? "LOCK" : undefined;
    const provBadge = provStatus?.is_monthly_batch_required
        ? "MONTH"
        : (provStatus?.skipped_days_count ?? 0) > 0 || provStatus?.is_overdue || provStatus?.latest_run_failed
        ? "RISK"
        : undefined;

    // Raw categorized navigation matching design specification
    const rawNavSections: NavSection[] = useMemo(
        () => [
            {
                title: "Overview",
                items: [
                    {
                        to: "/dashboard",
                        label: "Dashboard",
                        tip: "Dashboard",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="3" width="7" height="9" rx="1.5" />
                                <rect x="14" y="3" width="7" height="5" rx="1.5" />
                                <rect x="14" y="12" width="7" height="9" rx="1.5" />
                                <rect x="3" y="16" width="7" height="5" rx="1.5" />
                            </svg>
                        ),
                    },
                ],
            },
            {
                title: "Operations",
                items: [
                    {
                        to: "/clients",
                        label: "Customers",
                        tip: "Customers",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="9" cy="8" r="3.2" />
                                <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                                <path d="M16 11a3 3 0 1 0 0-6" />
                                <path d="M18 20c0-2.5-1.2-4.7-3-5.8" />
                            </svg>
                        ),
                        children: [
                            { to: "/clients", label: "Client List" },
                            {
                                to: "/clients#onboard",
                                label: "Client Onboarding",
                                children: [
                                    { to: "/clients?onboard=IND", label: "Individual Person" },
                                    { to: "/clients?onboard=CORP", label: "Corporate Entity" },
                                    { to: "/clients?onboard=GOV", label: "Government / Public" },
                                    { to: "/clients?onboard=NGO", label: "NGO / Non-Profit" },
                                    { to: "/clients?onboard=GRP", label: "Group / Cooperative" },
                                ],
                            },
                        ],
                    },
                    {
                        to: "/accounts",
                        label: "Accounts",
                        tip: "Accounts",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="5" width="18" height="14" rx="2.5" />
                                <path d="M3 10h18" />
                                <path d="M7 15h3" />
                            </svg>
                        ),
                    },
                    {
                        to: "/teller",
                        label: "Transactions",
                        tip: "Transactions & Teller",
                        badge: myTill?.has_till ? "TILL" : undefined,
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M4 7h16M4 12h10M4 17h7" />
                                <path d="m15 15 3 3 4-4" />
                            </svg>
                        ),
                        children: [
                            { to: "/teller?tab=DEPOSIT", label: "Cash Deposit" },
                            { to: "/teller?tab=WITHDRAWAL&method=CASH", label: "Cash Withdrawal" },
                            { to: "/teller?tab=WITHDRAWAL&method=CHEQUE", label: "Withdraw by Cheque" },
                            { to: "/teller?tab=FX", label: "FX Counter Exchange" },
                            { to: "/teller?tab=VAULT_TRANSFER", label: "Vault & Float Transfer" },
                            { to: "/teller?tab=JOURNAL", label: "Counter Journal" },
                        ],
                    },
                    {
                        to: "/loans",
                        label: "Loans",
                        tip: "Loans & Credit",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                            </svg>
                        ),
                    },
                    {
                        to: "/deposits",
                        label: "Savings & Deposits",
                        tip: "Savings & Deposits",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="2" y="5" width="20" height="14" rx="2.5" />
                                <path d="M2 10h20" />
                                <circle cx="7" cy="15" r="1" />
                            </svg>
                        ),
                    },
                    {
                        to: "/payments",
                        label: "Payments",
                        tip: "Transfers & Payments",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 12h18" />
                                <path d="m15 8 4 4-4 4" />
                                <path d="M3 6h12M3 18h12" />
                            </svg>
                        ),
                    },
                    {
                        to: "/cheques",
                        label: "Cheques",
                        tip: "Cheques & Clearing",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="6" width="18" height="12" rx="2" />
                                <path d="M7 11h6M7 14h10" />
                            </svg>
                        ),
                    },
                    {
                        to: "/atm",
                        label: "ATM & Cards",
                        tip: "ATM Terminals & Cards",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="4" y="3" width="16" height="18" rx="2" />
                                <rect x="7" y="6" width="10" height="5" rx="1" />
                                <path d="M8 15h8M10 18h4" />
                            </svg>
                        ),
                    },
                ],
            },
            {
                title: "Analytics & Reports",
                items: [
                    {
                        to: "/reports",
                        label: "Reports",
                        tip: "Reports & Analytics",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
                            </svg>
                        ),
                        children: [
                            { to: "/reports?category=ALL", label: "All Reports" },
                            { to: "/reports?category=ACCOUNTING", label: "Financial & Accounting" },
                            { to: "/reports?category=CUSTOMER", label: "Customer & CASA" },
                            { to: "/reports?category=LENDING", label: "Lending & Credit Risk" },
                            { to: "/reports?category=OPERATIONS", label: "Teller & Operations" },
                            { to: "/reports?category=COMPLIANCE", label: "Compliance & Audit" },
                            { to: "/reports?category=REGULATORY", label: "Regulatory & BNR" },
                        ],
                    },
                    {
                        to: "/eod",
                        label: "Audit Logs",
                        tip: "Audit Logs & EOD",
                        badge: eodBadge,
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                <path d="M14 2v6h6" />
                                <path d="M9 13h6M9 17h4" />
                            </svg>
                        ),
                    },
                    {
                        to: "/gl",
                        label: "General Ledger",
                        tip: "General Ledger & COA",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 3v18h18" />
                                <path d="m19 9-5 5-4-4-3 3" />
                            </svg>
                        ),
                    },
                    {
                        to: "/assets",
                        label: "Fixed Assets",
                        tip: "Asset Register & Depreciation",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                                <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                            </svg>
                        ),
                    },
                    {
                        to: "/reconciliation",
                        label: "Reconciliation",
                        tip: "Bank Reconciliation",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1zM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1zM7 21h10M12 3v18" />
                            </svg>
                        ),
                    },
                    {
                        to: "/provisioning",
                        label: "Risk & Compliance",
                        tip: "Risk & Provisioning",
                        badge: provBadge,
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                <path d="m9 12 2 2 4-4" />
                            </svg>
                        ),
                    },
                    {
                        to: "/fees",
                        label: "Fee Tariffs",
                        tip: "Fee Tariffs & Corrections",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                                <line x1="7" y1="7" x2="7.01" y2="7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                        ),
                    },
                ],
            },
            {
                title: "System",
                items: [
                    {
                        to: "/users",
                        label: "Administration",
                        tip: "Administration & Staff",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="3" />
                                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                            </svg>
                        ),
                    },
                    {
                        to: "/permissions",
                        label: "Permissions",
                        tip: "Permissions Matrix",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                            </svg>
                        ),
                    },
                    {
                        to: "/branches",
                        label: "Branches",
                        tip: "Branch Network",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
                                <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
                                <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
                                <path d="M10 6h4M10 10h4M10 14h4M10 18h4" />
                            </svg>
                        ),
                    },
                    {
                        to: "/institutions",
                        label: "Institution Profile",
                        tip: "Institution Profile",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 21h18M4 10h16M12 3 3 10h18L12 3zM6 10v8M10 10v8M14 10v8M18 10v8" />
                            </svg>
                        ),
                    },
                    {
                        to: "/currencies",
                        label: "Currencies",
                        tip: "Currencies & Rates",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10" />
                                <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
                                <path d="M12 6v12" />
                            </svg>
                        ),
                    },
                    {
                        to: "/converter",
                        label: "FX Converter",
                        tip: "FX Currency Converter",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M16 3h5v5" />
                                <path d="M4 20L21 3" />
                                <path d="M21 16v5h-5" />
                                <path d="M15 15l6 6" />
                                <path d="M4 4l5 5" />
                            </svg>
                        ),
                    },
                    {
                        to: "/lookups",
                        label: "Lookups & Codes",
                        tip: "Lookups & Codes",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                <path d="M14 2v6h6" />
                                <path d="M16 13H8M16 17H8M10 9H8" />
                            </svg>
                        ),
                    },
                    {
                        to: "/notifications",
                        label: "Notification Hub",
                        tip: "Notification Hub",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                            </svg>
                        ),
                    },
                    {
                        to: "/backups",
                        label: "Backups",
                        tip: "Backup & Recovery",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                                <polyline points="17 21 17 13 7 13 7 21" />
                                <polyline points="7 3 7 8 15 8" />
                            </svg>
                        ),
                    },
                    {
                        to: "/licensing",
                        label: "Licensing",
                        tip: "License & Modules",
                        badge: licenseBadge,
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            </svg>
                        ),
                    },
                    {
                        to: "/integrations",
                        label: "Integrations",
                        tip: "Integrations & APIs",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 2v6M4.93 10.93l4.24 4.24M2 12h6M4.93 13.07l4.24-4.24" />
                                <circle cx="15" cy="12" r="3" />
                            </svg>
                        ),
                    },
                    {
                        to: "/mobile-monitoring",
                        label: "Mobile App Monitor",
                        tip: "Mobile Banking App Monitoring",
                        icon: (
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="5" y="2" width="14" height="20" rx="2" ry="2" />
                                <line x1="12" y1="18" x2="12.01" y2="18" />
                            </svg>
                        ),
                    },
                ],
            },
        ],
        [canAccessRoute, getDefaultRoute, myTill, eodBadge, licenseBadge, provBadge]
    );

    // Filter nav sections (and nested sub-items) based on sidebar & sub-menu permissions and optional search
    const filteredNavSections = useMemo(() => {
        const query = menuSearch.trim().toLowerCase();

        const filterSubItems = (children?: NavSubItem[]): NavSubItem[] | undefined => {
            if (!children || children.length === 0) return undefined;
            const filtered: NavSubItem[] = [];
            for (const child of children) {
                const nested = filterSubItems(child.children);
                const permittedSelf = canShowSubItemOnSidebar(child.to);
                if (child.children && child.children.length > 0) {
                    // For sub-groups (e.g. Client Onboarding), show if user has the group permission OR any nested child permission
                    if (permittedSelf && nested && nested.length > 0) {
                        filtered.push({ ...child, children: nested });
                    } else if (!permittedSelf && nested && nested.length > 0) {
                        filtered.push({ ...child, children: nested });
                    }
                } else if (permittedSelf) {
                    filtered.push(child);
                }
            }
            return filtered.length > 0 ? filtered : undefined;
        };

        const translatedSections = rawNavSections.map((section) => ({
            ...section,
            title: t(section.title),
            items: section.items.map((item) => ({
                ...item,
                label: t(item.label),
                tip: t(item.tip),
                children: item.children?.map((child) => ({
                    ...child,
                    label: t(child.label),
                    children: child.children?.map((nested) => ({
                        ...nested,
                        label: t(nested.label),
                    })),
                })),
            })),
        }));

        return translatedSections
            .map((section) => ({
                ...section,
                items: section.items
                    .filter((item) => {
                        const hasAccess = canShowOnSidebar(item.to);
                        if (!hasAccess) return false;
                        if (!query) return true;
                        const subMatches = (item.children || []).some(
                            (c) =>
                                c.label.toLowerCase().includes(query) ||
                                (c.children || []).some((gc) => gc.label.toLowerCase().includes(query))
                        );
                        return (
                            item.label.toLowerCase().includes(query) ||
                            item.tip.toLowerCase().includes(query) ||
                            section.title.toLowerCase().includes(query) ||
                            subMatches
                        );
                    })
                    .map((item) => ({
                        ...item,
                        children: filterSubItems(item.children),
                    })),
            }))
            .filter((section) => section.items.length > 0);
    }, [rawNavSections, canShowOnSidebar, canShowSubItemOnSidebar, menuSearch, t]);

    // Active page title calculation
    const pageTitle = useMemo(() => {
        const path = location.pathname;
        let title = "Core Banking Platform";
        if (path === "/" || path === "/dashboard") title = "Dashboard";
        else if (path.startsWith("/teller")) title = "Teller & Cash Counter";
        else if (path.startsWith("/clients")) title = "Customers & KYC";
        else if (path.startsWith("/accounts")) title = "Accounts & Balances";
        else if (path.startsWith("/payments")) title = "Transfers & Payments";
        else if (path.startsWith("/cheques")) title = "Cheques & Clearing";
        else if (path.startsWith("/atm")) title = "ATM Network & Cards";
        else if (path.startsWith("/deposits")) title = "Savings & Deposits";
        else if (path.startsWith("/loans")) title = "Loans & Credit";
        else if (path.startsWith("/gl")) title = "General Ledger & COA";
        else if (path.startsWith("/reports")) title = "Reports & Analytics";
        else if (path.startsWith("/eod")) title = "Audit Logs & EOD";
        else if (path.startsWith("/provisioning")) title = "Loan Loss Provisioning";
        else if (path.startsWith("/reconciliation")) title = "Bank & Statement Reconciliation";
        else if (path.startsWith("/fees")) title = "Fee Tariffs";
        else if (path.startsWith("/converter")) title = "FX Currency Converter";
        else if (path.startsWith("/currencies")) title = "Currencies & Exchange Rates";
        else if (path.startsWith("/branches")) title = "Branch Network";
        else if (path.startsWith("/institutions")) title = "Institution Profile";
        else if (path.startsWith("/users")) title = "Staff & User Administration";
        else if (path.startsWith("/permissions")) title = "Department Permissions Matrix";
        else if (path.startsWith("/notifications")) title = "Notification Hub";
        else if (path.startsWith("/backups")) title = "Backup & Recovery";
        else if (path.startsWith("/licensing")) title = "License & Modules";
        else if (path.startsWith("/integrations")) title = "Integrations & APIs";
        else if (path.startsWith("/mobile-monitoring")) title = "Mobile Banking App Monitoring";
        else if (path.startsWith("/lookups")) title = "Lookups & Codes";
        return t(title);
    }, [location.pathname, t]);

    const handleLogout = () => {
        logout();
        navigate("/login", { replace: true });
    };

    const handleQuickAction = () => {
        if (canAccessRoute("/teller")) {
            navigate("/teller");
        } else if (canAccessRoute("/payments")) {
            navigate("/payments");
        } else {
            navigate(getDefaultRoute());
        }
    };

    const userInitials = useMemo(() => {
        if (employeeName) {
            const parts = employeeName.trim().split(" ");
            if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
            return employeeName.slice(0, 2).toUpperCase();
        }
        if (user?.username) {
            return user.username.slice(0, 2).toUpperCase();
        }
        return "AK";
    }, [employeeName, user]);

    return (
        <div className={`app ${isCollapsed ? "is-collapsed" : ""} ${isOpenMobile ? "is-open" : ""}`} id="app">
            {/* ================= SIDEBAR ================= */}
            <aside className="sidebar">
                {/* Rail Toggle Button */}
                <button
                    className="rail-toggle"
                    id="railToggle"
                    onClick={toggleCollapsed}
                    aria-label={t("Toggle sidebar rail")}
                    title={t(isCollapsed ? "Expand sidebar" : "Collapse sidebar")}
                >
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M15 18 9 12l6-6" />
                    </svg>
                </button>

                {/* Brand */}
                <div className="brand">
                    <div className={`brand-icon ${activeLogo ? "has-logo" : ""}`}>
                        {activeLogo ? (
                            <BrandLogo
                                src={activeLogo}
                                alt={activeInstitutionName}
                                className="brand-logo-img"
                                onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = "none";
                                }}
                            />
                        ) : (
                            <svg aria-hidden="true" viewBox="0 0 24 24">
                                <path d="M3 21h18M4 10h16M12 3 3 10h18L12 3zM6 10v8M10 10v8M14 10v8M18 10v8" />
                            </svg>
                        )}
                    </div>
                    <div className="brand-text">
                        <span className="brand-name">{activeInstitutionName}</span>
                        <span className="brand-sub">
                            {activeInstitutionCode ? `${activeInstitutionCode} · ${t("CBS Platform")}` : t("CBS Platform")}
                        </span>
                    </div>
                    {/* Mobile Sidebar Close Button */}
                    <button
                        type="button"
                        className="mobile-close-btn"
                        onClick={() => setIsOpenMobile(false)}
                        aria-label={t("Close menu")}
                        title={t("Close navigation")}
                    >
                        
                    </button>
                </div>

                {/* Unlicensed Warning Notice in Sidebar */}
                {!isLicensed && (
                    <div
                        onClick={() => navigate("/licensing")}
                        className="mx-1 mb-2 p-2 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2 cursor-pointer hover:bg-rose-900/90 transition shadow-sm"
                        title={t("License Required · Click to activate")}
                    >
                        <span className="text-sm"></span>
                        {!isCollapsed && (
                            <div className="overflow-hidden">
                                <p className="font-bold  text-[10px] text-rose-200">{t("License Required")}</p>
                                <p className="text-[10px] text-rose-300/80 truncate">{t("System locked · Click to activate")}</p>
                            </div>
                        )}
                    </div>
                )}

                {/* Navigation */}
                <nav className="nav">
                    {filteredNavSections.length === 0 && !isCollapsed && (
                        <div className="mx-2 my-4 p-3.5 rounded-2xl bg-paper-3 border border-rule text-center text-xs text-ink-2">
                            <span className="text-2xl block mb-1.5 opacity-80"></span>
                            <p className="font-semibold text-ink text-xs">{t("No Permitted Options")}</p>
                            <p className="text-[10px] text-muted mt-1 leading-relaxed">
                                {t("Your staff profile has no active permissions assigned. Contact your CBS administrator.")}
                            </p>
                        </div>
                    )}
                    {filteredNavSections.map((section) => (
                        <React.Fragment key={section.title}>
                            <p className="nav__label">{section.title}</p>
                            {section.items.map((item) => {
                                const isLocked = !isLicensed && item.to !== "/licensing";
                                const hasChildren = Boolean(item.children && item.children.length > 0);
                                const isExpanded = Boolean(expandedMenus[item.to]);
                                const isParentActive = hasChildren && location.pathname.startsWith(item.to) && !isLocked;
                                return (
                                    <React.Fragment key={item.to}>
                                        {hasChildren && !isLocked ? (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setExpandedMenus((prev) => ({ ...prev, [item.to]: !prev[item.to] }));
                                                }}
                                                className={`nav__item w-full text-left ${isParentActive ? "is-active" : ""} relative group`}
                                                data-tip={item.tip}
                                            >
                                                {isParentActive && (
                                                    <motion.div
                                                        layoutId="activeNavIndicator"
                                                        transition={{ type: "spring", stiffness: 400, damping: 32 }}
                                                        className="absolute inset-0 bg-accent/10 border-l-2 border-accent rounded-lg pointer-events-none"
                                                    />
                                                )}
                                                <span className="relative z-10 flex items-center justify-center">{item.icon}</span>
                                                <span className="nav__text relative z-10">{item.label}</span>
                                                {!isCollapsed && (
                                                    <span className={`ml-auto text-[10px] text-muted transition-transform relative z-10 ${isExpanded ? "rotate-90" : ""}`}>
                                                        ▶
                                                    </span>
                                                )}
                                            </button>
                                        ) : (
                                            <NavLink
                                                to={isLocked ? "/licensing" : item.to}
                                                end={item.to === "/"}
                                                onClick={() => {
                                                    if (window.innerWidth <= 860) setIsOpenMobile(false);
                                                }}
                                                className={({ isActive }) =>
                                                    `nav__item ${isActive && !isLocked ? "is-active" : ""} ${isLocked ? "opacity-50" : ""} relative group`
                                                }
                                                data-tip={item.tip}
                                                title={isLocked ? t("Locked: System License Required") : undefined}
                                            >
                                                {({ isActive }) => (
                                                    <>
                                                        {isActive && !isLocked && (
                                                            <motion.div
                                                                layoutId="activeNavIndicator"
                                                                transition={{ type: "spring", stiffness: 400, damping: 32 }}
                                                                className="absolute inset-0 bg-accent/10 border-l-2 border-accent rounded-lg pointer-events-none"
                                                            />
                                                        )}
                                                        <span className="relative z-10 flex items-center justify-center">{item.icon}</span>
                                                        <span className="nav__text relative z-10">{item.label}</span>
                                                        {isLocked ? (
                                                            <span className="ml-auto text-xs opacity-70 relative z-10"></span>
                                                        ) : (
                                                            item.badge && <span className="nav__badge relative z-10">{item.badge}</span>
                                                        )}
                                                    </>
                                                )}
                                            </NavLink>
                                        )}
                                        {hasChildren && isExpanded && !isCollapsed && !isLocked && (
                                            <div className="pl-8 pr-2 pb-1.5 space-y-0.5">
                                                {item.children!.map((sub) => {
                                                    const currentFull = `${location.pathname}${location.search}`;
                                                    const hasSubChildren = Boolean(sub.children && sub.children.length > 0);
                                                    const isSubExpanded = Boolean(expandedMenus[sub.to]);
                                                    const isSubActive = hasSubChildren
                                                        ? location.pathname === "/clients" && location.search.includes("onboard=")
                                                        : currentFull === sub.to ||
                                                          (sub.to.endsWith("=ALL") && location.pathname === "/reports" && !location.search) ||
                                                          (sub.to === "/clients" && location.pathname === "/clients" && !location.search);

                                                    if (hasSubChildren) {
                                                        return (
                                                            <div key={sub.to} className="space-y-0.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setExpandedMenus((prev) => ({
                                                                            ...prev,
                                                                            [sub.to]: !prev[sub.to],
                                                                        }))
                                                                    }
                                                                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                                                                        isSubActive
                                                                            ? "bg-white/15 text-chrome-ink font-semibold"
                                                                            : "text-chrome-muted hover:bg-chrome-2 hover:text-chrome-ink"
                                                                    }`}
                                                                >
                                                                    <span className={`w-1.5 h-1.5 rounded-full ${isSubActive ? "bg-chrome-ink" : "bg-chrome-muted/60"}`} />
                                                                    <span className="truncate">{sub.label}</span>
                                                                    <span className={`ml-auto text-[9px] text-chrome-muted transition-transform ${isSubExpanded ? "rotate-90" : ""}`}>
                                                                        ▶
                                                                    </span>
                                                                </button>
                                                                {isSubExpanded && (
                                                                    <div className="pl-4 space-y-0.5">
                                                                        {sub.children!.map((leaf) => {
                                                                            const isLeafActive = currentFull === leaf.to;
                                                                            return (
                                                                                <button
                                                                                    key={leaf.to}
                                                                                    type="button"
                                                                                    onClick={() => {
                                                                                        navigate(leaf.to);
                                                                                        if (window.innerWidth <= 860) setIsOpenMobile(false);
                                                                                    }}
                                                                                    className={`w-full text-left px-2.5 py-1 rounded-md text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                                                                                        isLeafActive
                                                                                            ? "bg-white/15 text-chrome-ink font-semibold"
                                                                                            : "text-chrome-muted hover:bg-chrome-2 hover:text-chrome-ink"
                                                                                    }`}
                                                                                >
                                                                                    <span className={`w-1 h-1 rounded-full ${isLeafActive ? "bg-chrome-ink" : "bg-chrome-muted/60"}`} />
                                                                                    <span className="truncate">{leaf.label}</span>
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    }

                                                    return (
                                                        <button
                                                            key={sub.to}
                                                            type="button"
                                                            onClick={() => {
                                                                navigate(sub.to);
                                                                if (window.innerWidth <= 860) setIsOpenMobile(false);
                                                            }}
                                                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                                                                isSubActive
                                                                    ? "bg-white/15 text-chrome-ink font-semibold"
                                                                    : "text-chrome-muted hover:bg-chrome-2 hover:text-chrome-ink"
                                                            }`}
                                                        >
                                                            <span className={`w-1.5 h-1.5 rounded-full ${isSubActive ? "bg-chrome-ink" : "bg-chrome-muted/60"}`} />
                                                            <span className="truncate">{sub.label}</span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </React.Fragment>
                    ))}
                </nav>

                {/* Teller Cash Drawer Card (When assigned to current user) */}
                {myTill?.has_till && !isCollapsed && (
                    <div className="mt-2 mb-1 p-2.5 rounded-xl bg-chrome-2 border border-white/15 text-xs text-chrome-ink">
                        <div className="flex items-center justify-between mb-1">
                            <div className="flex items-center gap-1.5 overflow-hidden">
                                <span className="text-xs font-semibold text-chrome-ink truncate">
                                    Till {myTill.drawer_code}
                                </span>
                            </div>
                            <span
                                className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded-full  ${
                                    myTill.has_active_session
                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                        : "bg-slate-200 text-ink-2"
                                }`}
                            >
                                {myTill.has_active_session ? "● Open" : "Closed"}
                            </span>
                        </div>
                        <div className="pt-1 border-t border-rule flex items-baseline justify-between">
                            <span className="text-[9.5px] text-muted">{t("Cash in hand")}</span>
                            <span className="text-xs font-bold text-emerald-700 font-mono">
                                {formatBalance(myTill.balance)} {myTill.currency_code || "RWF"}
                            </span>
                        </div>
                    </div>
                )}

                {/* Profile Card */}
                <div className="profile" onClick={handleLogout} title={t("Click to sign out")}>
                    <div className="avatar">{userInitials}</div>
                    <div className="profile__meta">
                        <strong>{employeeName || user?.username || "Arjun Kapoor"}</strong>
                        <span>{departmentName || user?.branch_name || "Branch Manager"}</span>
                    </div>
                    <svg aria-hidden="true"
                        className="profile__chev"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <path d="m6 9 6 6 6-6" />
                    </svg>
                </div>
            </aside>

            {/* ================= MAIN WORKSPACE ================= */}
            <main className="main">
                {/* Topbar */}
                <header className="topbar">
                    {mobileSearchOpen ? (
                        <div className="flex items-center gap-2 w-full animate-fade-in">
                            <div className="search flex-1 max-w-full">
                                <svg aria-hidden="true" viewBox="0 0 24 24">
                                    <circle cx="11" cy="11" r="7" />
                                    <path d="m21 21-4.3-4.3" />
                                </svg>
                                <input
                                    type="text"
                                    autoFocus
                                    placeholder={t("Search customers, accounts, ref…")}
                                    value={menuSearch}
                                    onChange={(e) => setMenuSearch(e.target.value)}
                                    className="topbar-search-input w-full text-xs sm:text-sm"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => setMobileSearchOpen(false)}
                                className="icon-btn flex-shrink-0"
                                aria-label={t("Close search")}
                                title={t("Close search")}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    ) : (
                        <>
                            {/* Mobile Hamburger */}
                            <button
                                className="hamburger flex-shrink-0"
                                id="hamburger"
                                aria-label={t("Open menu")}
                                onClick={() => setIsOpenMobile(true)}
                            >
                                <Menu className="w-4 h-4" />
                            </button>

                            {/* Page Title & Breadcrumbs */}
                            <div className="flex items-center min-w-0 max-w-[65%] sm:max-w-[48%] md:max-w-none flex-shrink">
                                <h1
                                    className="font-display text-sm sm:text-base md:text-lg font-bold text-chrome-ink tracking-tight truncate whitespace-nowrap select-none"
                                    title={pageTitle}
                                >
                                    {pageTitle}
                                </h1>
                            </div>

                            <div className="topbar__spacer" />

                            {/* Desktop Search */}
                            <div className="topbar__search-center !hidden min-[861px]:!flex">
                                <div className="search items-center">
                                    <Search className="w-4 h-4 text-chrome-muted shrink-0" />
                                    <input
                                        type="text"
                                        className="topbar-search-input"
                                        placeholder={t("Search customers, ref…")}
                                        value={menuSearch}
                                        onChange={(e) => setMenuSearch(e.target.value)}
                                    />
                                </div>
                            </div>

                            {/* Mobile Search Icon Toggle */}
                            <button
                                type="button"
                                onClick={() => setMobileSearchOpen(true)}
                                className="min-[861px]:hidden icon-btn flex-shrink-0"
                                aria-label={t("Search")}
                                title={t("Search customers and accounts")}
                            >
                                <Search className="w-4 h-4" />
                            </button>

                            {/* Unlicensed Warning Pill in Topbar */}
                            {!isLicensed && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/licensing")}
                                    className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-rose-500/10 border border-rose-500/30 text-xs text-error font-semibold hover:bg-rose-500/15 transition-colors cursor-pointer flex-shrink-0"
                                >
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>{t("Unlicensed")}</span>
                                </button>
                            )}

                            {/* Active Till balance pill */}
                            {isLicensed && myTill?.has_till && (
                                <>
                                    {/* Ultra-wide: Full drawer pill */}
                                    <button
                                        onClick={() => navigate("/teller")}
                                        className="hidden 2xl:flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 font-medium hover:bg-emerald-500/20 transition cursor-pointer flex-shrink-0"
                                        title={`Active Drawer ${myTill.drawer_code} - Click to open Teller Terminal`}
                                    >
                                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                        <span>Till {myTill.drawer_code}:</span>
                                        <strong className="font-mono">{formatBalance(myTill.balance)} {myTill.currency_code || "RWF"}</strong>
                                    </button>

                                    {/* Medium / Laptop: Compact till badge */}
                                    <button
                                        onClick={() => navigate("/teller")}
                                        className="hidden lg:flex 2xl:hidden items-center gap-1.5 px-2 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 font-medium hover:bg-emerald-500/20 transition cursor-pointer flex-shrink-0"
                                        title={`Till ${myTill.drawer_code}: ${formatBalance(myTill.balance)} ${myTill.currency_code || "RWF"}`}
                                    >
                                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                        <span className="font-mono font-bold">Till {myTill.drawer_code}</span>
                                    </button>
                                </>
                            )}

                            {/* Privacy toggle: Pill on 2xl screens, Icon on smaller screens */}
                            <div className="hidden 2xl:flex items-center gap-1.5 flex-shrink-0">
                                <BalancePrivacyToggle variant="pill" />
                            </div>
                            <div className="hidden sm:flex 2xl:hidden items-center flex-shrink-0">
                                <BalancePrivacyToggle variant="icon" />
                            </div>

                            {/* Account, language, notification, and display controls */}
                            <div className="relative flex-shrink-0" ref={userMenuRef}>
                                <button
                                    type="button"
                                    onClick={() => setIsUserMenuOpen((open) => !open)}
                                    className="relative flex items-center gap-1.5 rounded-xl border border-white/15 bg-chrome-2 p-1.5 text-chrome-ink transition hover:bg-paper-2/15 focus-visible:outline-2 focus-visible:outline-focus"
                                    aria-label={t("Open account menu")}
                                    aria-haspopup="menu"
                                    aria-expanded={isUserMenuOpen}
                                    title={t("Account settings")}
                                >
                                    <span className="avatar-top flex-shrink-0">{userInitials}</span>
                                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isUserMenuOpen ? "rotate-180" : ""}`} />
                                    {user?.password_expired && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border border-chrome bg-amber-400" />}
                                </button>

                                {isUserMenuOpen && (
                                    <div
                                        role="menu"
                                        className="absolute right-0 z-[60] mt-2 w-[min(320px,calc(100vw-24px))] overflow-visible rounded-2xl border border-rule bg-paper-2 p-2 text-ink shadow-2xl"
                                    >
                                        <div className="border-b border-rule px-3 py-2.5">
                                            <p className="truncate text-sm font-semibold">{employeeName || user?.username || t("Operator")}</p>
                                            <p className="truncate text-xs text-muted">{departmentName || t("Staff User")}</p>
                                        </div>

                                        <div className="space-y-1 py-2">
                                            <div className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5">
                                                <span className="text-sm font-medium">{t("Notifications")}</span>
                                                <NotificationBell />
                                            </div>
                                            <div className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5">
                                                <span className="text-sm font-medium">{t("Language")}</span>
                                                <LanguageSelector className="flex-shrink-0" />
                                            </div>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                onClick={toggleTheme}
                                                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-paper-3"
                                            >
                                                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                                                <span>{t(theme === "dark" ? "Switch to light mode" : "Switch to dark mode")}</span>
                                            </button>
                                            <div
                                                className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-muted"
                                                title={t("Token session security: Automatically expires after {{minutes}} minutes of inactivity", { minutes: user?.token_expiry_minutes || 60 })}
                                            >
                                                <span>{t("Session timeout")}</span>
                                                <span className="font-mono">{user?.token_expiry_minutes || 60}m</span>
                                            </div>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                onClick={() => {
                                                    setPasswordChangeError("");
                                                    setShowChangePasswordModal(true);
                                                    setIsUserMenuOpen(false);
                                                }}
                                                className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-paper-3 ${
                                                    user?.password_expired ? "font-semibold text-amber-700" : ""
                                                }`}
                                            >
                                                <KeyRound className="h-4 w-4" />
                                                <span>{t(user?.password_expired ? "Password Expired" : "Change password")}</span>
                                            </button>
                                        </div>

                                        <div className="border-t border-rule pt-2">
                                            <button
                                                type="button"
                                                role="menuitem"
                                                onClick={() => {
                                                    setIsUserMenuOpen(false);
                                                    handleLogout();
                                                }}
                                                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-error hover:bg-error/10"
                                            >
                                                <LogOut className="h-4 w-4" />
                                                <span>{t("Sign out")}</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </header>

                {/* Mandatory Password Expiration Warning Banner */}
                {user?.password_expired && (
                    <div className="bg-amber-600 text-accent-ink px-6 py-2.5 flex items-center justify-between text-xs z-30 flex-shrink-0 border-b border-amber-700">
                        <div className="flex items-center gap-2.5">
                            <span className="inline-flex items-center gap-1 font-semibold bg-black/20 px-2 py-0.5 rounded text-xs">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {t("Password Expired (90-Day Policy)")}
                            </span>
                            <span>{t("Your account password has reached its mandatory 90-day expiry. Rotate your password to continue.")}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setPasswordChangeError("");
                                setShowChangePasswordModal(true);
                            }}
                            className="inline-flex items-center gap-1.5 bg-paper-2 text-ink hover:bg-paper-3 px-3 py-1 rounded-md font-semibold text-xs transition-colors cursor-pointer flex-shrink-0 ml-4"
                        >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>{t("Rotate Password")}</span>
                        </button>
                    </div>
                )}

                {/* EOD Overdue Warning Banner */}
                {businessDate?.is_eod_overdue && (
                    <div className="bg-error text-accent-ink px-6 py-2 flex items-center justify-between text-xs z-20 flex-shrink-0 border-b border-rose-900/30">
                        <div className="flex items-center gap-2.5">
                            <span className="font-semibold bg-black/20 px-2 py-0.5 rounded text-xs">
                                {t("Daily Batch Overdue ({{days}}d behind)", { days: businessDate.overdue_days })}
                            </span>
                            <span>{t("{{days}} day(s) have passed without running daily batch (Business Date: {{date}}). Financial operations are restricted.", { days: businessDate.overdue_days, date: businessDate.current_date })}</span>
                        </div>
                        {canAccessRoute("/eod") ? (
                            <button
                                type="button"
                                onClick={() => navigate("/eod")}
                                className="inline-flex items-center gap-1.5 bg-paper-2 text-ink hover:bg-paper-3 px-3 py-1 rounded-md font-semibold text-xs transition-colors cursor-pointer flex-shrink-0"
                            >
                                <Zap className="w-3.5 h-3.5" />
                                <span>{t("Execute Batch Catch-Up")}</span>
                            </button>
                        ) : (
                            <span className="text-xs bg-black/20 px-2.5 py-1 rounded">
                                {t("Contact Finance / EOD Supervisor")}
                            </span>
                        )}
                    </div>
                )}

                {/* EOD Run Failed Warning Banner */}
                {!businessDate?.is_eod_overdue && businessDate?.latest_run_failed && (
                    <div className="bg-error text-accent-ink px-6 py-2 flex items-center justify-between text-xs z-20 flex-shrink-0 border-b border-rose-900/30">
                        <div className="flex items-center gap-2.5">
                            <span className="font-semibold bg-black/20 px-2 py-0.5 rounded text-xs">
                                {t("Daily Batch Failed")}
                            </span>
                            <span>{t("Previous End-of-Day batch execution failed ({{error}}). Financial transactions are restricted.", { error: businessDate.latest_run_error || t("Execution terminated") })}</span>
                        </div>
                        {canAccessRoute("/eod") ? (
                            <button
                                type="button"
                                onClick={() => navigate("/eod")}
                                className="inline-flex items-center gap-1.5 bg-paper-2 text-ink hover:bg-paper-3 px-3 py-1 rounded-md font-semibold text-xs transition-colors cursor-pointer flex-shrink-0"
                            >
                                <RotateCw className="w-3.5 h-3.5" />
                                <span>{t("Execute Batch")}</span>
                            </button>
                        ) : (
                            <span className="text-xs bg-black/20 px-2.5 py-1 rounded">
                                {t("Contact Finance / EOD Supervisor")}
                            </span>
                        )}
                    </div>
                )}

                {/* Mandatory Monthly Provisioning Batch Warning Banner */}
                {canAccessRoute("/provisioning") && location.pathname !== "/provisioning" && provStatus && provStatus.is_monthly_batch_required && (
                    <div className="bg-amber-700 text-accent-ink px-6 py-2 flex items-center justify-between text-xs z-20 flex-shrink-0 border-b border-amber-800">
                        <div className="flex items-center gap-2.5">
                            <span className="font-semibold bg-black/20 px-2 py-0.5 rounded text-xs">
                                {t("Monthly Provisioning Required ({{month}})", { month: provStatus.required_month_name })}
                            </span>
                            <span>{t("A new month has started. Regulatory standards mandate executing the monthly loan loss provisioning batch for {{month}} (effective {{date}}).", { month: provStatus.required_month_name, date: provStatus.required_month_date })}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate("/provisioning")}
                            className="inline-flex items-center gap-1.5 bg-paper-2 text-ink hover:bg-paper-3 px-3 py-1 rounded-md font-semibold text-xs transition-colors cursor-pointer flex-shrink-0"
                        >
                            <Calendar className="w-3.5 h-3.5" />
                            <span>{t("Execute Monthly Batch")}</span>
                        </button>
                    </div>
                )}

                {/* Provisioning Skipped Days Backlog Warning Banner */}
                {canAccessRoute("/provisioning") && location.pathname !== "/provisioning" && provStatus && !provStatus.is_monthly_batch_required && (provStatus.skipped_days_count ?? 0) > 0 && (
                    <div className="bg-chrome text-chrome-ink px-6 py-2 flex items-center justify-between text-xs z-20 flex-shrink-0 border-b border-accent">
                        <div className="flex items-center gap-2.5">
                            <span className="font-semibold bg-accent text-accent-ink px-2 py-0.5 rounded text-xs">
                                {t("Loan Provisioning Backlog ({{days}}d skipped)", { days: provStatus.skipped_days_count })}
                            </span>
                            <span>{t("{{days}} day(s) have passed without running loan provisioning ({{start}} to {{end}}). Risk staging is out of sync.", { days: provStatus.skipped_days_count, start: provStatus.skipped_dates[0], end: provStatus.skipped_dates[provStatus.skipped_dates.length - 1] })}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate("/provisioning")}
                            className="inline-flex items-center gap-1.5 bg-accent text-accent-ink hover:bg-accent-hover px-3 py-1 rounded-md font-semibold text-xs transition-colors cursor-pointer flex-shrink-0"
                        >
                            <Zap className="w-3.5 h-3.5" />
                            <span>{t("Run Batch Provision ({{days}}d)", { days: provStatus.skipped_days_count })}</span>
                        </button>
                    </div>
                )}

                {/* Scrollable Viewport with Modern Motion Page Transitions */}
                <div className="flex-1 w-full min-w-0 min-h-0 overflow-y-auto overflow-x-hidden relative flex flex-col [scrollbar-gutter:stable]">
                    <AnimatePresence mode="wait">
                        <motion.div
                            key={location.pathname}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.18, ease: [0.25, 1, 0.5, 1] }}
                            className="flex-1 flex flex-col w-full"
                        >
                            <Outlet />
                        </motion.div>
                    </AnimatePresence>
                </div>
            </main>

            {/* Mobile Drawer Overlay */}
            <div className="overlay" id="overlay" onClick={() => setIsOpenMobile(false)} />

            {/* ═══════════════════ CHANGE / ROTATE PASSWORD MODAL ═══════════════════ */}
            <Modal
                isOpen={showChangePasswordModal}
                onClose={() => {
                    if (user?.password_expired) {
                        alert(t("For regulatory and security compliance, you must change your expired password before continuing."));
                        return;
                    }
                    setShowChangePasswordModal(false);
                }}
                title={user?.password_expired ? "Mandatory Password Rotation (Expired)" : "Rotate Account Password"}
            >
                <form
                    onSubmit={async (e) => {
                        e.preventDefault();
                        setPasswordChangeError("");

                        if (newPassword.length < 8) {
                            setPasswordChangeError(t("New password must be at least 8 characters long."));
                            return;
                        }
                        if (newPassword !== confirmPassword) {
                            setPasswordChangeError(t("New password and confirmation do not match."));
                            return;
                        }
                        if (newPassword === currentPassword) {
                            setPasswordChangeError(t("Your new password cannot be the same as your current or expired password."));
                            return;
                        }

                        setIsSubmittingPassword(true);
                        try {
                            await AuthAPI.changePassword({
                                current_password: currentPassword,
                                new_password: newPassword,
                                confirm_password: confirmPassword,
                            });
                            alert(t("Password changed successfully. Your new password has been verified and recorded."));
                            setShowChangePasswordModal(false);
                            setCurrentPassword("");
                            setNewPassword("");
                            setConfirmPassword("");
                            window.location.reload();
                        } catch (err: any) {
                            const detail = err?.response?.data?.detail || err?.message || "Failed to change password";
                            setPasswordChangeError(typeof detail === "string" ? t(detail) : t("Failed to change password"));
                        } finally {
                            setIsSubmittingPassword(false);
                        }
                    }}
                    className="space-y-4"
                >
                    <div className="p-3 bg-paper-3 border border-rule rounded-lg text-xs space-y-1.5">
                        <div className="font-semibold text-ink flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4 text-accent" />
                            <span>{t("Banking Password Security Policy")}</span>
                        </div>
                        <ul className="list-disc list-inside text-ink-2 text-xs space-y-0.5">
                            <li>{t("Cannot reuse your current or expired password")}</li>
                            <li>{t("Cannot reuse any of your last 5 previous passwords")}</li>
                            <li>{t("Minimum 8 characters length")}</li>
                        </ul>
                    </div>

                    {passwordChangeError && (
                        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-error text-xs font-medium">
                            {t(passwordChangeError)}
                        </div>
                    )}

                    <Field label="Current / Expired Password *">
                        <Input
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder="Enter current password"
                            className="text-xs font-mono"
                            required
                        />
                    </Field>

                    <Field label="New Password (min 8 chars) *">
                        <Input
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Enter new strong password"
                            className="text-xs font-mono"
                            required
                        />
                    </Field>

                    <Field label="Confirm New Password *">
                        <Input
                            type="password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Confirm new password"
                            className="text-xs font-mono"
                            required
                        />
                    </Field>

                    <div className="flex justify-end gap-2 pt-4 border-t border-rule">
                        {!user?.password_expired && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowChangePasswordModal(false)}
                            >
                                Cancel
                            </Button>
                        )}
                        <Button
                            type="submit"
                            variant="primary"
                            size="sm"
                            disabled={isSubmittingPassword || !currentPassword || !newPassword || !confirmPassword}
                        >
                            <Lock className="w-3.5 h-3.5" />
                            <span>{isSubmittingPassword ? "Updating Password…" : "Update Password"}</span>
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};

export default Layout;