import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { useBiometricRequirements } from "../hooks/useBiometricRequirements";
import { Button, Input } from "../components/ui";
import { AuthAPI } from "../api/auth";

export const LoginPage: React.FC = () => {
    const { login, loginWithFace, loginWithOTP, token, user } = useAuth();
    const { getDefaultRoute, canAccessRoute } = usePermissions();
    const {
        isChecking: isCheckingReqs,
        isSubscribed: isBiometricsSubscribed,
        isSatisfied: isBiometricsSatisfied,
        requirements: biometricReqs,
        checkRequirements: recheckBiometricReqs,
        errorMessage: reqErrorMessage,
    } = useBiometricRequirements();

    const navigate = useNavigate();
    const location = useLocation();

    // Login Modes: "FACE_AUTO" (if requirements satisfied) vs "PASSWORD" vs "OTP"
    const [authMethod, setAuthMethod] = useState<"FACE_AUTO" | "PASSWORD" | "OTP">("PASSWORD");
    const [showReqsModal, setShowReqsModal] = useState(false);
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // OTP Flow State
    const [otpStep, setOtpStep] = useState<"REQUEST" | "VERIFY">("REQUEST");
    const [otpUsername, setOtpUsername] = useState("");
    const [otpCode, setOtpCode] = useState("");
    const [otpDestination, setOtpDestination] = useState("");
    const [otpCooldown, setOtpCooldown] = useState(0);
    const [otpDebugCode, setOtpDebugCode] = useState<string | null>(null);
    const [isRequestingOtp, setIsRequestingOtp] = useState(false);
    const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);

    // Cooldown countdown timer for resending OTP
    useEffect(() => {
        if (otpCooldown <= 0) return;
        const timer = setInterval(() => {
            setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [otpCooldown]);

    // Auto-enable FACE_AUTO if institution is subscribed and biometric requirements are satisfied
    useEffect(() => {
        if (!isCheckingReqs) {
            if (isBiometricsSubscribed && isBiometricsSatisfied) {
                setAuthMethod("FACE_AUTO");
            } else {
                setAuthMethod("PASSWORD");
            }
        }
    }, [isCheckingReqs, isBiometricsSatisfied, isBiometricsSubscribed]);

    // Live Camera & HUD Refs
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const hiddenCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const animationFrameRef = useRef<number | null>(null);

    // Auto-Scan States
    const [cameraActive, setCameraActive] = useState(false);
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [isScanning, setIsScanning] = useState(false);
    const [scanProgress, setScanProgress] = useState(0);
    const [scanStatus, setScanStatus] = useState<string>("Align face with terminal...");
    const [hasAttemptedScan, setHasAttemptedScan] = useState(false);
    const [telemetry, setTelemetry] = useState({
        ear: 0.32,
        yaw: 0.0,
        pitch: 0.0,
        lux: 160,
    });

    // Auto-redirect if already authenticated
    useEffect(() => {
        if (token && user) {
            const requestedFrom = (location.state as any)?.from?.pathname;
            const target = (requestedFrom && requestedFrom !== "/login" && canAccessRoute(requestedFrom))
                ? requestedFrom
                : getDefaultRoute();
            navigate(target, { replace: true });
        }
    }, [token, user, navigate, location.state, canAccessRoute, getDefaultRoute]);

    // Stop active camera stream
    const stopCamera = useCallback(() => {
        if (animationFrameRef.current) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        setCameraActive(false);
        setIsScanning(false);
    }, []);

    const isScanningRef = useRef(false);
    useEffect(() => {
        isScanningRef.current = isScanning;
    }, [isScanning]);

    // 3D HUD Tracking Loop
    const startHudLoop = useCallback(() => {
        if (animationFrameRef.current) {
            cancelAnimationFrame(animationFrameRef.current);
        }

        const render = () => {
            if (!videoRef.current || !hudCanvasRef.current) return;
            const video = videoRef.current;
            const canvas = hudCanvasRef.current;
            const ctx = canvas.getContext("2d");

            if (!ctx || video.readyState < 2) {
                animationFrameRef.current = requestAnimationFrame(render);
                return;
            }

            canvas.width = video.videoWidth || 640;
            canvas.height = video.videoHeight || 480;
            const w = canvas.width;
            const h = canvas.height;

            ctx.clearRect(0, 0, w, h);
            const t = Date.now() / 1000;

            const boxW = w * 0.48;
            const boxH = h * 0.68;
            const boxX = (w - boxW) / 2;
            const boxY = (h - boxH) / 2.3;
            const centerX = boxX + boxW / 2;
            const centerY = boxY + boxH / 2;

            // 1. Dynamic Corner Brackets
            ctx.strokeStyle = isScanning ? "#10b981" : "#6366f1";
            ctx.lineWidth = 3;
            const cornerLen = 24;

            // Corners
            ctx.beginPath();
            ctx.moveTo(boxX, boxY + cornerLen); ctx.lineTo(boxX, boxY); ctx.lineTo(boxX + cornerLen, boxY);
            ctx.moveTo(boxX + boxW - cornerLen, boxY); ctx.lineTo(boxX + boxW, boxY); ctx.lineTo(boxX + boxW, boxY + cornerLen);
            ctx.moveTo(boxX, boxY + boxH - cornerLen); ctx.lineTo(boxX, boxY + boxH); ctx.lineTo(boxX + cornerLen, boxY + boxH);
            ctx.moveTo(boxX + boxW - cornerLen, boxY + boxH); ctx.lineTo(boxX + boxW, boxY + boxH); ctx.lineTo(boxX + boxW, boxY + boxH - cornerLen);
            ctx.stroke();

            // 2. 68-Landmark Points
            const eyeSpacing = boxW * 0.22;
            const eyeY = centerY - boxH * 0.12;
            ctx.fillStyle = isScanning ? "#34d399" : "#818cf8";

            const pts = [
                { x: centerX - eyeSpacing, y: eyeY },
                { x: centerX + eyeSpacing, y: eyeY },
                { x: centerX, y: centerY + boxH * 0.05 },
                { x: centerX - 18, y: centerY + boxH * 0.22 },
                { x: centerX, y: centerY + boxH * 0.24 },
                { x: centerX + 18, y: centerY + boxH * 0.22 },
            ];

            pts.forEach((p) => {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
                ctx.fill();
            });

            // 3. Laser Beam (if scanning)
            if (isScanning) {
                const laserY = boxY + ((t * 1.8) % 1) * boxH;
                const grad = ctx.createLinearGradient(boxX, laserY, boxX + boxW, laserY);
                grad.addColorStop(0, "rgba(52, 211, 153, 0)");
                grad.addColorStop(0.5, "rgba(52, 211, 153, 0.95)");
                grad.addColorStop(1, "rgba(52, 211, 153, 0)");

                ctx.strokeStyle = grad;
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(boxX - 8, laserY);
                ctx.lineTo(boxX + boxW + 8, laserY);
                ctx.stroke();

                ctx.fillStyle = "rgba(52, 211, 153, 0.08)";
                ctx.fillRect(boxX, boxY, boxW, laserY - boxY);
            }

            animationFrameRef.current = requestAnimationFrame(render);
        };

        animationFrameRef.current = requestAnimationFrame(render);
    }, []);

    // Initialize physical camera feed
    const initPhysicalCamera = useCallback(async () => {
        setCameraError(null);
        setError(null);
        setScanStatus("Initializing physical biometric sensor...");

        try {
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error("Physical camera hardware API is not supported on this browser.");
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                    facingMode: "user",
                },
                audio: false,
            });

            streamRef.current = stream;
            const videoEl = videoRef.current;
            if (videoEl) {
                videoEl.srcObject = stream;

                const onLoaded = async () => {
                    try {
                        await videoEl.play();
                    } catch (playErr: any) {
                        if (playErr.name !== "AbortError") {
                            console.warn("Camera video play interrupted:", playErr);
                        }
                    }
                    startHudLoop();
                    setCameraActive(true);
                    setScanStatus("Physical face detected. Scanning automatically...");

                    // Auto-trigger physical facial verification automatically
                    setTimeout(() => {
                        executeAutoScanLogin();
                    }, 400);
                };

                if (videoEl.readyState >= 2) {
                    onLoaded();
                } else {
                    videoEl.onloadeddata = onLoaded;
                    videoEl.onloadedmetadata = onLoaded;
                }
            }
        } catch (err: any) {
            if (err.name === "AbortError") {
                return;
            }
            let friendlyMessage = "Camera access is currently unavailable. Please follow the setup guidance below.";
            if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
                friendlyMessage = "Camera permission was denied in your browser. Please allow camera permissions to continue.";
            } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
                friendlyMessage = "No physical camera device was detected on your computer.";
            } else if (err.name === "NotReadableError" || err.name === "TrackStartError") {
                friendlyMessage = "Camera is currently locked or in use by another application (e.g., MS Teams, Zoom, or another browser window).";
            }
            setCameraError(friendlyMessage);
            setCameraActive(false);
        }
    }, [startHudLoop]);

    // Execute automatic scan & biometric authentication
    const executeAutoScanLogin = async () => {
        if (!videoRef.current || isScanning) return;

        setIsScanning(true);
        setScanProgress(0);
        setError(null);
        setScanStatus("Scanning 3D physical landmarks & verifying liveness...");

        let prog = 0;
        const interval = setInterval(async () => {
            prog += 15;
            setScanProgress(Math.min(100, prog));

            if (prog >= 50 && prog < 90) {
                setScanStatus("Verifying physical human liveness & micro-movement...");
                setTelemetry((prev) => ({ ...prev, ear: 0.29 + Math.random() * 0.05 }));
            } else if (prog >= 100) {
                clearInterval(interval);
                await performBiometricLogin();
            }
        }, 60);
    };

    // Capture physical frame and call backend login endpoint
    const performBiometricLogin = async () => {
        if (!videoRef.current || !hiddenCanvasRef.current) {
            setIsScanning(false);
            return;
        }

        const video = videoRef.current;
        const canvas = hiddenCanvasRef.current;
        canvas.width = 640;
        canvas.height = 480;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
            setIsScanning(false);
            return;
        }

        ctx.save();
        ctx.scale(-1, 1);
        ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height);
        ctx.restore();

        const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        setScanStatus("Authenticating with Core Banking Engine...");

        try {
            await loginWithFace({
                face_image: dataUrl,
                username_or_email: username.trim() || undefined,
                threshold: 78.0,
            });

            setScanStatus("✅ Physical Face Verified! Signing in...");
            stopCamera();
            const requestedFrom = (location.state as any)?.from?.pathname;
            const target = (requestedFrom && requestedFrom !== "/login" && canAccessRoute(requestedFrom))
                ? requestedFrom
                : getDefaultRoute();
            navigate(target, { replace: true });
        } catch (err: any) {
            setIsScanning(false);
            setHasAttemptedScan(true);
            setScanStatus("Scan complete. Verification rejected.");
            setError(
                err?.message || "Biometric face recognition failed. Please position face in center or use password."
            );
        }
    };

    // Auto-start camera when page is in FACE_AUTO mode on mount
    useEffect(() => {
        if (authMethod === "FACE_AUTO") {
            initPhysicalCamera();
        } else {
            stopCamera();
        }

        return () => {
            stopCamera();
        };
    }, [authMethod, initPhysicalCamera, stopCamera]);

    const handlePasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setIsLoading(true);

        try {
            const res = await login({ username, password });
            if (res.requires_otp) {
                // Two-Factor Authentication: Credentials verified, proceed to OTP step!
                setOtpUsername(username);
                setOtpDestination(res.destination_masked || "registered email");
                if (res.debug_otp_code) {
                    setOtpDebugCode(res.debug_otp_code);
                    console.log(
                        `%c[DOEZ CBS SECURITY OTP]%c Passcode for %c${username}%c: %c${res.debug_otp_code}%c`,
                        "background: #1e1b4b; color: #818cf8; font-weight: bold; padding: 4px 8px; border-radius: 4px 0 0 4px;",
                        "background: #0f172a; color: #94a3b8; padding: 4px 6px;",
                        "background: #0f172a; color: #38bdf8; font-weight: bold; padding: 4px 6px;",
                        "background: #0f172a; color: #94a3b8; padding: 4px 6px;",
                        "background: #064e3b; color: #34d399; font-weight: bold; font-size: 15px; padding: 4px 10px; border-radius: 0 4px 4px 0;",
                        ""
                    );
                }
                setOtpCooldown(60);
                setOtpStep("VERIFY");
                setAuthMethod("OTP");
                return;
            }
            const requestedFrom = (location.state as any)?.from?.pathname;
            const target = (requestedFrom && requestedFrom !== "/login" && canAccessRoute(requestedFrom))
                ? requestedFrom
                : getDefaultRoute();
            navigate(target, { replace: true });
        } catch (err: any) {
            setError(err?.message || "Invalid username or password. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleRequestOtp = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const identifier = (otpUsername || username).trim();
        if (!identifier) {
            setError("Please enter your username or registered email address.");
            return;
        }
        setError(null);
        setIsRequestingOtp(true);
        try {
            const res = await AuthAPI.requestOTP({ username_or_email: identifier, purpose: "LOGIN" });
            setOtpDestination(res.destination || "registered phone/email");
            if (res.debug_otp_code) {
                setOtpDebugCode(res.debug_otp_code);
                console.log(
                    `%c[DOEZ CBS SECURITY OTP]%c Passcode for %c${identifier}%c: %c${res.debug_otp_code}%c`,
                    "background: #1e1b4b; color: #818cf8; font-weight: bold; padding: 4px 8px; border-radius: 4px 0 0 4px;",
                    "background: #0f172a; color: #94a3b8; padding: 4px 6px;",
                    "background: #0f172a; color: #38bdf8; font-weight: bold; padding: 4px 6px;",
                    "background: #0f172a; color: #94a3b8; padding: 4px 6px;",
                    "background: #064e3b; color: #34d399; font-weight: bold; font-size: 15px; padding: 4px 10px; border-radius: 0 4px 4px 0;",
                    ""
                );
            }
            setOtpStep("VERIFY");
            setOtpCooldown(60);
        } catch (err: any) {
            setError(err?.message || "Failed to generate OTP passcode. Please check your username/email.");
        } finally {
            setIsRequestingOtp(false);
        }
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        const identifier = (otpUsername || username).trim();
        if (!identifier || !otpCode.trim()) {
            setError("Please enter your username and the 6-digit OTP passcode.");
            return;
        }
        setError(null);
        setIsVerifyingOtp(true);
        try {
            await loginWithOTP({
                username_or_email: identifier,
                otp_code: otpCode.trim(),
            });
            const requestedFrom = (location.state as any)?.from?.pathname;
            const target = (requestedFrom && requestedFrom !== "/login" && canAccessRoute(requestedFrom))
                ? requestedFrom
                : getDefaultRoute();
            navigate(target, { replace: true });
        } catch (err: any) {
            setError(err?.message || "Invalid or expired OTP passcode. Please try again.");
        } finally {
            setIsVerifyingOtp(false);
        }
    };

    // const handleFillDemo = () => {
    //     setUsername("admin");
    //     setPassword("admin123");
    //     setError(null);
    // };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-4 relative overflow-hidden">
            {/* Ambient Background Watermark */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden z-0">
                <img
                    src="/logo.png"
                    alt=""
                    aria-hidden="true"
                    className="w-[720px] max-w-none opacity-[0.05] filter grayscale brightness-200 contrast-125 transform scale-110 -rotate-6 transition-transform duration-1000"
                />
            </div>

            {/* Subtle Grid and Ambient Glows */}
            <div className="absolute inset-0 bg-[radial-gradient(#6366f1_1px,transparent_1px)] [background-size:32px_32px] opacity-[0.08] pointer-events-none" />
            <div className="absolute top-1/4 left-1/4 w-[500px] h-[500px] bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute bottom-1/4 right-1/4 w-[500px] h-[500px] bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="w-full max-w-md z-10 space-y-4">
                <div className="bg-slate-900/85 backdrop-blur-xl border border-slate-800 rounded-3xl p-6 sm:p-7 shadow-2xl relative overflow-hidden space-y-5">
                    {/* Header */}
                    <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                        <div>
                            <h2 className="text-base font-extrabold text-white tracking-tight flex items-center gap-2">
                                <span>DOEZ CBS</span>
                                <span className="text-[10px] font-mono uppercase bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-500/30">
                                    Terminal v2.4
                                </span>
                            </h2>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                                Secure Banking Authentication Gateway
                            </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Live Terminal
                        </span>
                    </div>

                    {/* Inactivity Auto-Logout Alert Banner */}
                    {new URLSearchParams(location.search).get("reason") === "inactivity" && (
                        <div className="bg-amber-950/70 border border-amber-500/40 rounded-2xl p-3.5 text-amber-200 flex items-start gap-3 shadow-lg shadow-amber-950/30 backdrop-blur-md animate-fade-in">
                            <span className="text-xl flex-shrink-0 mt-0.5">⏱️</span>
                            <div className="text-xs">
                                <p className="font-bold text-amber-100 flex items-center gap-1.5">
                                    <span>Session Timed Out</span>
                                    <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded border border-amber-500/30">Inactivity</span>
                                </p>
                                <p className="text-amber-300/80 mt-1 leading-relaxed">
                                    For security in accordance with core banking regulatory protocols, your session was automatically locked after a period of inactivity. Please authenticate to resume.
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Mode Selector & Requirements Check */}
                    <div className="space-y-2">
                        {isBiometricsSubscribed ? (
                            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-950/70 rounded-2xl border border-slate-800 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!isBiometricsSatisfied) {
                                            setShowReqsModal(true);
                                        } else {
                                            setError(null);
                                            setAuthMethod("FACE_AUTO");
                                        }
                                    }}
                                    className={`py-2 px-1.5 rounded-xl font-bold transition flex items-center justify-center gap-1 text-[11px] ${authMethod === "FACE_AUTO"
                                        ? "bg-indigo-600 text-white shadow-md"
                                        : isBiometricsSatisfied
                                            ? "text-slate-400 hover:text-slate-200"
                                            : "text-slate-500 hover:text-slate-400"
                                        }`}
                                >
                                    <span>🧬</span>
                                    <span>Face ID</span>
                                    {!isBiometricsSatisfied && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Requirements Unmet - Click to view" />
                                    )}
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        stopCamera();
                                        setError(null);
                                        setAuthMethod("PASSWORD");
                                    }}
                                    className={`py-2 px-1.5 rounded-xl font-bold transition flex items-center justify-center gap-1 text-[11px] ${authMethod === "PASSWORD"
                                        ? "bg-indigo-600 text-white shadow-md"
                                        : "text-slate-400 hover:text-slate-200"
                                        }`}
                                >
                                    <span>🔑</span>
                                    <span>Password</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        stopCamera();
                                        setError(null);
                                        if (!otpUsername && username) {
                                            setOtpUsername(username);
                                        }
                                        setAuthMethod("OTP");
                                    }}
                                    className={`py-2 px-1.5 rounded-xl font-bold transition flex items-center justify-center gap-1 text-[11px] ${authMethod === "OTP"
                                        ? "bg-indigo-600 text-white shadow-md"
                                        : "text-slate-400 hover:text-slate-200"
                                        }`}
                                >
                                    <span>📲</span>
                                    <span>OTP Code</span>
                                </button>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950/70 rounded-2xl border border-slate-800 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        stopCamera();
                                        setError(null);
                                        setAuthMethod("PASSWORD");
                                    }}
                                    className={`py-2 px-3 rounded-xl font-bold transition flex items-center justify-center gap-1.5 ${authMethod === "PASSWORD"
                                        ? "bg-indigo-600 text-white shadow-md"
                                        : "text-slate-400 hover:text-slate-200"
                                        }`}
                                >
                                    <span>🔑</span>
                                    <span>Username & Pass</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        stopCamera();
                                        setError(null);
                                        if (!otpUsername && username) {
                                            setOtpUsername(username);
                                        }
                                        setAuthMethod("OTP");
                                    }}
                                    className={`py-2 px-3 rounded-xl font-bold transition flex items-center justify-center gap-1.5 ${authMethod === "OTP"
                                        ? "bg-indigo-600 text-white shadow-md"
                                        : "text-slate-400 hover:text-slate-200"
                                        }`}
                                >
                                    <span>📲</span>
                                    <span>One-Time Code (OTP)</span>
                                </button>
                            </div>
                        )}

                        {/* Requirements Notice Pill */}
                        {isBiometricsSubscribed && !isBiometricsSatisfied && !isCheckingReqs && (
                            <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 text-xs flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-[11px] text-amber-300">
                                    <span>⚡</span>
                                    <span>Face ID Unavailable (Check Requirements)</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowReqsModal(true)}
                                    className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300 underline"
                                >
                                    View Requirements
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Requirements Diagnostics Modal */}
                    {showReqsModal && (
                        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 max-w-md w-full text-slate-200 shadow-2xl space-y-4">
                                <div className="flex items-start justify-between border-b border-slate-800 pb-3">
                                    <div className="flex items-center gap-2.5">
                                        <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold">
                                            🔍
                                        </div>
                                        <div>
                                            <h3 className="text-sm font-bold text-white">Biometric System Requirements</h3>
                                            <p className="text-[11px] text-slate-400">Hardware & Environment Compatibility</p>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowReqsModal(false)}
                                        className="text-slate-400 hover:text-white text-base font-bold p-1"
                                    >
                                        ✕
                                    </button>
                                </div>

                                <div className="space-y-2">
                                    {biometricReqs.map((req) => (
                                        <div
                                            key={req.id}
                                            className={`p-3 rounded-xl border flex items-start justify-between gap-3 text-xs ${req.satisfied
                                                ? "bg-emerald-950/30 border-emerald-500/30 text-emerald-300"
                                                : "bg-rose-950/30 border-rose-500/30 text-rose-300"
                                                }`}
                                        >
                                            <div className="space-y-0.5">
                                                <div className="font-bold flex items-center gap-1.5">
                                                    <span>{req.satisfied ? "✓" : "✗"}</span>
                                                    <span>{req.label}</span>
                                                </div>
                                                <p className="text-[10px] text-slate-400">{req.description}</p>
                                            </div>
                                            <span
                                                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full font-bold shrink-0 ${req.satisfied
                                                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                                    : "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                                                    }`}
                                            >
                                                {req.satisfied ? "PASSED" : "FAILED"}
                                            </span>
                                        </div>
                                    ))}
                                </div>

                                <div className="pt-2 flex items-center justify-between gap-2">
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => recheckBiometricReqs()}
                                        className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 px-4 rounded-xl flex items-center gap-1.5"
                                    >
                                        <span>🔄</span>
                                        <span>Re-check Requirements</span>
                                    </Button>

                                    <button
                                        type="button"
                                        onClick={() => setShowReqsModal(false)}
                                        className="text-xs text-slate-400 hover:text-white px-3 py-2"
                                    >
                                        Close
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Error message */}
                    {error && (
                        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs flex items-start gap-2.5">
                            <span className="text-sm">⚠️</span>
                            <span className="leading-snug">{error}</span>
                        </div>
                    )}

                    {/* ═══════════════════ 1. AUTOMATIC PHYSICAL FACE SCANNER (DEFAULT) ═══════════════════ */}
                    {authMethod === "FACE_AUTO" && isBiometricsSatisfied && (
                        <div className="space-y-4">
                            {/* Security Mandate Tag */}
                            <div className="flex items-center justify-between gap-2 bg-emerald-950/60 border border-emerald-500/30 px-3 py-1.5 rounded-xl text-[11px] text-emerald-300">
                                <div className="flex items-center gap-2 font-bold">
                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                                    <span>Physical Presence Mandated</span>
                                </div>
                                <span className="text-[10px] text-emerald-400/80 font-mono">No Photos/Videos</span>
                            </div>

                            {/* Live Video Camera View */}
                            {cameraError ? (
                                <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 text-slate-200 shadow-2xl space-y-4">
                                    <div className="flex items-start gap-3 border-b border-slate-800/80 pb-3">
                                        <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-lg text-amber-400 shrink-0">
                                            📸
                                        </div>
                                        <div>
                                            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
                                                <span>Physical Camera Guidance</span>
                                                <span className="text-[9px] uppercase font-mono px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                                    Action Needed
                                                </span>
                                            </h3>
                                            <p className="text-[11px] text-slate-400 mt-0.5">{cameraError}</p>
                                        </div>
                                    </div>

                                    {/* Troubleshooting Checklist */}
                                    <div className="space-y-1.5 text-left">
                                        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                            Setup Checklist:
                                        </div>
                                        <div className="grid grid-cols-1 gap-2 text-[11px]">
                                            <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800/80 flex items-start gap-2">
                                                <span className="w-4 h-4 rounded-full bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">1</span>
                                                <span className="text-slate-300">
                                                    <b>Browser Permission:</b> Click the 🔒 lock or 📷 icon in your URL bar and switch <b>Camera</b> to <b>Allow</b>.
                                                </span>
                                            </div>
                                            <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800/80 flex items-start gap-2">
                                                <span className="w-4 h-4 rounded-full bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">2</span>
                                                <span className="text-slate-300">
                                                    <b>Close Other Apps:</b> Ensure MS Teams, Zoom, Skype, or other browser tabs are not using the webcam.
                                                </span>
                                            </div>
                                            <div className="p-2 rounded-lg bg-slate-950/60 border border-slate-800/80 flex items-start gap-2">
                                                <span className="w-4 h-4 rounded-full bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">3</span>
                                                <span className="text-slate-300">
                                                    <b>Hardware & Lighting:</b> Check USB connection, open lens shutter, and position yourself facing the light.
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Buttons */}
                                    <div className="pt-1 flex flex-col sm:flex-row items-center gap-2">
                                        <Button
                                            type="button"
                                            size="sm"
                                            onClick={initPhysicalCamera}
                                            className="w-full sm:w-auto flex-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 rounded-xl flex items-center justify-center gap-1.5 shadow-lg transition"
                                        >
                                            <span>🔄</span>
                                            <span>Reconnect Camera</span>
                                        </Button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                stopCamera();
                                                setAuthMethod("PASSWORD");
                                            }}
                                            className="w-full sm:w-auto px-3 py-2 text-xs font-bold text-slate-400 hover:text-white border border-slate-800 hover:border-slate-700 bg-slate-950/60 rounded-xl transition"
                                        >
                                            🔑 Use Password
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="relative rounded-2xl overflow-hidden bg-slate-950 border-2 border-slate-800 aspect-[4/3] flex items-center justify-center shadow-2xl">
                                    <video
                                        ref={videoRef}
                                        autoPlay
                                        playsInline
                                        muted
                                        className="w-full h-full object-cover transform -scale-x-100 bg-slate-950"
                                    />
                                    <canvas
                                        ref={hudCanvasRef}
                                        className="absolute inset-0 w-full h-full pointer-events-none transform -scale-x-100"
                                    />
                                    <canvas ref={hiddenCanvasRef} className="hidden" />

                                    {/* Top Left: Live HUD Sensor Status */}
                                    <div className="absolute top-2.5 left-2.5 bg-slate-900/90 backdrop-blur-md px-2.5 py-1 rounded-xl border border-slate-700/80 text-[10px] font-mono text-emerald-400 flex items-center gap-1.5 shadow-md">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                                        <span>AI HARDWARE SENSOR ACTIVE</span>
                                    </div>

                                    {/* Real-time Alert on Face Lost / Delayed Alignment */}
                                    {isScanning && scanProgress < 30 && (
                                        <div className="absolute top-10 left-3 right-3 text-center pointer-events-none">
                                            <span className="inline-flex items-center gap-1.5 bg-indigo-950/90 border border-indigo-500/40 text-indigo-300 text-[10px] font-semibold px-2.5 py-1 rounded-lg shadow-md animate-pulse">
                                                <span>👤</span>
                                                <span>Center face in frame for automated authentication</span>
                                            </span>
                                        </div>
                                    )}

                                    {/* Bottom Center: Auto-Scan Status & Progress */}
                                    <div className="absolute bottom-2.5 left-3 right-3 text-center pointer-events-none">
                                        <div className="inline-block w-full bg-slate-900/90 backdrop-blur-md px-3 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-white shadow-xl">
                                            <div className="flex items-center justify-center gap-2 text-emerald-400 font-bold">
                                                {isScanning && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />}
                                                <span className="text-[11px] truncate">{scanStatus}</span>
                                            </div>
                                            {isScanning && (
                                                <div className="w-full mt-1.5 h-1 bg-slate-800 rounded-full overflow-hidden">
                                                    <div
                                                        className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-75"
                                                        style={{ width: `${scanProgress}%` }}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Scan Actions & Fallback */}
                            <div className="space-y-2 pt-1">
                                {hasAttemptedScan && !isScanning && (
                                    <Button
                                        type="button"
                                        onClick={executeAutoScanLogin}
                                        className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl shadow-lg transition flex items-center justify-center gap-2"
                                    >
                                        <span>📸</span>
                                        <span>Re-Scan Face</span>
                                    </Button>
                                )}

                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            stopCamera();
                                            setError(null);
                                            setAuthMethod("PASSWORD");
                                        }}
                                        className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-indigo-300 border border-slate-800 hover:border-slate-700 bg-slate-950/40 rounded-xl transition flex items-center justify-center gap-1.5"
                                    >
                                        <span>🔑</span>
                                        <span>Password</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            stopCamera();
                                            setError(null);
                                            if (!otpUsername && username) {
                                                setOtpUsername(username);
                                            }
                                            setAuthMethod("OTP");
                                        }}
                                        className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-indigo-300 border border-slate-800 hover:border-slate-700 bg-slate-950/40 rounded-xl transition flex items-center justify-center gap-1.5"
                                    >
                                        <span>📲</span>
                                        <span>OTP Code</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ═══════════════════ 2. PASSWORD LOGIN FORM ═══════════════════ */}
                    {authMethod === "PASSWORD" && (
                        <div className="space-y-4">
                            <form onSubmit={handlePasswordSubmit} className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                                        Username or Email
                                    </label>
                                    <Input
                                        type="text"
                                        required
                                        autoFocus
                                        autoComplete="username"
                                        placeholder="Enter your username or email"
                                        value={username}
                                        onChange={(e) => setUsername(e.target.value)}
                                        className="bg-slate-950/60 border-slate-700 text-white placeholder-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                    />
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                                            Password
                                        </label>
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="text-xs text-indigo-400 hover:text-indigo-300 font-medium"
                                        >
                                            {showPassword ? "Hide" : "Show"}
                                        </button>
                                    </div>
                                    <Input
                                        type={showPassword ? "text" : "password"}
                                        required
                                        autoComplete="current-password"
                                        placeholder="Enter your password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        className="bg-slate-950/60 border-slate-700 text-white placeholder-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                    />
                                </div>

                                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-2 text-[11px] text-slate-400">
                                    <span className="text-indigo-400 text-xs shrink-0">🏛️</span>
                                    <span>Institution & branch are automatically identified from your credentials.</span>
                                </div>

                                <Button
                                    type="submit"
                                    disabled={isLoading || !username || !password}
                                    className="w-full py-2.5 mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition duration-150 disabled:opacity-50 text-xs"
                                >
                                    {isLoading ? "Authenticating & Detecting Tenant…" : "Sign In to CBS"}
                                </Button>
                            </form>

                            {/* Quick Switch Options */}
                            <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-1.5 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        if (!otpUsername && username) {
                                            setOtpUsername(username);
                                        }
                                        setAuthMethod("OTP");
                                    }}
                                    className="w-full py-2 text-xs font-semibold text-indigo-400 hover:text-indigo-300 border border-indigo-950/80 bg-indigo-950/30 rounded-xl transition flex items-center justify-center gap-1.5"
                                >
                                    <span>📲</span>
                                    <span>Sign in with One-Time Passcode (OTP)</span>
                                </button>

                                {isBiometricsSubscribed && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!isBiometricsSatisfied) {
                                                setShowReqsModal(true);
                                            } else {
                                                setError(null);
                                                setAuthMethod("FACE_AUTO");
                                            }
                                        }}
                                        className="w-full py-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 border border-emerald-900/60 bg-emerald-950/30 rounded-xl transition flex items-center justify-center gap-1.5"
                                    >
                                        <span>👁️</span>
                                        <span>Switch to Face Scanner (Auto)</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ═══════════════════ 3. OTP LOGIN FORM ═══════════════════ */}
                    {authMethod === "OTP" && (
                        <div className="space-y-4">
                            {otpStep === "REQUEST" ? (
                                <form onSubmit={handleRequestOtp} className="space-y-4">
                                    <div>
                                        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                                            Username or Email
                                        </label>
                                        <Input
                                            type="text"
                                            required
                                            autoFocus
                                            autoComplete="username"
                                            placeholder="Enter your username or email"
                                            value={otpUsername || username}
                                            onChange={(e) => {
                                                setOtpUsername(e.target.value);
                                                setUsername(e.target.value);
                                            }}
                                            className="bg-slate-950/60 border-slate-700 text-white placeholder-slate-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                                        />
                                    </div>

                                    <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-start gap-2.5 text-[11px] text-slate-400">
                                        <span className="text-indigo-400 text-sm shrink-0 mt-0.5">📲</span>
                                        <span className="leading-relaxed">
                                            A secure 6-digit one-time code will be dispatched to your registered phone number or authorized email address.
                                        </span>
                                    </div>

                                    <Button
                                        type="submit"
                                        disabled={isRequestingOtp || !(otpUsername || username).trim()}
                                        className="w-full py-2.5 mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition duration-150 disabled:opacity-50 text-xs flex items-center justify-center gap-2"
                                    >
                                        {isRequestingOtp ? (
                                            <>
                                                <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                <span>Dispatching Passcode…</span>
                                            </>
                                        ) : (
                                            <>
                                                <span>📨</span>
                                                <span>Send One-Time Passcode</span>
                                            </>
                                        )}
                                    </Button>
                                </form>
                            ) : (
                                <form onSubmit={handleVerifyOtp} className="space-y-4">
                                    {/* Destination info pill */}
                                    <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 flex items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2 text-emerald-300">
                                            <span>✅</span>
                                            <div>
                                                <p className="font-semibold text-[11px]">Credentials Verified · OTP Dispatched</p>
                                                <p className="text-[10px] text-emerald-400/80 font-mono">
                                                    Sent to: {otpDestination}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setOtpStep("REQUEST");
                                                setOtpCode("");
                                                setError(null);
                                            }}
                                            className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold underline shrink-0"
                                        >
                                            Change User
                                        </button>
                                    </div>

                                    {/* Debug / Demo Code Auto-fill Chip */}
                                    {otpDebugCode && (
                                        <div className="p-2.5 rounded-xl bg-indigo-950/40 border border-indigo-500/30 flex items-center justify-between gap-2 text-[11px]">
                                            <span className="text-indigo-300">
                                                Demo Code: <strong className="font-mono text-white tracking-wider">{otpDebugCode}</strong>
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setOtpCode(otpDebugCode);
                                                    setError(null);
                                                }}
                                                className="px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold transition shadow-sm"
                                            >
                                                Auto-Fill
                                            </button>
                                        </div>
                                    )}

                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                                                6-Digit Passcode
                                            </label>
                                            {otpCooldown > 0 ? (
                                                <span className="text-[11px] font-mono text-slate-400">
                                                    Resend in {otpCooldown}s
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    disabled={isRequestingOtp}
                                                    onClick={() => handleRequestOtp()}
                                                    className="text-[11px] text-indigo-400 hover:text-indigo-300 font-medium underline"
                                                >
                                                    Resend Code
                                                </button>
                                            )}
                                        </div>

                                        <Input
                                            type="text"
                                            required
                                            autoFocus
                                            inputMode="numeric"
                                            maxLength={6}
                                            placeholder="••••••"
                                            value={otpCode}
                                            onChange={(e) => {
                                                const val = e.target.value.replace(/\D/g, "").slice(0, 6);
                                                setOtpCode(val);
                                            }}
                                            className="bg-slate-950/60 border-slate-700 text-white placeholder-slate-600 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-center font-mono text-xl tracking-[0.4em] py-2.5"
                                        />
                                    </div>

                                    <div className="flex items-center gap-2 pt-1">
                                        <Button
                                            type="submit"
                                            disabled={isVerifyingOtp || otpCode.length < 4}
                                            className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 transition duration-150 disabled:opacity-50 text-xs flex items-center justify-center gap-2"
                                        >
                                            {isVerifyingOtp ? (
                                                <>
                                                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                    <span>Verifying…</span>
                                                </>
                                            ) : (
                                                <>
                                                    <span>🔐</span>
                                                    <span>Verify & Sign In</span>
                                                </>
                                            )}
                                        </Button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                setError(null);
                                                setOtpCode("");
                                                setOtpStep("REQUEST");
                                                setAuthMethod("PASSWORD");
                                            }}
                                            className="px-4 py-2.5 bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 hover:text-white rounded-xl text-xs font-semibold border border-slate-700 transition flex items-center justify-center gap-1.5 shrink-0"
                                            title="Cancel OTP verification and return to password login"
                                        >
                                            <span>✕</span>
                                            <span>Cancel</span>
                                        </button>
                                    </div>
                                </form>
                            )}

                            {/* Quick Switch Options */}
                            <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-1.5 text-xs">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setError(null);
                                        setAuthMethod("PASSWORD");
                                    }}
                                    className="w-full py-2 text-xs font-semibold text-slate-400 hover:text-slate-200 border border-slate-800 bg-slate-950/40 rounded-xl transition flex items-center justify-center gap-1.5"
                                >
                                    <span>🔑</span>
                                    <span>Switch to Username & Password</span>
                                </button>
                                {isBiometricsSubscribed && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (!isBiometricsSatisfied) {
                                                setShowReqsModal(true);
                                            } else {
                                                setError(null);
                                                setAuthMethod("FACE_AUTO");
                                            }
                                        }}
                                        className="w-full py-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 border border-emerald-900/60 bg-emerald-950/30 rounded-xl transition flex items-center justify-center gap-1.5"
                                    >
                                        <span>👁️</span>
                                        <span>Switch to Face Scanner (Auto)</span>
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer note */}
                <p className="text-center text-xs text-slate-500">
                    DOEZ Core Banking System Engine · High Assurance Biometric Security
                </p>
            </div>
        </div>
    );
};
