import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth, ToastProvider, ThemeProvider } from "./context";
import { BalancePrivacyProvider } from "./context/BalancePrivacyContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Layout } from "./components/Layout";
import { usePermissions, ROUTE_PERMISSIONS_MAP } from "./hooks/usePermissions";
import { LoginPage } from "./pages/LoginPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { ClientsPage } from "./pages/ClientsPage";
import { ClientDetailPage } from "./pages/ClientDetailPage";
import { AccountsPage } from "./pages/AccountsPage";
import { AccountDetailPage } from "./pages/AccountDetailPage";
import { DepositsPage } from "./pages/DepositsPage";
import { BranchesPage } from "./pages/BranchesPage";
import { BranchDetailPage } from "./pages/BranchDetailPage";
import { InstitutionsPage } from "./pages/InstitutionsPage";
import { InstitutionDetailPage } from "./pages/InstitutionDetailPage";
import { CurrenciesPage } from "./pages/CurrenciesPage";
import { CurrencyDetailPage } from "./pages/CurrencyDetailPage";
import { LookupsPage } from "./pages/LookupsPage";
import { ConverterPage } from "./pages/ConverterPage";
import { GLPage } from "./pages/GLPage";
import { EODPage } from "./pages/EODPage";
import { LoansPage } from "./pages/LoansPage";
import { TellerPage } from "./pages/TellerPage";
import { PermissionsPage } from "./pages/PermissionsPage";
import { UsersPage } from "./pages/UsersPage";
import { ReportsPage } from "./pages/ReportsPage";
import { BackupsPage } from "./pages/BackupsPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { ProvisioningPage } from "./pages/ProvisioningPage";
import { PaymentsPage } from "./pages/PaymentsPage";
import { ChequesPage } from "./pages/ChequesPage";
import { AtmPage } from "./pages/AtmPage";
import { LicensingPage } from "./pages/LicensingPage";
import { FeesPage } from "./pages/FeesPage";
import { ReconciliationPage } from "./pages/ReconciliationPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { AssetsPage } from "./pages/AssetsPage";
import { MobileMonitoringPage } from "./pages/MobileMonitoringPage";

const DefaultRedirect: React.FC = () => {
    const { token, isLoading, user } = useAuth();
    const { getDefaultRoute } = usePermissions();

    if (isLoading || (token && !user)) {
        return null;
    }

    if (!token) {
        return <Navigate to="/login" replace />;
    }

    return <Navigate to={getDefaultRoute()} replace />;
};

export const App: React.FC = () => (
    <ThemeProvider>
        <AuthProvider>
            <BalancePrivacyProvider>
                <ToastProvider>
                    <Routes>
                {/* Public Auth Routes */}
                <Route path="/login" element={<LoginPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Protected CBS Administration Routes */}
            <Route
                element={
                    <ProtectedRoute>
                        <Layout />
                    </ProtectedRoute>
                }
            >
                <Route
                    path="/dashboard"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/dashboard"]}>
                            <DashboardPage />
                        </ProtectedRoute>
                    }
                />
                
                {/* Front Desk & Operations */}
                <Route
                    path="/teller"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/teller"]}>
                            <TellerPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/clients"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/clients"]}>
                            <ClientsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/clients/:id"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/clients"]}>
                            <ClientDetailPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/accounts"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/accounts"]}>
                            <AccountsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/accounts/:id"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/accounts"]}>
                            <AccountDetailPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/payments"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/payments"]}>
                            <PaymentsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/cheques"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/cheques"]}>
                            <ChequesPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/atm"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/atm"]}>
                            <AtmPage />
                        </ProtectedRoute>
                    }
                />

                {/* Products & Lending */}
                <Route
                    path="/deposits"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/deposits"]}>
                            <DepositsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/loans"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/loans"]}>
                            <LoansPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/provisioning"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/provisioning"]}>
                            <ProvisioningPage />
                        </ProtectedRoute>
                    }
                />

                {/* Finance & Accounting */}
                <Route
                    path="/gl"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/gl"]}>
                            <GLPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/assets"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/assets"]}>
                            <AssetsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/income-statement"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/income-statement"]}>
                            <GLPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/balance-sheet"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/balance-sheet"]}>
                            <GLPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/eod"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/eod"]}>
                            <EODPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/reconciliation"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/reconciliation"]}>
                            <ReconciliationPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/reports"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/reports"]}>
                            <ReportsPage />
                        </ProtectedRoute>
                    }
                />


                {/* System & Administration */}
                <Route
                    path="/users"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/users"]}>
                            <UsersPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/permissions"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/permissions"]}>
                            <PermissionsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/branches"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/branches"]}>
                            <BranchesPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/branches/:id"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/branches"]}>
                            <BranchDetailPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/institutions"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/institutions"]}>
                            <InstitutionsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/institution"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/institutions"]}>
                            <InstitutionsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/institutions/:id"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/institutions"]}>
                            <InstitutionDetailPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/currencies"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/currencies"]}>
                            <CurrenciesPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/currencies/:code"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/currencies"]}>
                            <CurrencyDetailPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/lookups"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/lookups"]}>
                            <LookupsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/converter"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/converter"]}>
                            <ConverterPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/backups"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/backups"]}>
                            <BackupsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/notifications"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/notifications"]}>
                            <NotificationsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/fees"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/fees"]}>
                            <FeesPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/integrations"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/integrations"]}>
                            <IntegrationsPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/mobile-monitoring"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/mobile-monitoring"]}>
                            <MobileMonitoringPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/licensing"
                    element={
                        <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/licensing"]}>
                            <LicensingPage />
                        </ProtectedRoute>
                    }
                />
                <Route
                    path="/license-studio"
                    element={
                        import.meta.env.VITE_ENABLE_LICENSE_AUTHORITY_STUDIO === "true" ? (
                            <ProtectedRoute requiredPermissions={ROUTE_PERMISSIONS_MAP["/licensing"]}>
                                <LicensingPage initialTab="studio" />
                            </ProtectedRoute>
                        ) : (
                            <Navigate to="/licensing" replace />
                        )
                    }
                />
            </Route>

            {/* Standalone Fallback for Emergency Out-of-Band Appliance Activation */}
            <Route
                path="/appliance/licensing"
                element={
                    <ProtectedRoute>
                        <LicensingPage standalone />
                    </ProtectedRoute>
                }
            />

            {/* Catch-all fallback */}
            <Route path="*" element={<DefaultRedirect />} />
        </Routes>
                </ToastProvider>
            </BalancePrivacyProvider>
    </AuthProvider>
    </ThemeProvider>
);