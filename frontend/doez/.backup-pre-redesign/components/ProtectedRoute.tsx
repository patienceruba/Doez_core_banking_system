import React from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../context";
import { usePermissions, ROUTE_MODULE_MAP } from "../hooks/usePermissions";
import { LicensingAPI } from "../api/licensing";
import { InstitutionAPI } from "../api/institution";
import { Spinner } from "./ui";

interface ProtectedRouteProps {
    children: React.ReactNode;
    requiredPermissions?: string | string[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
    children,
    requiredPermissions,
}) => {
    const { token, isLoading, user, logout } = useAuth();
    const { canAccessRoute, hasAnyPermission, getDefaultRoute, isAdmin, departmentName, isModuleSubscribed } = usePermissions();
    const location = useLocation();
    const navigate = useNavigate();

    // Fetch institutions list to resolve effective tenant
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
        enabled: Boolean(token),
        staleTime: 30000,
    });

    // Check Institution License Status in Real-Time
    const institutionId = user?.institution_id || institutions[0]?.id;
    const { data: licenseStatus, isLoading: isLicenseLoading } = useQuery({
        queryKey: ["licensing-status", institutionId],
        queryFn: () => (institutionId ? LicensingAPI.getStatus(institutionId) : Promise.resolve(null)),
        enabled: Boolean(institutionId),
        staleTime: 10000,
    });

    if (isLoading || (token && !user) || (token && institutionId && isLicenseLoading)) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-transparent text-slate-900">
                <Spinner label="Verifying security credentials & system license..." sublabel="Doez Solution · Core Banking System" />
            </div>
        );
    }

    if (!token) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    // STRICT FAIL-CLOSED LICENSE ENFORCEMENT:
    // No license = No access to any core banking operations, institutions, or data.
    const isLicensed = Boolean(
        licenseStatus &&
        licenseStatus.is_licensed &&
        licenseStatus.signature_valid &&
        licenseStatus.hardware_fingerprint_match &&
        licenseStatus.status_code !== "EXPIRED" &&
        licenseStatus.status_code !== "UNLICENSED" &&
        licenseStatus.status_code !== "INVALID"
    );

    if (!isLicensed && location.pathname !== "/licensing") {
        return (
            <div className="min-h-screen w-full bg-[#0b1230] flex items-center justify-center p-6 text-slate-100 font-sans">
                <div className="max-w-xl w-full bg-[#131c3f] border border-rose-500/40 rounded-3xl p-8 shadow-2xl relative overflow-hidden text-center space-y-6">
                    {/* Background glow accent */}
                    <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-64 bg-rose-600/20 blur-3xl rounded-full pointer-events-none" />

                    {/* Lockout Icon */}
                    <div className="w-20 h-20 mx-auto rounded-3xl bg-rose-500/10 border-2 border-rose-500/40 flex items-center justify-center text-4xl text-rose-400 shadow-xl shadow-rose-950/50 animate-pulse">
                        🔒
                    </div>

                    <div>
                        <span className="text-[11px] font-black uppercase tracking-widest text-rose-400 bg-rose-950/80 px-3 py-1 rounded-full border border-rose-500/30">
                            Strict License Enforcement
                        </span>
                        <h2 className="text-2xl font-bold text-white tracking-tight mt-3">
                            Core Banking Node Locked
                        </h2>
                        <p className="text-xs text-slate-300 mt-1.5 max-w-md mx-auto">
                            {licenseStatus?.status_label || "No active, valid cryptographic license detected for this institution."}
                            <br />All banking operations, transaction posting, and ledger access are restricted.
                        </p>
                    </div>

                    {/* Diagnostic Matrix */}
                    <div className="bg-[#0b1230]/90 border border-slate-700/70 rounded-2xl p-4 text-left space-y-2.5 font-mono text-xs">
                        <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-sans">Institution:</span>
                            <span className="text-white font-semibold font-sans">{user?.institution_name || "Primary Tenant"}</span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-sans">License Status:</span>
                            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 uppercase">
                                {licenseStatus?.status_code || "UNLICENSED"}
                            </span>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-sans">Server Node Fingerprint:</span>
                            <span className="text-indigo-300 text-[11px] select-all bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-500/30">
                                {licenseStatus?.current_node_fingerprint || "Detecting..."}
                            </span>
                        </div>
                        {licenseStatus?.status_code === "EXPIRED" && (
                            <div className="flex items-center justify-between text-rose-400">
                                <span className="font-sans">Expiry Notice:</span>
                                <span>Grace period exceeded ({licenseStatus.valid_until})</span>
                            </div>
                        )}
                    </div>

                    <div className="space-y-3 pt-2">
                        <button
                            type="button"
                            onClick={() => navigate("/licensing")}
                            className="w-full py-3 px-5 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-indigo-600 via-indigo-500 to-indigo-600 hover:from-indigo-500 hover:to-indigo-400 shadow-xl shadow-indigo-600/30 transition flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <span>🛡️</span> Go to License & Module Activation
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                logout();
                                navigate("/login", { replace: true });
                            }}
                            className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-slate-400 hover:text-white bg-transparent hover:bg-white/[0.05] transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                            <span>🚪</span> Sign out of session
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // Auto-forward root index to permitted default module or licensing
    if (location.pathname === "/" || location.pathname === "") {
        if (!isLicensed) {
            return <Navigate to="/licensing" replace />;
        }
        return <Navigate to={getDefaultRoute()} replace />;
    }

    // Permission & Module Subscription check
    const baseRoute = "/" + (location.pathname.startsWith("/") ? location.pathname : `/${location.pathname}`).split("/")[1];
    const requiredModule = ROUTE_MODULE_MAP[baseRoute];
    const isSubscribed = requiredModule ? isModuleSubscribed(requiredModule) : true;

    let isAuthorized = true;
    if (!isSubscribed) {
        isAuthorized = false;
    } else if (requiredPermissions) {
        const perms = Array.isArray(requiredPermissions) ? requiredPermissions : [requiredPermissions];
        isAuthorized = hasAnyPermission(perms);
    } else {
        isAuthorized = canAccessRoute(location.pathname);
    }

    if (!isAuthorized) {

        if (!isSubscribed) {
            return (
                <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center p-6 text-slate-100 font-sans">
                    <div className="max-w-lg w-full bg-[#131c3f] border border-amber-500/40 rounded-3xl p-7 sm:p-8 shadow-2xl relative overflow-hidden text-center space-y-5">
                        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-48 h-48 bg-amber-500/10 blur-3xl rounded-full pointer-events-none" />
                        
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-3xl text-amber-400 shadow-inner">
                            🧩
                        </div>

                        <div>
                            <span className="text-[11px] font-black uppercase tracking-widest text-amber-400 bg-amber-950/80 px-3 py-1 rounded-full border border-amber-500/30">
                                Module Not Subscribed
                            </span>
                            <h2 className="text-xl font-bold text-white tracking-tight mt-3">
                                Feature Not in Institution Subscription
                            </h2>
                            <p className="text-xs text-slate-300 mt-1.5 max-w-md mx-auto">
                                The requested module (<strong>{requiredModule || location.pathname}</strong>) is not included in <strong>{user?.institution_name || "your institution"}'s</strong> subscribed modules package.
                            </p>
                        </div>

                        <div className="bg-[#0b1230]/90 border border-slate-700/70 rounded-2xl p-4 text-left space-y-2.5 font-mono text-xs">
                            <div className="flex items-center justify-between">
                                <span className="text-slate-400 font-sans">Institution:</span>
                                <span className="text-white font-semibold font-sans">{user?.institution_name || "Tenant"}</span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-slate-400 font-sans">Requested Module:</span>
                                <span className="text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-500/30">
                                    {requiredModule || location.pathname}
                                </span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-slate-400 font-sans">Active Subscribed Count:</span>
                                <span className="text-emerald-400 font-bold">
                                    {user?.subscribed_modules?.length ?? 0} active
                                </span>
                            </div>
                        </div>

                        <div className="space-y-2 pt-2">
                            <button
                                type="button"
                                onClick={() => navigate(getDefaultRoute(), { replace: true })}
                                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2 cursor-pointer"
                            >
                                <span>🏠</span> Return to Subscribed Dashboard ({getDefaultRoute()})
                            </button>

                            {isAdmin && (
                                <button
                                    type="button"
                                    onClick={() => navigate("/institutions")}
                                    className="w-full py-2 px-4 rounded-xl text-xs font-bold text-amber-300 hover:text-white bg-amber-950/40 hover:bg-amber-900/60 transition border border-amber-500/40 flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                    <span>⚙️</span> Manage Subscribed Modules in Institution Profile
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            );
        }

        return (
            <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center p-6 text-slate-100 font-sans">
                <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-3xl p-7 sm:p-8 shadow-2xl relative overflow-hidden text-center space-y-5">
                    {/* Background glow accent */}
                    <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-48 h-48 bg-rose-500/10 blur-3xl rounded-full pointer-events-none" />

                    {/* Shield Icon */}
                    <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-3xl text-rose-400 shadow-inner">
                        🛡️
                    </div>

                    <div>
                        <h2 className="text-xl font-bold text-white tracking-tight">
                            Access Restricted
                        </h2>
                        <p className="text-xs text-rose-400 font-medium uppercase tracking-wider mt-1">
                            Department Authorization Required
                        </p>
                    </div>

                    <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 text-left space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 font-medium">Logged-in User:</span>
                            <span className="text-white font-mono font-bold">@{user?.username}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 font-medium">Assigned Department:</span>
                            <span className="text-teal-400 font-semibold truncate max-w-[220px]">
                                🏢 {departmentName || "General Staff"}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400 font-medium">Requested Module:</span>
                            <span className="text-amber-400 font-mono text-[11px] bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                {location.pathname}
                            </span>
                        </div>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed">
                        Your account is currently assigned to <strong>{departmentName || "General Staff"}</strong>, which does not have permission to execute <strong>{location.pathname}</strong> operations.
                    </p>

                    <div className="space-y-2 pt-2">
                        <button
                            type="button"
                            onClick={() => navigate(getDefaultRoute(), { replace: true })}
                            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-teal-600 hover:from-indigo-500 hover:to-teal-500 shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <span>🏠</span> Return to Permitted Dashboard ({getDefaultRoute()})
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                logout();
                                navigate("/login", { replace: true });
                            }}
                            className="w-full py-2 px-4 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-800 transition border border-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                            <span>🔑</span> Switch Account / Sign in as Admin
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return <>{children}</>;
};
