import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
    AlertCircle,
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Building2,
    Eye,
    EyeOff,
    KeyRound,
    Lock,
    Moon,
    ScanFace,
    ShieldCheck,
    Sun,
    User,
} from "lucide-react";
import { useAuth, useTheme, useLanguage, LanguageSelector } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { useBiometricRequirements } from "../hooks/useBiometricRequirements";
import { AuthAPI, type PublicInstitution } from "../api/auth";

type AuthMethod = "PASSWORD" | "OTP" | "FACE_ID";
type OtpStep = "REQUEST" | "VERIFY";

interface DemoAccount {
    label: string;
    role: string;
    username: string;
    pass: string;
    badgeColor: string;
}

// const DEMO_ACCOUNTS: DemoAccount[] = [
//     { label: "Super Admin", role: "HQ Director", username: "joanadaniella.ishimwe", pass: "admin123", badgeColor: "bg-indigo-500/10 text-indigo-400 border-accent/20" },
//     { label: "System Admin", role: "Root Admin", username: "admin", pass: "admin123", badgeColor: "bg-purple-500/10 text-purple-400 border-purple-500/20" },
//     { label: "Branch Staff", role: "Teller Officer", username: "inema.ange", pass: "admin123", badgeColor: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
// ];

export const LoginPage: React.FC = () => {
    const { login, loginWithFace, loginWithOTP, token, user } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const { t } = useLanguage();
    const { getDefaultRoute, canAccessRoute } = usePermissions();
    const { isSatisfied: isBiometricsSatisfied } = useBiometricRequirements();

    const navigate = useNavigate();
    const location = useLocation();

    // Institutional Subscription State
    const [institutions, setInstitutions] = useState<PublicInstitution[]>([]);
    const [selectedInstId, setSelectedInstId] = useState<string>(() => localStorage.getItem("cbs_remembered_institution") || "");
    const [isLoadingInstitutions, setIsLoadingInstitutions] = useState(true);

    // Primary State
    const [authMethod, setAuthMethod] = useState<AuthMethod>("PASSWORD");
    const [username, setUsername] = useState(() => localStorage.getItem("cbs_remembered_user") || "");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(true);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [capsLockActive, setCapsLockActive] = useState(false);

    // Fetch Public Institutions on Mount
    useEffect(() => {
        let isMounted = true;
        AuthAPI.getPublicInstitutions()
            .then((list) => {
                if (!isMounted) return;
                setInstitutions(list);
                if (list && list.length > 0) {
                    setSelectedInstId((prev) => {
                        const exists = list.some((i) => i.id === prev);
                        return exists ? prev : list[0].id;
                    });
                }
            })
            .catch(() => {
                // Offline fallback
            })
            .finally(() => {
                if (isMounted) setIsLoadingInstitutions(false);
            });
        return () => {
            isMounted = false;
        };
    }, []);

    // Resolve Active Institution
    const activeInstitution = useMemo(() => {
        if (!institutions.length) return null;
        return institutions.find((i) => i.id === selectedInstId) || institutions[0];
    }, [institutions, selectedInstId]);

    // Handle Institution Change
    const handleInstitutionChange = (id: string) => {
        setSelectedInstId(id);
        localStorage.setItem("cbs_remembered_institution", id);
        setError(null);
    };

    // Calculate Available Login Methods strictly based on Active Institution Subscriptions
    const availableMethods = useMemo(() => {
        const mods = activeInstitution?.subscribed_modules || [];

        // 1. Password Auth: staff must always verify username & password first
        const list: { id: AuthMethod; label: string; icon: React.ReactNode; description: string }[] = [
            { id: "PASSWORD", label: "Password", icon: <KeyRound className="w-3.5 h-3.5" />, description: "Standard secure credentials" },
        ];

        // 2. Face ID Auth: strictly available ONLY IF institution has subscribed to FACE_AUTH module AND biometric hardware is satisfied
        const hasFaceSubscription = Boolean(activeInstitution?.face_auth_enabled || mods.includes("FACE_AUTH"));
        if (hasFaceSubscription && isBiometricsSatisfied) {
            list.push({ id: "FACE_ID", label: "Face ID", icon: <ScanFace className="w-3.5 h-3.5" />, description: "3D Biometric facial recognition" });
        }

        return list;
    }, [activeInstitution, isBiometricsSatisfied]);

    // Ensure selected authMethod is always valid within available methods (except when in OTP verification)
    useEffect(() => {
        if (authMethod !== "OTP" && !availableMethods.some((m) => m.id === authMethod)) {
            setAuthMethod(availableMethods[0]?.id || "PASSWORD");
        }
    }, [availableMethods, authMethod]);

    // OTP State
    const [otpStep, setOtpStep] = useState<OtpStep>("REQUEST");
    const [otpDestination, setOtpDestination] = useState("");
    const [otpCooldown, setOtpCooldown] = useState(0);
    const [otpDebugCode, setOtpDebugCode] = useState<string | null>(null);
    const [isRequestingOtp, setIsRequestingOtp] = useState(false);
    const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
    const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
    const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

    // Biometric Face ID State
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const [cameraActive, setCameraActive] = useState(false);
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [isScanning, setIsScanning] = useState(false);

    // Navigation
    const navigateAfterAuth = useCallback(() => {
        const from = (location.state as any)?.from?.pathname;
        const target = from && from !== "/login" && canAccessRoute(from) ? from : getDefaultRoute();
        navigate(target, { replace: true });
    }, [location.state, canAccessRoute, getDefaultRoute, navigate]);

    useEffect(() => {
        if (token && user) navigateAfterAuth();
    }, [token, user, navigateAfterAuth]);

    // OTP Resend Cooldown
    useEffect(() => {
        if (otpCooldown <= 0) return;
        const timer = setInterval(() => setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0)), 1000);
        return () => clearInterval(timer);
    }, [otpCooldown]);

    // Camera Lifecycle
    const stopCamera = useCallback(() => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        setCameraActive(false);
        setIsScanning(false);
    }, []);

    const startCamera = useCallback(async () => {
        setCameraError(null);
        setError(null);
        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error("Web camera is not supported or accessible on this device.");
            }
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
                audio: false,
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
                setCameraActive(true);
            }
        } catch (err: any) {
            setCameraError(err?.message || "Unable to initialize biometric optical camera.");
            setCameraActive(false);
        }
    }, []);

    useEffect(() => {
        if (authMethod === "FACE_ID") {
            startCamera();
        } else {
            stopCamera();
        }
        return () => stopCamera();
    }, [authMethod, startCamera, stopCamera]);

    // Keyboard CapsLock Listener
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.getModifierState) {
            setCapsLockActive(e.getModifierState("CapsLock"));
        }
    };

    // Quick Fill Demo
    const handleQuickFill = (acc: DemoAccount) => {
        setUsername(acc.username);
        setPassword(acc.pass);
        setError(null);
        if (rememberMe) {
            localStorage.setItem("cbs_remembered_user", acc.username);
        }
    };

    // Password Login Submit
    const handlePasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedUser = username.trim();
        if (!trimmedUser || !password) return;

        setError(null);
        setIsLoading(true);

        if (rememberMe) {
            localStorage.setItem("cbs_remembered_user", trimmedUser);
        } else {
            localStorage.removeItem("cbs_remembered_user");
        }

        try {
            const res = await login({
                username: trimmedUser,
                password,
                institution_id: selectedInstId || undefined,
            });
            if (res.requires_otp) {
                setOtpDestination(res.destination_masked || "registered device");
                if (res.debug_otp_code) setOtpDebugCode(res.debug_otp_code);
                setOtpCooldown(60);
                setOtpDigits(["", "", "", "", "", ""]);
                setOtpStep("VERIFY");
                setAuthMethod("OTP");
                setTimeout(() => otpInputRefs.current[0]?.focus(), 150);
            } else {
                navigateAfterAuth();
            }
        } catch (err: any) {
            setError(err?.message || "Invalid authentication credentials. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    // OTP: Resend Code (Requires previously verified credentials)
    const handleResendOtp = async () => {
        const identifier = username.trim();
        if (!identifier || !password) {
            setError("Session credentials missing. Please sign in again with your password.");
            setAuthMethod("PASSWORD");
            setOtpStep("REQUEST");
            return;
        }
        setError(null);
        setIsRequestingOtp(true);
        try {
            const res = await AuthAPI.requestOTP({
                username_or_email: identifier,
                purpose: "LOGIN",
                password: password,
                institution_id: selectedInstId || undefined,
            });
            setOtpDestination(res.destination_masked || "registered device");
            if (res.debug_otp_code) setOtpDebugCode(res.debug_otp_code);
            setOtpCooldown(res.resend_cooldown_seconds || 60);
            setOtpDigits(["", "", "", "", "", ""]);
            setTimeout(() => otpInputRefs.current[0]?.focus(), 150);
        } catch (err: any) {
            setError(err?.message || "Unable to dispatch one-time passcode. Please verify credentials.");
        } finally {
            setIsRequestingOtp(false);
        }
    };

    // OTP: 6-Box Input Handlers
    const handleOtpDigitChange = (index: number, val: string) => {
        const cleaned = val.replace(/\D/g, "");
        if (!cleaned) {
            const updated = [...otpDigits];
            updated[index] = "";
            setOtpDigits(updated);
            return;
        }

        const updated = [...otpDigits];
        // If pasted multiple digits
        if (cleaned.length > 1) {
            const chars = cleaned.slice(0, 6).split("");
            for (let i = 0; i < chars.length; i++) {
                if (index + i < 6) updated[index + i] = chars[i];
            }
            setOtpDigits(updated);
            const nextIdx = Math.min(5, index + chars.length);
            otpInputRefs.current[nextIdx]?.focus();
            if (updated.every((d) => d !== "")) {
                submitOtpCode(updated.join(""));
            }
            return;
        }

        updated[index] = cleaned[0];
        setOtpDigits(updated);

        // Auto-advance
        if (index < 5 && cleaned[0]) {
            otpInputRefs.current[index + 1]?.focus();
        }

        // Auto-submit on 6th digit
        if (index === 5 && updated.every((d) => d !== "")) {
            submitOtpCode(updated.join(""));
        }
    };

    const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Backspace" && !otpDigits[index] && index > 0) {
            otpInputRefs.current[index - 1]?.focus();
        }
    };

    const submitOtpCode = async (fullOtpCode: string) => {
        if (!fullOtpCode || fullOtpCode.length !== 6) return;
        const identifier = username.trim();
        if (!identifier) {
            setError("Missing operator identifier.");
            return;
        }
        setError(null);
        setIsVerifyingOtp(true);
        try {
            await loginWithOTP({
                username_or_email: identifier,
                otp_code: fullOtpCode,
                institution_id: selectedInstId || undefined,
            });
            navigateAfterAuth();
        } catch (err: any) {
            setError(err?.message || "Invalid or expired one-time passcode. Please try again.");
            setOtpDigits(["", "", "", "", "", ""]);
            setTimeout(() => otpInputRefs.current[0]?.focus(), 150);
        } finally {
            setIsVerifyingOtp(false);
        }
    };

    // Face Scan & Auth
    const handleFaceScan = async () => {
        if (!videoRef.current || !cameraActive) return;
        setError(null);
        setIsScanning(true);

        try {
            const video = videoRef.current;
            const canvas = hiddenCanvasRef.current || document.createElement("canvas");
            canvas.width = video.videoWidth || 640;
            canvas.height = video.videoHeight || 480;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Could not acquire 2D rendering context.");

            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const frameBase64 = canvas.toDataURL("image/jpeg", 0.9);

            await loginWithFace({
                face_image: frameBase64,
                username_or_email: username.trim() || undefined,
                institution_id: selectedInstId || undefined,
            });
            navigateAfterAuth();
        } catch (err: any) {
            setError(err?.message || "Biometric signature not recognized. Please sign in with password.");
        } finally {
            setIsScanning(false);
        }
    };

    const sessionTimedOut = new URLSearchParams(location.search).get("reason") === "inactivity";

    return (
        <div className="min-h-screen w-full bg-paper text-ink flex flex-col lg:flex-row selection:bg-accent selection:text-accent-ink">
            {/* Left Institutional Chrome Panel (Temenos Navy #222c54) */}
            <aside className="hidden lg:flex lg:w-[42%] xl:w-[40%] bg-chrome text-chrome-ink flex-col justify-between p-10 xl:p-12 border-r border-white/10">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center p-1.5 overflow-hidden shrink-0">
                        {activeInstitution?.logo ? (
                            <img src={activeInstitution.logo} alt={activeInstitution.name} className="w-full h-full object-contain" />
                        ) : (
                            <img src="/logo.png" alt="Doez CBS" className="w-full h-full object-contain" />
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <span className="font-display text-lg font-bold tracking-tight text-chrome-ink truncate">
                                {activeInstitution ? activeInstitution.name : "Doez"} CBS
                            </span>
                            {activeInstitution?.code && (
                                <span className="text-xs font-mono px-2 py-0.5 rounded bg-white/10 text-chrome-muted border border-white/15">
                                    {activeInstitution.code}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-chrome-muted mt-0.5">{t("Enterprise Core Banking Platform")}</p>
                    </div>
                </div>

                <div className="space-y-8 max-w-md">
                    <div className="space-y-3">
                        <h1 className="font-display text-3xl font-bold tracking-tight text-chrome-ink leading-tight">
                            Institutional Core Banking Operations
                        </h1>
                        <p className="text-sm text-chrome-muted leading-relaxed">
                            Unified teller operations, client ledger management, lending, general ledger accounting, and regulatory reporting in one audited environment.
                        </p>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-white/10">
                        <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                                <ShieldCheck className="w-4 h-4 text-chrome-ink" />
                            </div>
                            <div>
                                <div className="text-sm font-semibold text-chrome-ink">{t("Role-Based Access & Audit Trail")}</div>
                                <p className="text-xs text-chrome-muted mt-0.5">{t("Every posting, approval, and override is attributed and logged.")}</p>
                            </div>
                        </div>

                        <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                                <Building2 className="w-4 h-4 text-chrome-ink" />
                            </div>
                            <div>
                                <div className="text-sm font-semibold text-chrome-ink">{t("Multi-Branch Vault & Ledger Control")}</div>
                                <p className="text-xs text-chrome-muted mt-0.5">{t("Real-time branch cash positions, teller drawers, and EOD safeguards.")}</p>
                            </div>
                        </div>

                        <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                                <Lock className="w-4 h-4 text-chrome-ink" />
                            </div>
                            <div>
                                <div className="text-sm font-semibold text-chrome-ink">{t("Multi-Factor Operator Authentication")}</div>
                                <p className="text-xs text-chrome-muted mt-0.5">{t("Password, one-time passcode, and biometric verification support.")}</p>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex items-center justify-between text-xs text-chrome-muted pt-6 border-t border-white/10">
                    <span>{t("Doez Core Banking System")}</span>
                    <span>{t("Authorized Personnel Only")}</span>
                </div>
            </aside>

            {/* Right Sign-In Workspace (Crisp White #ffffff in Light Mode) */}
            <div className="flex-1 flex flex-col justify-between bg-paper-2 text-ink min-h-screen">
                {/* Top Bar (Mobile Brand + Theme Toggle) */}
                <header className="w-full px-6 py-4 flex items-center justify-between border-b border-rule lg:border-b-0">
                    <div className="flex lg:hidden items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-chrome flex items-center justify-center p-1.5 overflow-hidden">
                            {activeInstitution?.logo ? (
                                <img src={activeInstitution.logo} alt={activeInstitution.name} className="w-full h-full object-contain" />
                            ) : (
                                <img src="/logo.png" alt="Doez CBS" className="w-full h-full object-contain" />
                            )}
                        </div>
                        <div>
                            <div className="font-display text-sm font-bold text-ink">
                                {activeInstitution ? activeInstitution.name : "Doez"} CBS
                            </div>
                            <div className="text-xs text-muted">{t("Core Banking Gateway")}</div>
                        </div>
                    </div>

                    <div className="hidden lg:block" />

                    <div className="flex items-center gap-2">
                        <LanguageSelector />
                        <button
                            type="button"
                            onClick={toggleTheme}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rule bg-paper-3 hover:bg-paper-2 text-xs font-medium text-ink-2 transition-colors cursor-pointer"
                            aria-label={t(theme === "dark" ? "Switch to light mode" : "Switch to dark mode")}
                            title={t(theme === "dark" ? "Switch to light mode" : "Switch to dark mode")}
                        >
                            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                            <span>{t(theme === "dark" ? "Light" : "Dark")}</span>
                        </button>
                    </div>
                </header>

                {/* Centered Form Container */}
                <main className="w-full max-w-[430px] mx-auto px-6 py-8 my-auto">
                    <div className="space-y-6">
                        {/* Title & Security Pill */}
                        <div className="space-y-4">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h2 className="font-display text-2xl font-bold text-ink tracking-tight">
                                        {authMethod === "OTP" && otpStep === "VERIFY"
                                            ? t("Two-Factor Verification")
                                            : authMethod === "OTP"
                                            ? t("One-Time Passcode Sign In")
                                            : authMethod === "FACE_ID"
                                            ? t("Biometric Facial Recognition")
                                            : t("Operator Sign In")}
                                    </h2>
                                    <p className="text-sm text-muted mt-1">
                                        {authMethod === "OTP" && otpStep === "VERIFY"
                                            ? t("Enter the 6-digit security code sent to {{destination}}", { destination: otpDestination || t("your device") })
                                            : t("Sign in with your institutional operator credentials.")}
                                    </p>
                                </div>
                                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-success bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-md shrink-0">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    <span>{t("Encrypted")}</span>
                                </div>
                            </div>

                            {/* Institution Selector */}
                            {institutions.length > 1 && (
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium text-ink-2">{t("Banking Institution")}</label>
                                    <select
                                        value={selectedInstId}
                                        onChange={(e) => handleInstitutionChange(e.target.value)}
                                        className="w-full h-10 px-3 rounded-lg bg-paper-2 border border-rule-2 text-ink text-sm font-medium focus-visible:outline-2 focus-visible:outline-focus"
                                    >
                                        {institutions.map((inst) => (
                                            <option key={inst.id} value={inst.id} className="bg-paper-2 text-ink">
                                                {inst.name} ({inst.code || "Core"}) {inst.face_auth_enabled ? "(Face Auth)" : ""}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* Segmented Auth Switcher */}
                            {availableMethods.length > 1 && !(authMethod === "OTP" && otpStep === "VERIFY") && (
                                <div
                                    className={`grid gap-1 p-1 bg-paper-3 rounded-lg border border-rule text-xs font-semibold ${
                                        availableMethods.length === 2 ? "grid-cols-2" : "grid-cols-3"
                                    }`}
                                >
                                    {availableMethods.map((m) => {
                                        const isActive = authMethod === m.id;
                                        return (
                                            <button
                                                key={m.id}
                                                type="button"
                                                onClick={() => {
                                                    setAuthMethod(m.id);
                                                    if (m.id === "OTP") setOtpStep("REQUEST");
                                                    setError(null);
                                                }}
                                                className={`py-2 rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                                                    isActive
                                                        ? "bg-accent text-accent-ink shadow-xs"
                                                        : "text-ink-2 hover:text-ink hover:bg-paper-2"
                                                }`}
                                            >
                                                {m.icon}
                                                <span>{m.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            {authMethod === "OTP" && otpStep === "VERIFY" && (
                                <div className="flex items-center justify-between">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAuthMethod("PASSWORD");
                                            setOtpStep("REQUEST");
                                            setPassword("");
                                            setOtpDigits(["", "", "", "", "", ""]);
                                            setError(null);
                                        }}
                                        className="text-xs text-accent hover:text-accent-hover font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors hover:underline"
                                    >
                                        <ArrowLeft className="w-3.5 h-3.5" />
                                        <span>{t("Back to Password Login")}</span>
                                    </button>
                                    <span className="text-xs text-muted font-medium">{t("Step 2 of 2")}</span>
                                </div>
                            )}
                        </div>

                        {/* Inactivity Alert */}
                        {sessionTimedOut && (
                            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-warning text-xs flex items-center gap-2.5">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>{t("Session locked due to inactivity. Please sign in again.")}</span>
                            </div>
                        )}

                        {/* Error Notice */}
                        {error && (
                            <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-error text-xs flex items-start gap-2.5">
                                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                <span className="leading-snug flex-1">{t(error)}</span>
                            </div>
                        )}

                        {/* ════════════════ METHOD 1: PASSWORD ════════════════ */}
                        {authMethod === "PASSWORD" && (
                            <form onSubmit={handlePasswordSubmit} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label className="text-xs font-medium text-ink-2">{t("Operator Username or Email")}</label>
                                    <div className="relative">
                                        <User className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="text"
                                            required
                                            autoFocus
                                            placeholder={t("e.g. joanadaniella.ishimwe")}
                                            value={username}
                                            onChange={(e) => setUsername(e.target.value)}
                                            onKeyDown={handleKeyDown}
                                            className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-paper-2 border border-rule-2 text-ink placeholder:text-muted text-sm focus-visible:outline-2 focus-visible:outline-focus transition-colors"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <label className="text-xs font-medium text-ink-2">{t("Password")}</label>
                                        {capsLockActive && (
                                            <span className="text-xs font-medium text-warning bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/30">
                                                {t("Caps Lock on")}
                                            </span>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <Lock className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type={showPassword ? "text" : "password"}
                                            required
                                            placeholder={t("Enter account password")}
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            onKeyDown={handleKeyDown}
                                            className="w-full h-11 pl-10 pr-11 rounded-lg bg-paper-2 border border-rule-2 text-ink placeholder:text-muted text-sm focus-visible:outline-2 focus-visible:outline-focus transition-colors font-mono"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword((prev) => !prev)}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink p-1.5 rounded-md transition-colors cursor-pointer"
                                            title={t(showPassword ? "Hide password" : "Show password")}
                                            aria-label={t(showPassword ? "Hide password" : "Show password")}
                                        >
                                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                        </button>
                                    </div>
                                </div>

                            <div className="flex items-center justify-between text-xs text-ink-2 pt-0.5">
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={rememberMe}
                                        onChange={(e) => setRememberMe(e.target.checked)}
                                        className="w-4 h-4 rounded bg-paper-2 border-rule-2 text-accent focus-visible:outline-2 focus-visible:outline-focus"
                                    />
                                    <span>{t("Remember operator")}</span>
                                </label>
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading || !username.trim() || !password}
                                className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover active:bg-accent-deep text-accent-ink text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {isLoading ? (
                                    <>
                                        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                        <span>{t("Authorizing…")}</span>
                                    </>
                                ) : (
                                    <>
                                        <span>{t("Sign In to Terminal")}</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </>
                                )}
                            </button>
                        </form>
                    )}

                    {/* ════════════════ METHOD 2: TWO-FACTOR VERIFICATION (OTP) ════════════════ */}
                    {authMethod === "OTP" && (
                        <div className="space-y-4">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                                <span>{t("Code sent to:")} <strong className="text-ink">{otpDestination || t("registered device")}</strong></span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuthMethod("PASSWORD");
                                        setOtpStep("REQUEST");
                                        setPassword("");
                                        setOtpDigits(["", "", "", "", "", ""]);
                                        setError(null);
                                    }}
                                    className="text-[11px] text-emerald-700 hover:underline cursor-pointer font-semibold"
                                >
                                    Change Account
                                </button>
                            </div>

                            {otpDebugCode && (
                                <div className="flex items-center justify-between p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs">
                                    <span className="text-ink-2">
                                        {t("Simulated Code:")} <strong className="font-mono text-accent ">{otpDebugCode}</strong>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const digits = otpDebugCode.slice(0, 6).split("");
                                            setOtpDigits(digits);
                                            submitOtpCode(otpDebugCode);
                                        }}
                                        className="text-xs text-accent hover:text-accent font-bold underline cursor-pointer"
                                    >
                                        {t("Auto-fill")}
                                    </button>
                                </div>
                            )}

                            {/* 6-Digit Segmented PIN Input */}
                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-ink-2 block text-center">
                                    {t("Enter 6-Digit Code")}
                                </label>
                                <div className="flex justify-between gap-1.5 sm:gap-2">
                                    {otpDigits.map((digit, idx) => (
                                        <input
                                            key={idx}
                                            ref={(el) => { otpInputRefs.current[idx] = el; }}
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={idx === 0 ? 6 : 1}
                                            value={digit}
                                            onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                                            onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                                            className="w-12 h-14 text-center text-xl font-mono font-bold rounded-xl bg-paper-2 border border-rule-2 text-ink focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 transition shadow-inner"
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center justify-between text-xs text-muted pt-1">
                                <span>{t("Didn't receive code?")}</span>
                                {otpCooldown > 0 ? (
                                    <span className="text-muted font-mono">{t("Resend in {{seconds}}s", { seconds: otpCooldown })}</span>
                                ) : (
                                    <button
                                        type="button"
                                        disabled={isRequestingOtp}
                                        onClick={handleResendOtp}
                                        className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                        {t(isRequestingOtp ? "Sending..." : "Resend Passcode")}
                                    </button>
                                )}
                            </div>

                            <button
                                type="button"
                                disabled={isVerifyingOtp || otpDigits.some((d) => !d)}
                                onClick={() => submitOtpCode(otpDigits.join(""))}
                                className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover text-accent-ink text-sm font-semibold transition-colors disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
                            >
                                {isVerifyingOtp ? (
                                    <>
                                        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                        <span>{t("Verifying Passcode…")}</span>
                                    </>
                                ) : (
                                    <>
                                        <span>{t("Verify & Sign In")}</span>
                                        <ArrowRight className="w-4 h-4" />
                                    </>
                                )}
                            </button>
                        </div>
                    )}

                    {/* ════════════════ METHOD 3: BIOMETRIC FACE ID ════════════════ */}
                    {authMethod === "FACE_ID" && (
                        <div className="space-y-4">
                            <div className="relative rounded-card overflow-hidden bg-chrome border border-rule aspect-[4/3] flex items-center justify-center">
                                <video
                                    ref={videoRef}
                                    autoPlay
                                    playsInline
                                    muted
                                    className="w-full h-full object-cover transform -scale-x-100"
                                />
                                <canvas ref={hiddenCanvasRef} className="hidden" aria-hidden="true" />

                                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                                    <div className="w-44 h-44 border-2 border-dashed border-accent/60 rounded-2xl relative flex items-center justify-center">
                                        <div className="absolute -top-1 -left-1 w-4 h-4 border-t-2 border-l-2 border-accent" />
                                        <div className="absolute -top-1 -right-1 w-4 h-4 border-t-2 border-r-2 border-accent" />
                                        <div className="absolute -bottom-1 -left-1 w-4 h-4 border-b-2 border-l-2 border-accent" />
                                        <div className="absolute -bottom-1 -right-1 w-4 h-4 border-b-2 border-r-2 border-accent" />
                                    </div>
                                </div>

                                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-chrome/90 border border-rule text-xs font-medium text-chrome-ink flex items-center gap-1.5">
                                    <ScanFace className="w-3.5 h-3.5 text-success" />
                                    <span>{t(cameraActive ? "Biometric Optical Feed Live" : "Initializing Optical Sensor…")}</span>
                                </div>
                            </div>

                            {cameraError && (
                                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-error">
                                    {t(cameraError)}
                                </div>
                            )}

                            <div className="space-y-2">
                                <button
                                    type="button"
                                    disabled={!cameraActive || isScanning}
                                    onClick={handleFaceScan}
                                    className="w-full h-11 rounded-lg bg-success hover:opacity-90 text-accent-ink text-sm font-semibold transition-colors disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2"
                                >
                                    {isScanning ? (
                                        <>
                                            <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                            <span>{t("Analyzing Facial Geometry…")}</span>
                                        </>
                                    ) : (
                                        <>
                                            <ScanFace className="w-4 h-4" />
                                            <span>{t("Scan Face & Authorize")}</span>
                                        </>
                                    )}
                                </button>
                                <p className="text-xs text-center text-muted">
                                    {t("Position your face squarely within the reticle. Threshold: {{threshold}}% L2 Euclidean.", { threshold: 78 })}
                                </p>
                            </div>
                        </div>
                    )}
                    </div>
                </main>

                {/* Clean Institutional Footer */}
                <footer className="w-full px-6 py-4 flex items-center justify-center text-center text-xs text-muted border-t border-rule lg:border-t-0">
                    <p>{t("Doez Core Banking System, Authorized Operator Gateway")}</p>
                </footer>
            </div>
        </div>
    );
};
