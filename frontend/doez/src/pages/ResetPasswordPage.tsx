import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock } from "lucide-react";
import { AuthAPI } from "../api/auth";
import { Button, Input } from "../components/ui";
import { useLanguage } from "../context/LanguageContext";

export const ResetPasswordPage: React.FC = () => {
    const { t } = useLanguage();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const token = searchParams.get("token") || "";

    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!token) {
            setError(t("Missing password reset token. Please use the link from your email."));
            return;
        }
        if (newPassword.length < 6) {
            setError(t("Password must be at least 6 characters long."));
            return;
        }
        if (newPassword !== confirmPassword) {
            setError(t("Passwords do not match."));
            return;
        }

        setSubmitting(true);
        try {
            const res = await AuthAPI.resetPasswordByToken({
                token,
                new_password: newPassword,
                confirm_password: confirmPassword,
            });
            setSuccess(res.detail || t("Password updated successfully."));
            window.setTimeout(() => navigate("/login", { replace: true }), 2500);
        } catch (err: any) {
            setError(err?.response?.data?.detail || err?.message || t("Failed to reset password."));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-paper flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-paper-2 rounded-2xl border border-rule shadow-lg overflow-hidden">
                <div className="bg-chrome text-white px-6 py-5">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                            <KeyRound className="w-4 h-4 text-white" />
                        </div>
                        <div>
                            <div className="text-[11px] uppercase tracking-wider text-indigo-200 font-semibold">
                                {t("Doez Core Banking System")}</div>
                            <h1 className="text-lg font-bold tracking-tight">{t("Set New Password")}</h1>
                        </div>
                    </div>
                </div>

                <div className="p-6 space-y-5">
                    {!token ? (
                        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                            <div>
                                <div className="font-bold">{t("Invalid Reset Link")}</div>
                                <p className="mt-0.5">
                                    {t("This password reset URL is missing a valid token. Please ask your administrator to send a new reset link.")}</p>
                            </div>
                        </div>
                    ) : success ? (
                        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                            <div>
                                <div className="font-bold">{t("Password Reset Complete")}</div>
                                <p className="mt-0.5">{success}</p>
                                <p className="mt-1 text-emerald-700">{t("Redirecting to sign in...")}</p>
                            </div>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <p className="text-xs text-muted">
                                {t("Enter a strong new password for your staff operator account. This reset link is single-use.")}</p>

                            {error && (
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                                    <span className="font-semibold">{error}</span>
                                </div>
                            )}

                            <div className="space-y-1.5">
                                <label className="block text-xs font-bold text-ink-2">{t("New Password *")}</label>
                                <div className="relative">
                                    <Input
                                        type={showPassword ? "text" : "password"}
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        placeholder={t("Minimum 6 characters")}
                                        className="pr-10 text-sm"
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer"
                                    >
                                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="block text-xs font-bold text-ink-2">{t("Confirm New Password *")}</label>
                                <Input
                                    type={showPassword ? "text" : "password"}
                                    value={confirmPassword}
                                    onChange={(e) => setConfirmPassword(e.target.value)}
                                    placeholder={t("Re-enter new password")}
                                    className="text-sm"
                                    required
                                />
                            </div>

                            <Button
                                type="submit"
                                variant="primary"
                                disabled={submitting}
                                className="w-full py-2.5 bg-accent hover:bg-accent-hover text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2"
                            >
                                <Lock className="w-3.5 h-3.5" />
                                <span>{submitting ? "Updating Password..." : "Update Password"}</span>
                            </Button>
                        </form>
                    )}

                    <div className="pt-3 border-t border-rule text-center">
                        <Link to="/login" className="text-xs font-semibold text-accent hover:underline">
                            {t("Back to Sign In")}</Link>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ResetPasswordPage;
