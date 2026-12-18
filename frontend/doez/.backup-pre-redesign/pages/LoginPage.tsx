import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context";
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
//     { label: "Super Admin", role: "HQ Director", username: "joanadaniella.ishimwe", pass: "admin123", badgeColor: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20" },
//     { label: "System Admin", role: "Root Admin", username: "admin", pass: "admin123", badgeColor: "bg-purple-500/10 text-purple-400 border-purple-500/20" },
//     { label: "Branch Staff", role: "Teller Officer", username: "inema.ange", pass: "admin123", badgeColor: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
// ];

export const LoginPage: React.FC = () => {
    const { login, loginWithFace, loginWithOTP, token, user } = useAuth();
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
        const list: { id: AuthMethod; label: string; icon: string; description: string }[] = [
            { id: "PASSWORD", label: "Password", icon: "🔑", description: "Standard secure credentials" },
        ];

        // 2. Face ID Auth: strictly available ONLY IF institution has subscribed to FACE_AUTH module AND biometric hardware is satisfied
        const hasFaceSubscription = Boolean(activeInstitution?.face_auth_enabled || mods.includes("FACE_AUTH"));
        if (hasFaceSubscription && isBiometricsSatisfied) {
            list.push({ id: "FACE_ID", label: "Face ID", icon: "👁️", description: "3D Biometric facial recognition" });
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
        <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between items-center p-4 sm:p-6 relative overflow-hidden selection:bg-indigo-600 selection:text-white">
            {/* Subtle Enterprise Mesh Background */}
            <div
                className="absolute inset-0 opacity-[0.4] pointer-events-none"
                style={{
                    backgroundImage: `radial-gradient(circle at 1px 1px, #e2e8f0 1px, transparent 0)`,
                    backgroundSize: "32px 32px",
                }}
            />

            {/* Top Institutional Header */}
            <header className="w-full max-w-md pt-4 sm:pt-8 flex flex-col items-center gap-2 relative z-10">
                <div className="flex items-center gap-3">
                    <div className="relative w-11 h-11 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center p-1.5 shadow-sm overflow-hidden">
                        {activeInstitution?.logo ? (
                            <img src={activeInstitution.logo} alt={activeInstitution.name} className="w-full h-full object-contain" />
                        ) : (
                            <img src="/logo.png" alt="Doez CBS" className="w-full h-full object-contain" />
                        )}
                        <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-lg font-black tracking-tight text-slate-900">
                                {activeInstitution ? activeInstitution.name.toUpperCase() : "DOEZ"} CBS
                            </h1>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {activeInstitution?.code ? `Code: ${activeInstitution.code}` : "Enterprise v2.4"}
                            </span>
                        </div>
                        <p className="text-[11px] font-medium text-slate-500">Core Banking Platform · Institutional Gateway</p>
                    </div>
                </div>
            </header>

            {/* Main Centered Login Card */}
            <main className="w-full max-w-[440px] my-auto py-6 relative z-10">
                <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-xl shadow-slate-200/60 relative overflow-hidden space-y-6">
                    {/* Accent Top Bar */}
                    <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-indigo-500 via-blue-600 to-indigo-500" />

                    {/* Card Title & Method Selector */}
                    <div className="space-y-4">
                        <div className="flex items-center justify-between">
                            <div>
                                <h2 className="text-xl font-black text-slate-900 tracking-tight">
                                    {authMethod === "OTP" && otpStep === "VERIFY"
                                        ? "Two-Factor Verification (2FA)"
                                        : authMethod === "OTP"
                                        ? "One-Time Passcode Sign In"
                                        : authMethod === "FACE_ID"
                                        ? "Biometric Facial Recognition"
                                        : "Operator Sign In"}
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {authMethod === "OTP" && otpStep === "VERIFY"
                                        ? `Enter the 6-digit security code sent to ${otpDestination || "your device"}`
                                        : "Secure institutional access point"}
                                </p>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                <span>SSL Encrypted</span>
                            </div>
                        </div>

                        {/* Institution Selector (when multi-institution CBS network exists) */}
                        {institutions.length > 1 && (
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-700">Select Banking Institution</label>
                                <select
                                    value={selectedInstId}
                                    onChange={(e) => handleInstitutionChange(e.target.value)}
                                    className="w-full h-10 px-3 rounded-xl bg-white border border-slate-300 text-slate-900 text-xs font-medium focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                >
                                    {institutions.map((inst) => (
                                        <option key={inst.id} value={inst.id} className="bg-white text-slate-900">
                                            {inst.name} ({inst.code || "Core"}) {inst.face_auth_enabled ? "• Face Auth Subscribed" : ""}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* Modern Segmented Auth Switcher (Dynamic: strictly displays methods subscribed by active institution) */}
                        {availableMethods.length > 1 && !(authMethod === "OTP" && otpStep === "VERIFY") && (
                            <div
                                className={`grid gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 text-xs font-semibold ${availableMethods.length === 2 ? "grid-cols-2" : "grid-cols-3"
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
                                            className={`py-2 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${isActive
                                                ? "bg-indigo-600 text-white shadow-sm"
                                                : "text-slate-600 hover:text-slate-900 hover:bg-white"
                                                }`}
                                        >
                                            <span>{m.icon}</span>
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
                                    className="text-xs text-indigo-600 hover:text-indigo-700 font-semibold flex items-center gap-1 cursor-pointer transition hover:underline"
                                >
                                    ← Back to Password Login
                                </button>
                                <span className="text-[10px] text-slate-500 font-mono font-medium">STEP 2 OF 2</span>
                            </div>
                        )}
                    </div>

                    {/* Quick-Fill Demo Profiles Chips */}
                    {/* <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                            <span>Quick Operator Select</span>
                            <span className="text-slate-500 font-normal">Click to auto-fill</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                            {DEMO_ACCOUNTS.map((acc) => {
                                const isSelected = username === acc.username;
                                return (
                                    <button
                                        key={acc.username}
                                        type="button"
                                        onClick={() => handleQuickFill(acc)}
                                        className={`p-2 rounded-xl text-left border transition cursor-pointer flex flex-col justify-between ${
                                            isSelected
                                                ? "bg-indigo-600/20 border-indigo-500/50 text-white"
                                                : "bg-slate-950/40 border-slate-800/70 text-slate-400 hover:text-white hover:bg-slate-800/40"
                                        }`}
                                    >
                                        <span className="text-[11px] font-bold truncate block">{acc.label}</span>
                                        <span className="text-[9px] text-slate-400 truncate block mt-0.5">{acc.role}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div> */}

                    {/* Inactivity Alert */}
                    {sessionTimedOut && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                            <span>⚠️</span>
                            <span>Session locked due to inactivity. Please sign in again.</span>
                        </div>
                    )}

                    {/* Error Notice */}
                    {error && (
                        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5 animate-in fade-in">
                            <span className="text-base leading-none">❌</span>
                            <span className="leading-tight flex-1">{error}</span>
                        </div>
                    )}

                    {/* ════════════════ METHOD 1: PASSWORD ════════════════ */}
                    {authMethod === "PASSWORD" && (
                        <form onSubmit={handlePasswordSubmit} className="space-y-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-700">Operator Username or Email</label>
                                <div className="relative">
                                    <input
                                        type="text"
                                        required
                                        autoFocus
                                        placeholder="e.g. joanadaniella.ishimwe"
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                        onKeyDown={handleKeyDown}
                                        className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white border border-slate-300 text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
                                    />
                                    <span className="absolute left-3.5 top-3 text-slate-400 text-sm">👤</span>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-semibold text-slate-700">Password</label>
                                    {capsLockActive && (
                                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                            CAPS LOCK ON
                                        </span>
                                    )}
                                </div>
                                <div className="relative">
                                    <input
                                        type={showPassword ? "text" : "password"}
                                        required
                                        placeholder="Enter account password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        onKeyDown={handleKeyDown}
                                        className="w-full h-11 pl-10 pr-11 rounded-xl bg-white border border-slate-300 text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition font-mono tracking-tight"
                                    />
                                    <span className="absolute left-3.5 top-3 text-slate-400 text-sm">🔒</span>
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword((prev) => !prev)}
                                        className="absolute right-3 top-2.5 text-xs text-slate-500 hover:text-slate-900 p-1 rounded transition"
                                        title={showPassword ? "Hide password" : "Show password"}
                                    >
                                        {showPassword ? "🙈" : "👁️"}
                                    </button>
                                </div>
                            </div>

                            <div className="flex items-center justify-between text-xs text-slate-600 pt-0.5">
                                <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={rememberMe}
                                        onChange={(e) => setRememberMe(e.target.checked)}
                                        className="w-4 h-4 rounded bg-white border-slate-300 text-indigo-600 focus:ring-indigo-500/20"
                                    />
                                    <span>Remember operator</span>
                                </label>
                            </div>

                            <button
                                type="submit"
                                disabled={isLoading || !username.trim() || !password}
                                className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-sm font-bold transition shadow-lg shadow-indigo-600/25 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {isLoading ? (
                                    <>
                                        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                        <span>Authorizing...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Sign In to Terminal</span>
                                        <span>→</span>
                                    </>
                                )}
                            </button>
                        </form>
                    )}

                    {/* ════════════════ METHOD 2: TWO-FACTOR VERIFICATION (OTP) ════════════════ */}
                    {authMethod === "OTP" && (
                        <div className="space-y-4">
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                                <span>Code sent to: <strong className="text-slate-900">{otpDestination || "registered device"}</strong></span>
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
                                    <span className="text-slate-700">
                                        Simulated Code: <strong className="font-mono text-indigo-700 tracking-wider">{otpDebugCode}</strong>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const digits = otpDebugCode.slice(0, 6).split("");
                                            setOtpDigits(digits);
                                            submitOtpCode(otpDebugCode);
                                        }}
                                        className="text-xs text-indigo-600 hover:text-indigo-700 font-bold underline cursor-pointer"
                                    >
                                        Auto-fill
                                    </button>
                                </div>
                            )}

                            {/* 6-Digit Segmented PIN Input */}
                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-slate-700 block text-center">
                                    Enter 6-Digit Code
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
                                            className="w-12 h-14 text-center text-xl font-mono font-bold rounded-xl bg-white border border-slate-300 text-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 transition shadow-inner"
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                                <span>Didn't receive code?</span>
                                {otpCooldown > 0 ? (
                                    <span className="text-slate-500 font-mono">Resend in {otpCooldown}s</span>
                                ) : (
                                    <button
                                        type="button"
                                        disabled={isRequestingOtp}
                                        onClick={handleResendOtp}
                                        className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                        {isRequestingOtp ? "Sending..." : "Resend Passcode"}
                                    </button>
                                )}
                            </div>

                            <button
                                type="button"
                                disabled={isVerifyingOtp || otpDigits.some((d) => !d)}
                                onClick={() => submitOtpCode(otpDigits.join(""))}
                                className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20"
                            >
                                {isVerifyingOtp ? (
                                    <>
                                        <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                        <span>Verifying Passcode...</span>
                                    </>
                                ) : (
                                    <>
                                        <span>Verify & Sign In</span>
                                        <span>→</span>
                                    </>
                                )}
                            </button>
                        </div>
                    )}

                    {/* ════════════════ METHOD 3: BIOMETRIC FACE ID ════════════════ */}
                    {authMethod === "FACE_ID" && (
                        <div className="space-y-4">
                            <div className="relative rounded-2xl overflow-hidden bg-black border border-slate-800 aspect-[4/3] flex items-center justify-center shadow-inner">
                                <video
                                    ref={videoRef}
                                    autoPlay
                                    playsInline
                                    muted
                                    className="w-full h-full object-cover transform -scale-x-100"
                                />
                                <canvas ref={hiddenCanvasRef} className="hidden" />

                                {/* High-Tech Biometric HUD Scanner Overlay */}
                                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                                    {/* Corner brackets */}
                                    <div className="w-44 h-44 border-2 border-dashed border-indigo-400/40 rounded-3xl relative flex items-center justify-center">
                                        <div className="absolute -top-1 -left-1 w-4 h-4 border-t-2 border-l-2 border-indigo-400" />
                                        <div className="absolute -top-1 -right-1 w-4 h-4 border-t-2 border-r-2 border-indigo-400" />
                                        <div className="absolute -bottom-1 -left-1 w-4 h-4 border-b-2 border-l-2 border-indigo-400" />
                                        <div className="absolute -bottom-1 -right-1 w-4 h-4 border-b-2 border-r-2 border-indigo-400" />

                                        {/* Sweeping scan radar line */}
                                        {cameraActive && (
                                            <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-indigo-400 to-transparent absolute animate-[bounce_2s_infinite]" />
                                        )}
                                    </div>
                                </div>

                                {/* Status Pill on Video */}
                                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur-sm border border-slate-700/80 text-[10px] font-semibold text-slate-300 flex items-center gap-1.5">
                                    <span className={`w-2 h-2 rounded-full ${cameraActive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
                                    <span>{cameraActive ? "Biometric Optical Feed Live" : "Initializing Optical Sensor..."}</span>
                                </div>
                            </div>

                            {cameraError && (
                                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300">
                                    {cameraError}
                                </div>
                            )}

                            <div className="space-y-2">
                                <button
                                    type="button"
                                    disabled={!cameraActive || isScanning}
                                    onClick={handleFaceScan}
                                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white text-sm font-bold transition disabled:opacity-40 cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
                                >
                                    {isScanning ? (
                                        <>
                                            <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                            <span>Analyzing Facial Geometry...</span>
                                        </>
                                    ) : (
                                        <>
                                            <span>Scan Face & Authorize</span>
                                            <span>👁️</span>
                                        </>
                                    )}
                                </button>
                                <p className="text-[11px] text-center text-slate-500">
                                    Position your face squarely within the reticle. Threshold: 78% L2 Euclidean.
                                </p>
                            </div>
                        </div>
                    )}
                </div>
            </main>

            {/* Reassuring Footer with Live Status */}
            <footer className="w-full max-w-md pb-4 sm:pb-8 flex flex-col items-center gap-1 text-center text-xs text-slate-500 relative z-10">
                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-600">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>CBS Core Service: Online</span>
                    <span>•</span>
                    <span>Latency: 28ms</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                    Doez Core Banking System · Authorized Operator Gateway · SOC 2 Compliant
                </p>
            </footer>
        </div>
    );
};
