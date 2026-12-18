import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { AuthAPI, type LoginPayload, type TokenResponse } from "../api/auth";
import { AuthContext } from "./auth-types";
import type { UserInfo } from "../api/auth";
import { InactivityWarningModal } from "../components/InactivityWarningModal";
import { LanguageProvider } from "./LanguageContext";

export const AuthProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
    const navigate = useNavigate();
    const [token, setToken] = useState<string | null>(() => localStorage.getItem("access_token"));
    const [user, setUser] = useState<UserInfo | null>(null);
    const [isLoading, setIsLoading] = useState<boolean>(() => !!localStorage.getItem("access_token"));

    // Inactivity State
    const [isIdleWarningOpen, setIsIdleWarningOpen] = useState(false);
    const [idleSecondsRemaining, setIdleSecondsRemaining] = useState(60);
    const lastActivityRef = useRef<number>(Date.now());
    const isWarningOpenRef = useRef<boolean>(false);

    // Keep ref in sync
    useEffect(() => {
        isWarningOpenRef.current = isIdleWarningOpen;
    }, [isIdleWarningOpen]);

    const logout = useCallback((reason?: string) => {
        const refreshToken = localStorage.getItem("refresh_token") ?? undefined;
        if (token) {
            AuthAPI.logout(refreshToken).catch(() => {});
        }
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("cbs_last_activity");
        setToken(null);
        setUser(null);
        setIsLoading(false);
        setIsIdleWarningOpen(false);

        const target = reason === "inactivity" ? "/login?reason=inactivity" : "/login";
        if (!(sessionStorage.getItem("doez_active_route") || "").startsWith("/login")) {
            navigate(target, { replace: true });
        }
    }, [token, navigate]);

    const touchActivity = useCallback(() => {
        const now = Date.now();
        lastActivityRef.current = now;
        try {
            localStorage.setItem("cbs_last_activity", String(now));
        } catch {
            // ignore localStorage quota errors
        }

        if (isWarningOpenRef.current) {
            setIsIdleWarningOpen(false);
            if (token) {
                AuthAPI.touchSession().catch(() => {});
            }
        }
    }, [token]);

    const refreshUser = useCallback(async () => {
        if (!token) return;
        try {
            const profile = await AuthAPI.getMe(true);
            setUser(profile);
        } catch {
            // Ignore temporary network blips during background refresh
        }
    }, [token]);

    // Active session bootstrap and permission polling
    useEffect(() => {
        let isMounted = true;
        if (!token) {
            setIsLoading(false);
            return;
        }

        // Initialize last activity timestamp
        const storedActivity = localStorage.getItem("cbs_last_activity");
        if (!storedActivity) {
            localStorage.setItem("cbs_last_activity", String(Date.now()));
        } else {
            lastActivityRef.current = Number(storedActivity) || Date.now();
        }

        setIsLoading(true);
        AuthAPI.getMe()
            .then((profile) => {
                if (isMounted) {
                    setUser(profile);
                    setIsLoading(false);
                }
            })
            .catch((err) => {
                if (isMounted) {
                    const statusCode = err?.response?.status;
                    // Only log out if token is explicitly invalid (401 Unauthorized).
                    // Do not log out on 503 / 502 / network connection resets during server reloads.
                    if (statusCode === 401) {
                        const refreshToken = localStorage.getItem("refresh_token");
                        if (!refreshToken) {
                            logout();
                        }
                    } else if (statusCode === 503 || statusCode === 502 || !statusCode) {
                        // Backend was temporarily reloading. Auto-retry session restore quietly
                        setTimeout(() => {
                            if (isMounted) {
                                refreshUser();
                            }
                        }, 1500);
                    }
                    setIsLoading(false);
                }
            });

        // Real-time Permission Sync: poll periodically and on window focus (paused when warning open)
        const syncInterval = setInterval(() => {
            if (token && document.visibilityState === "visible" && !isWarningOpenRef.current) {
                refreshUser();
            }
        }, 15000);

        const onFocus = () => {
            if (token && !isWarningOpenRef.current) refreshUser();
        };
        window.addEventListener("focus", onFocus);

        return () => {
            isMounted = false;
            clearInterval(syncInterval);
            window.removeEventListener("focus", onFocus);
        };
    }, [token, refreshUser, logout]);

    // Inactivity and Idle Detection System
    useEffect(() => {
        if (!token) return;

        // Determine configured timeout
        const expiryMinutes = user?.token_expiry_minutes || 60;
        const timeoutSeconds = Math.max(60, expiryMinutes * 60);
        const warningThresholdSeconds = Math.min(60, Math.floor(timeoutSeconds / 4));

        const handleUserAction = () => {
            const now = Date.now();
            // If warning modal is open, any action resets immediately
            if (isWarningOpenRef.current) {
                touchActivity();
                return;
            }
            // Throttle regular interaction updates to once per 1.5 seconds
            if (now - lastActivityRef.current >= 1500) {
                lastActivityRef.current = now;
                try {
                    localStorage.setItem("cbs_last_activity", String(now));
                } catch {
                    // ignore
                }
            }
        };

        // Listen for activity events across window
        const events = ["mousedown", "mousemove", "keydown", "touchstart", "scroll", "wheel"];
        events.forEach((evt) => {
            window.addEventListener(evt, handleUserAction, { passive: true });
        });

        // Multi-tab synchronization via localStorage events
        const handleStorageChange = (e: StorageEvent) => {
            if (e.key === "cbs_last_activity" && e.newValue) {
                const ts = Number(e.newValue);
                if (ts > lastActivityRef.current) {
                    lastActivityRef.current = ts;
                    if (isWarningOpenRef.current) {
                        setIsIdleWarningOpen(false);
                    }
                }
            } else if (e.key === "access_token" && !e.newValue) {
                // Logged out in another tab
                logout();
            }
        };
        window.addEventListener("storage", handleStorageChange);

        // Listen for axios interceptor session expired signals
        const handleSessionExpired = (e: any) => {
            const reason = e?.detail?.reason || "expired";
            logout(reason);
        };
        window.addEventListener("cbs:session-expired", handleSessionExpired);

        // Countdown interval checking idle status every 1 second
        const idleCheckTimer = setInterval(() => {
            const stored = localStorage.getItem("cbs_last_activity");
            const effectiveLastActivity = stored ? Number(stored) || lastActivityRef.current : lastActivityRef.current;
            const elapsedSeconds = Math.floor((Date.now() - effectiveLastActivity) / 1000);
            const remaining = timeoutSeconds - elapsedSeconds;

            if (remaining <= 0) {
                // Inactivity threshold reached -> Auto logout immediately!
                logout("inactivity");
            } else if (remaining <= warningThresholdSeconds) {
                // Within warning window -> Show interactive countdown warning modal
                setIsIdleWarningOpen(true);
                setIdleSecondsRemaining(remaining);
            } else {
                if (isWarningOpenRef.current) {
                    setIsIdleWarningOpen(false);
                }
            }
        }, 1000);

        return () => {
            events.forEach((evt) => {
                window.removeEventListener(evt, handleUserAction);
            });
            window.removeEventListener("storage", handleStorageChange);
            window.removeEventListener("cbs:session-expired", handleSessionExpired);
            clearInterval(idleCheckTimer);
        };
    }, [token, user?.token_expiry_minutes, touchActivity, logout]);

    const login = async (payload: LoginPayload): Promise<TokenResponse> => {
        try {
            const data = await AuthAPI.login(payload);
            if (data.requires_otp) {
                return data;
            }
            if (data.access_token) {
                const now = Date.now();
                localStorage.setItem("access_token", data.access_token);
                localStorage.setItem("cbs_last_activity", String(now));
                lastActivityRef.current = now;

                if (data.refresh_token) {
                    localStorage.setItem("refresh_token", data.refresh_token);
                }
                setToken(data.access_token);
                try {
                    const profile = await AuthAPI.getMe();
                    setUser(profile);
                } catch {
                    setUser({
                        id: data.user_id,
                        username: data.username,
                        email: null,
                        is_active: true,
                        roles: [],
                        institution_id: data.institution_id,
                    });
                }
            }
            return data;
        } finally {
            setIsLoading(false);
        }
    };

    const loginWithOTP = async (payload: import("../api/auth").OTPLoginPayload): Promise<TokenResponse> => {
        try {
            const data = await AuthAPI.loginWithOTP(payload);
            const now = Date.now();
            localStorage.setItem("access_token", data.access_token);
            localStorage.setItem("cbs_last_activity", String(now));
            lastActivityRef.current = now;

            if (data.refresh_token) {
                localStorage.setItem("refresh_token", data.refresh_token);
            }
            setToken(data.access_token);
            try {
                const profile = await AuthAPI.getMe();
                setUser(profile);
            } catch {
                setUser({
                    id: data.user_id,
                    username: data.username,
                    email: null,
                    is_active: true,
                    roles: [],
                    institution_id: data.institution_id,
                });
            }
            return data;
        } finally {
            setIsLoading(false);
        }
    };

    const loginWithFace = async (payload: import("../api/auth").FaceLoginPayload): Promise<TokenResponse> => {
        try {
            const data = await AuthAPI.loginWithFace(payload);
            const now = Date.now();
            localStorage.setItem("access_token", data.access_token);
            localStorage.setItem("cbs_last_activity", String(now));
            lastActivityRef.current = now;

            if (data.refresh_token) {
                localStorage.setItem("refresh_token", data.refresh_token);
            }
            setToken(data.access_token);
            try {
                const profile = await AuthAPI.getMe();
                setUser(profile);
            } catch {
                setUser({
                    id: data.user_id,
                    username: data.username,
                    email: null,
                    is_active: true,
                    roles: [],
                    institution_id: data.institution_id,
                });
            }
            return data;
        } finally {
            setIsLoading(false);
        }
    };

    const expiryMinutes = user?.token_expiry_minutes || 60;
    const timeoutSeconds = Math.max(60, expiryMinutes * 60);
    const warningThresholdSeconds = Math.min(60, Math.floor(timeoutSeconds / 4));

    return (
        <AuthContext.Provider
            value={{
                token,
                user,
                isAuthenticated: !!token && !!user,
                isLoading,
                login,
                loginWithOTP,
                loginWithFace,
                logout,
                refreshUser,
                touchActivity,
                isIdleWarningOpen,
                idleSecondsRemaining,
                dismissIdleWarning: touchActivity,
            }}
        >
            <LanguageProvider>
                {children}
                <InactivityWarningModal
                    isOpen={isIdleWarningOpen && !!token}
                    secondsRemaining={idleSecondsRemaining}
                    totalWarningSeconds={warningThresholdSeconds}
                    onStayLoggedIn={touchActivity}
                    onLogout={() => logout("manual")}
                />
            </LanguageProvider>
        </AuthContext.Provider>
    );
};
