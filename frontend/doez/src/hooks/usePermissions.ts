import { useAuth } from "../context";

export const ROUTE_MODULE_MAP: Record<string, string> = {
    "/dashboard": "DASHBOARD",
    "/teller": "TELLER",
    "/clients": "CLIENTS",
    "/accounts": "ACCOUNTS",
    "/deposits": "DEPOSITS",
    "/loans": "LOANS",
    "/gl": "GL",
    "/income-statement": "GL",
    "/balance-sheet": "GL",
    "/eod": "EOD",
    "/reports": "REPORTS",
    "/currencies": "CURRENCIES",
    "/converter": "CURRENCIES",
    "/users": "USERS",
    "/permissions": "PERMISSIONS",
    "/branches": "BRANCHES",
    "/lookups": "LOOKUPS",
    "/institutions": "INSTITUTIONS",
    "/institution": "INSTITUTIONS",
    "/provisioning": "PROVISIONING",
    "/payments": "PAYMENTS",
    "/cheques": "CHEQUES",
    "/atm": "ATM",
    "/reconciliation": "RECONCILIATION",
    "/documents": "DOCUMENTS",
    "/notifications": "NOTIFICATIONS",
    "/backups": "SYSTEM",
    "/licensing": "LICENSING",
    "/license-studio": "LICENSING",
    "/appliance": "LICENSING",
    "/fees": "GL",
    "/assets": "GL",
    "/integrations": "INTEGRATION",
    "/mobile-monitoring": "SYSTEM",
};

export const ROUTE_SIDEBAR_PERMISSION_MAP: Record<string, string[]> = {
    "/dashboard": ["SIDEBAR_DASHBOARD", "VIEW_DASHBOARD"],
    "/teller": ["SIDEBAR_TELLER", "VIEW_TELLER"],
    "/clients": ["SIDEBAR_CLIENTS", "VIEW_CLIENT"],
    "/accounts": ["SIDEBAR_ACCOUNTS", "VIEW_ACCOUNT"],
    "/deposits": ["SIDEBAR_DEPOSITS", "VIEW_DEPOSIT"],
    "/loans": ["SIDEBAR_LOANS", "VIEW_LOAN"],
    "/payments": ["SIDEBAR_PAYMENTS", "VIEW_PAYMENT"],
    "/cheques": ["SIDEBAR_CHEQUES", "VIEW_CHEQUE"],
    "/atm": ["SIDEBAR_ATM", "VIEW_ATM"],
    "/gl": ["SIDEBAR_GL", "VIEW_GENERALLEDGER"],
    "/income-statement": ["SIDEBAR_GL", "VIEW_GENERALLEDGER"],
    "/balance-sheet": ["SIDEBAR_GL", "VIEW_GENERALLEDGER"],
    "/eod": ["SIDEBAR_EOD", "VIEW_SYSTEM", "VIEW_MANAGEMENT"],
    "/reports": ["SIDEBAR_REPORTS", "VIEW_REPORT"],
    "/currencies": ["SIDEBAR_CURRENCIES", "VIEW_CURRENCY"],
    "/converter": ["SIDEBAR_CONVERTER", "VIEW_CURRENCY"],
    "/users": ["SIDEBAR_USERS", "VIEW_INSTITUTION"],
    "/permissions": ["SIDEBAR_PERMISSIONS", "VIEW_SECURITY"],
    "/branches": ["SIDEBAR_BRANCHES", "VIEW_BRANCH"],
    "/lookups": ["SIDEBAR_LOOKUPS", "VIEW_SYSTEM"],
    "/institutions": ["SIDEBAR_INSTITUTIONS", "VIEW_INSTITUTION"],
    "/institution": ["SIDEBAR_INSTITUTIONS", "VIEW_INSTITUTION"],
    "/provisioning": ["SIDEBAR_PROVISIONING", "VIEW_PROVISIONING"],
    "/reconciliation": ["SIDEBAR_RECONCILIATION", "VIEW_RECONCILIATION"],
    "/documents": ["VIEW_DOCUMENT"],
    "/notifications": ["SIDEBAR_NOTIFICATIONS", "VIEW_NOTIFICATION"],
    "/backups": ["SIDEBAR_BACKUPS", "VIEW_SYSTEM"],
    "/licensing": ["SIDEBAR_LICENSING", "VIEW_LICENSING"],
    "/license-studio": ["SIDEBAR_LICENSING", "VIEW_LICENSING"],
    "/appliance": ["SIDEBAR_LICENSING", "VIEW_LICENSING"],
    "/fees": ["SIDEBAR_FEES", "VIEW_FEE"],
    "/assets": ["SIDEBAR_ASSETS", "VIEW_ASSET"],
    "/integrations": ["SIDEBAR_INTEGRATIONS", "VIEW_INTEGRATION"],
    "/mobile-monitoring": ["SIDEBAR_MOBILE_MONITORING", "VIEW_SYSTEM"],
};

export const SIDEBAR_SUBITEM_PERMISSION_MAP: Record<string, string[]> = {
    // Customers sub-items
    "/clients": ["SIDEBAR_SUB_CLIENT_LIST"],
    "/clients#onboard": ["SIDEBAR_SUB_CLIENT_ONBOARD"],
    "/clients?onboard=IND": ["SIDEBAR_SUB_CLIENT_ONBOARD_IND"],
    "/clients?onboard=CORP": ["SIDEBAR_SUB_CLIENT_ONBOARD_CORP"],
    "/clients?onboard=GOV": ["SIDEBAR_SUB_CLIENT_ONBOARD_GOV"],
    "/clients?onboard=NGO": ["SIDEBAR_SUB_CLIENT_ONBOARD_NGO"],
    "/clients?onboard=GRP": ["SIDEBAR_SUB_CLIENT_ONBOARD_GRP"],
    // Transactions & Teller sub-items
    "/teller?tab=DEPOSIT": ["SIDEBAR_SUB_TELLER_DEPOSIT"],
    "/teller?tab=WITHDRAWAL&method=CASH": ["SIDEBAR_SUB_TELLER_WITHDRAWAL_CASH"],
    "/teller?tab=WITHDRAWAL&method=CHEQUE": ["SIDEBAR_SUB_TELLER_WITHDRAWAL_CHEQUE"],
    "/teller?tab=FX": ["SIDEBAR_SUB_TELLER_FX"],
    "/teller?tab=VAULT_TRANSFER": ["SIDEBAR_SUB_TELLER_VAULT_TRANSFER"],
    "/teller?tab=JOURNAL": ["SIDEBAR_SUB_TELLER_JOURNAL"],
    // Reports sub-items
    "/reports?category=ALL": ["SIDEBAR_SUB_REPORTS_ALL"],
    "/reports?category=ACCOUNTING": ["SIDEBAR_SUB_REPORTS_ACCOUNTING"],
    "/reports?category=CUSTOMER": ["SIDEBAR_SUB_REPORTS_CUSTOMER"],
    "/reports?category=LENDING": ["SIDEBAR_SUB_REPORTS_LENDING"],
    "/reports?category=OPERATIONS": ["SIDEBAR_SUB_REPORTS_OPERATIONS"],
    "/reports?category=COMPLIANCE": ["SIDEBAR_SUB_REPORTS_COMPLIANCE"],
    "/reports?category=REGULATORY": ["SIDEBAR_SUB_REPORTS_REGULATORY"],
};

export const ROUTE_PERMISSIONS_MAP: Record<string, string[]> = {
    "/dashboard": [
        "DASHBOARD_VIEW",
        "SYSTEM_DASHBOARD_VIEW",
        "MANAGEMENT_DASHBOARD_VIEW",
        "DASHBOARD_OVERVIEW_VIEW",
    ],
    "/teller": [
        "TELLER_TELLER_VIEW",
        "TELLER_DRAWER_VIEW",
        "TELLER_CASHSESSION_VIEW",
        "TELLER_CASHIN_CREATE",
        "TELLER_CASHOUT_CREATE",
        "LOAN_LOANDISBURSEMENT_CREATE",
        "LOAN_LOANDISBURSEMENT_APPROVE",
        "LOAN_DISBURSEMENT_CREATE",
        "TELLER_CASHTRANSFER_CREATE",
        "TRANSACTION_DEPOSIT_CREATE",
        "TRANSACTION_WITHDRAWAL_CREATE",
        "TRANSACTION_TRANSACTION_VIEW",
        "TELLER_TELLER_",
        "TELLER_DRAWER_",
        "TELLER_CASHSESSION_",
    ],
    "/clients": [
        "CLIENT_CLIENT_VIEW",
        "CLIENT_CLIENT_CREATE",
        "CLIENT_KYC_VIEW",
        "CLIENT_INDIVIDUAL_VIEW",
        "CLIENT_CORPORATE_VIEW",
        "CLIENT_RELATIVE_VIEW",
        "CLIENT_CLIENT_",
        "CLIENT_KYC_",
    ],
    "/accounts": [
        "ACCOUNT_ACCOUNT_VIEW",
        "ACCOUNT_ACCOUNT_CREATE",
        "ACCOUNT_CURRENT_VIEW",
        "ACCOUNT_ACCOUNTHOLDER_VIEW",
        "ACCOUNT_ACCOUNTSTATEMENT_VIEW",
        "ACCOUNT_ACCOUNT_",
        "ACCOUNT_CURRENT_",
    ],
    "/deposits": [
        "DEPOSIT_PRODUCT_VIEW",
        "DEPOSIT_CONTRACT_VIEW",
        "ACCOUNT_SAVINGS_VIEW",
        "DEPOSIT_SAVINGS_VIEW",
        "ACCOUNT_ACCOUNTPRODUCT_VIEW",
        "DEPOSIT_PRODUCT_",
        "DEPOSIT_CONTRACT_",
        "DEPOSIT_SAVINGS_",
    ],
    "/cheques": [
        "PAYMENT_",
        "TELLER_",
        "ACCOUNT_ACCOUNT_VIEW",
        "TRANSACTION_TRANSACTION_VIEW",
    ],
    "/atm": [
        "PAYMENT_",
        "TELLER_",
        "ACCOUNT_ACCOUNT_VIEW",
        "TRANSACTION_TRANSACTION_VIEW",
    ],
    "/loans": [
        "LOAN_LOAN_VIEW",
        "LOAN_APPLICATION_VIEW",
        "LOAN_LOANAPPLICATION_VIEW",
        "LOAN_LOANAPPROVAL_VIEW",
        "LOAN_COLLATERAL_VIEW",
        "LOAN_DISBURSEMENT_VIEW",
        "LOAN_LOANDISBURSEMENT_VIEW",
        "LOAN_LOANPRODUCT_VIEW",
        "PRODUCT_LOANPRODUCT_VIEW",
        "LOAN_LOANREPAYMENT_VIEW",
        "LOAN_LOANSCHEDULE_VIEW",
    ],
    "/gl": [
        "ACCOUNTING_CHARTOFACCOUNT_VIEW",
        "ACCOUNTING_GLACCOUNT_VIEW",
        "ACCOUNTING_GENERALLEDGER_VIEW",
        "ACCOUNTING_JOURNALENTRY_VIEW",
        "ACCOUNTING_TRIALBALANCE_VIEW",
        "ACCOUNTING_SUMMARY_VIEW",
        "GL_ACCOUNT_VIEW",
        "GL_JOURNALENTRY_VIEW",
        "GL_TRIALBALANCE_VIEW",
        "GL_SUMMARY_VIEW",
        "ACCOUNTING_CHARTOFACCOUNT_",
        "ACCOUNTING_GLACCOUNT_",
        "ACCOUNTING_GENERALLEDGER_",
        "ACCOUNTING_JOURNALENTRY_",
        "GL_ACCOUNT_",
        "GL_JOURNALENTRY_",
    ],
    "/assets": [
        "ACCOUNTING_CHARTOFACCOUNT_VIEW",
        "ACCOUNTING_GLACCOUNT_VIEW",
        "ACCOUNTING_GENERALLEDGER_VIEW",
        "ACCOUNTING_JOURNALENTRY_VIEW",
        "GL_ACCOUNT_VIEW",
        "GL_JOURNALENTRY_VIEW",
        "ASSET_VIEW",
        "ASSET_CREATE",
    ],
    "/income-statement": [
        "ACCOUNTING_FINANCIALREPORT_VIEW",
        "GL_FINANCIALREPORT_VIEW",
        "ACCOUNTING_SUMMARY_VIEW",
        "GL_SUMMARY_VIEW",
    ],
    "/balance-sheet": [
        "ACCOUNTING_FINANCIALREPORT_VIEW",
        "GL_FINANCIALREPORT_VIEW",
        "ACCOUNTING_SUMMARY_VIEW",
        "GL_SUMMARY_VIEW",
    ],
    "/eod": [
        "SYSTEM_EOD_VIEW",
        "SYSTEM_EOD_RUN",
        "INSTITUTION_BUSINESSDATE_VIEW",
        "INSTITUTION_BUSINESSDATE_CLOSE",
        "INSTITUTION_BUSINESSDATE_UPDATE",
        "ACCOUNTING_ACCOUNTINGPERIOD_VIEW",
        "ACCOUNTING_ACCOUNTINGPERIOD_CLOSE",
        "ACCOUNTING_ACCOUNTINGPERIOD_OPEN",
        "GL_PERIOD_VIEW",
        "GL_PERIOD_CLOSE",
        "SECURITY_AUDITLOG_VIEW",
        "SYSTEM_EOD_",
        "INSTITUTION_BUSINESSDATE_",
        "GL_PERIOD_",
    ],
    "/reports": [
        "REPORT_REP_",
        "REPORT_REPORTDEFINITION_VIEW",
        "REPORT_REPORTRUN_VIEW",
        "REPORT_REPORTRUN_EXECUTE",
        "REPORT_REPORTSCHEDULE_VIEW",
        "REPORT_FINANCIAL_VIEW",
        "REPORT_REGULATORY_VIEW",
        "REPORT_AUDIT_VIEW",
        "REPORT_REPORTDEFINITION_",
        "REPORT_REPORTRUN_",
    ],
    "/users": [
        "SECURITY_USER_VIEW",
        "SECURITY_USER_CREATE",
        "USER_USER_VIEW",
        "USER_USER_CREATE",
        "EMPLOYEE_EMPLOYEE_VIEW",
        "ADMIN_USER_VIEW",
        "SECURITY_USER_",
        "USER_USER_",
    ],
    "/permissions": [
        "SECURITY_PERMISSION_VIEW",
        "SECURITY_ROLE_VIEW",
        "RBAC_ROLE_VIEW",
        "RBAC_PERMISSION_VIEW",
        "PERMISSION_DEPARTMENT_VIEW",
        "PERMISSION_DEPARTMENT_GRANT",
        "SECURITY_ROLE_CREATE",
        "SECURITY_ROLE_",
        "SECURITY_PERMISSION_",
        "RBAC_ROLE_",
        "PERMISSION_DEPARTMENT_",
    ],
    "/branches": [
        "INSTITUTION_BRANCH_VIEW",
        "BRANCH_BRANCH_VIEW",
        "BRANCH_BRANCH_CREATE",
        "BRANCH_BRANCH_UPDATE",
        "INSTITUTION_BRANCH_",
        "BRANCH_BRANCH_",
    ],
    "/institutions": [
        "INSTITUTION_INSTITUTION_VIEW",
        "INSTITUTION_INSTITUTION_UPDATE",
        "INSTITUTION_INSTITUTIONSETTINGS_VIEW",
        "INSTITUTION_INSTITUTION_",
    ],
    "/institution": [
        "INSTITUTION_INSTITUTION_VIEW",
        "INSTITUTION_INSTITUTION_UPDATE",
        "INSTITUTION_INSTITUTIONSETTINGS_VIEW",
        "INSTITUTION_INSTITUTION_",
    ],
    "/currencies": [
        "CURRENCY_CURRENCY_VIEW",
        "CURRENCY_CURRENCY_CREATE",
        "CURRENCY_CURRENCY_UPDATE",
        "CURRENCY_CURRENCY_DELETE",
        "CURRENCY_DENOMINATION_VIEW",
        "CURRENCY_DENOMINATION_CREATE",
        "CURRENCY_CURRENCY_",
        "CURRENCY_DENOMINATION_",
    ],
    "/converter": [
        "CURRENCY_CONVERTER_VIEW",
        "CURRENCY_CONVERTER_EXECUTE",
        "CURRENCY_FXCONVERT_VIEW",
        "CURRENCY_FXCONVERT_EXECUTE",
        "CURRENCY_EXCHANGE_VIEW",
        "CURRENCY_EXCHANGE_CREATE",
        "CURRENCY_CURRENCY_EXCHANGE",
        "CURRENCY_EXCHANGERATE_VIEW",
        "CURRENCY_CONVERTER_",
        "CURRENCY_FXCONVERT_",
    ],
    "/lookups": [
        "SYSTEM_LOOKUP_VIEW",
        "SYSTEM_PARAMETER_VIEW",
        "SYSTEM_SYSTEMSETTING_VIEW",
        "SYSTEM_LOOKUP_",
        "SYSTEM_PARAMETER_",
    ],
    "/provisioning": [
        "PROVISIONING_RUN_VIEW",
        "PROVISIONING_RUN_EXECUTE",
        "PROVISIONING_POLICY_VIEW",
        "PROVISIONING_ENTRY_VIEW",
        "PROVISIONING_CLASSIFICATION_VIEW",
        "LOAN_PROVISIONING_VIEW",
        "PROVISIONING_RUN_",
        "PROVISIONING_POLICY_",
    ],
    "/payments": [
        "PAYMENT_TRANSFER_VIEW",
        "PAYMENT_TRANSFER_CREATE",
        "PAYMENT_PAYMENT_VIEW",
        "PAYMENT_PAYMENT_CREATE",
        "PAYMENT_ORDER_VIEW",
        "TRANSACTION_TRANSFER_CREATE",
        "PAYMENT_EXTERNALTRANSFER_VIEW",
        "PAYMENT_MOBILEMONEY_VIEW",
        "PAYMENT_PAYMENTCHANNEL_VIEW",
        "PAYMENT_TRANSFER_",
        "PAYMENT_PAYMENT_",
    ],
    "/reconciliation": [
        "RECONCILIATION_RECONCILIATION_VIEW",
        "RECONCILIATION_RECONCILIATION_CREATE",
        "RECONCILIATION_BANKSTATEMENT_VIEW",
        "RECONCILIATION_BANKACCOUNT_VIEW",
        "RECONCILIATION_RUN_VIEW",
        "GL_RECONCILE_ALL",
        "RECONCILIATION_RECONCILIATION_",
    ],
    "/documents": [
        "DOCUMENT_DOCUMENT_VIEW",
        "DOCUMENT_DOCUMENT_CREATE",
        "DOCUMENT_DOCUMENT_",
    ],
    "/notifications": [
        "NOTIFICATION_NOTIFICATION_VIEW",
        "NOTIFICATION_NOTIFICATION_CREATE",
        "NOTIFICATION_EMAIL_VIEW",
        "NOTIFICATION_SMS_VIEW",
        "NOTIFICATION_TEMPLATE_VIEW",
        "NOTIFICATION_NOTIFICATION_",
    ],
    "/backups": [
        "SYSTEM_BACKUP_VIEW",
        "SYSTEM_BACKUP_CREATE",
        "ADMIN_BACKUP_VIEW",
        "SYSTEM_BACKUP_",
    ],
    "/licensing": [
        "INSTITUTION_LICENSE_VIEW",
        "INSTITUTION_LICENSE_ACTIVATE",
        "LICENSING_LICENSE_VIEW",
        "INSTITUTION_LICENSE_",
    ],
    "/license-studio": [
        "INSTITUTION_LICENSE_VIEW",
        "INSTITUTION_LICENSE_ACTIVATE",
        "LICENSING_LICENSE_VIEW",
        "INSTITUTION_LICENSE_",
    ],
    "/appliance": [
        "INSTITUTION_LICENSE_VIEW",
        "INSTITUTION_LICENSE_ACTIVATE",
        "LICENSING_LICENSE_VIEW",
        "INSTITUTION_LICENSE_",
    ],
    "/fees": [
        "PRODUCT_FEEPRODUCT_VIEW",
        "PRODUCT_FEEPRODUCT_CREATE",
        "TRANSACTION_FEE_VIEW",
        "TRANSACTION_FEE_CREATE",
        "ACCOUNTING_FEE_VIEW",
        "FEE_DEFINITION_VIEW",
        "FEE_TARIFF_VIEW",
        "PRODUCT_FEEPRODUCT_",
        "TRANSACTION_FEE_",
    ],
    "/integrations": [
        "SYSTEM_INTEGRATION_VIEW",
        "SYSTEM_APIKEY_VIEW",
        "INTEGRATION_INTEGRATION_VIEW",
        "INTEGRATION_WEBHOOK_VIEW",
        "SYSTEM_INTEGRATION_",
        "SYSTEM_APIKEY_",
    ],
    "/mobile-monitoring": [
        "MOBILE_MONITORING_VIEW",
        "MOBILE_DEVICE_VIEW",
        "SYSTEM_INTEGRATION_VIEW",
        "INTEGRATION_INTEGRATION_VIEW",
        "SECURITY_AUDITLOG_VIEW",
        "SYSTEM_SYSTEMSETTING_VIEW",
        "MOBILE_",
        "SYSTEM_INTEGRATION_",
        "INTEGRATION_",
    ],
};

export const usePermissions = () => {
    const { user } = useAuth();

    const isAdmin = Boolean(
        user?.is_admin ||
        ["admin", "superuser", "superadmin"].includes(user?.username?.toLowerCase() || "")
    );

    const isSupervisorOrManager = Boolean(
        isAdmin ||
        (user?.roles || []).some((r) => {
            const up = r.toUpperCase();
            return (
                ["MANAGER", "BRANCH_MANAGER", "SUPERVISOR", "HEAD_TELLER"].includes(up) ||
                up.includes("SUPERVISOR") ||
                up.includes("MANAGER")
            );
        }) ||
        /(supervis|vault|branch management|manager)/i.test(user?.department_name || "")
    );

    const userPermissions = (user?.permissions || []).map((p) => p.toUpperCase());
    const userRoles = (user?.roles || []).map((r) => r.toUpperCase());
    const subscribedModules = (user?.subscribed_modules || []).map((m) => m.toUpperCase());

    const isModuleSubscribed = (moduleCode: string): boolean => {
        if (!user) return false;
        const code = moduleCode.toUpperCase();

        // System baseline administration modules
        if (["LICENSING", "INSTITUTIONS", "USERS", "PERMISSIONS", "LOOKUPS", "SYSTEM", "BACKUPS", "CURRENCIES", "CONVERTER", "DASHBOARD"].includes(code)) {
            return true;
        }

        // Strict institution subscription boundary for core banking & business modules:
        // (TELLER, CLIENTS, ACCOUNTS, DEPOSITS, LOANS, PROVISIONING, GL, RECONCILIATION, EOD, REPORTS, PAYMENTS, DOCUMENTS, NOTIFICATIONS, BRANCHES)
        if (!subscribedModules || subscribedModules.length === 0) {
            return false;
        }

        if (code === "REPORTS" && (subscribedModules.includes("REPORTS") || subscribedModules.includes("REPORTING") || subscribedModules.includes("REPORT"))) {
            return true;
        }
        return subscribedModules.includes(code);
    };

    const hasPermission = (codeOrPattern: string): boolean => {
        if (!user) return false;

        const target = codeOrPattern.trim().toUpperCase();
        if (userPermissions.includes(target) || userPermissions.includes("*") || userPermissions.includes("ALL")) {
            return true;
        }

        // If target ends with wildcard or underscore (e.g. TELLER_TELLER_), check if user has any permission starting with target prefix
        if (target.endsWith("_") || target.endsWith("*")) {
            const prefix = target.replace(/[*_]+$/, "_");
            if (userPermissions.some((p) => p.startsWith(prefix))) {
                return true;
            }
        }

        // If user has an explicit wildcard permission in their list (e.g. TELLER_*), check if target matches it
        if (userPermissions.some((p) => {
            if (p.endsWith("*") || p.endsWith("_")) {
                const prefix = p.replace(/[*_]+$/, "_");
                return target.startsWith(prefix);
            }
            return false;
        })) {
            return true;
        }

        return false;
    };

    const hasAnyPermission = (codesOrPatterns: string[]): boolean => {
        if (!user) return false;
        if (!codesOrPatterns || codesOrPatterns.length === 0) return false;
        return codesOrPatterns.some((code) => hasPermission(code));
    };

    const hasAllPermissions = (codesOrPatterns: string[]): boolean => {
        if (!user) return false;
        if (!codesOrPatterns || codesOrPatterns.length === 0) return false;
        return codesOrPatterns.every((code) => hasPermission(code));
    };

    const canAccessRoute = (routePath: string): boolean => {
        if (!user) return false;

        // Check if root or dynamic route
        const cleanPath = routePath.split("?")[0];
        const normalized = cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`;
        const baseRoute = "/" + (normalized.split("/")[1] || "");

        if (baseRoute === "/" || baseRoute === "") {
            return true;
        }

        // 1. Strict Module-Level Subscription Check
        const requiredModule = ROUTE_MODULE_MAP[baseRoute];
        if (requiredModule && !isModuleSubscribed(requiredModule)) {
            return false;
        }

        // 2. Check RBAC Permissions (strictly permission-based, no hardcoded isAdmin bypass)
        const requiredCodes = ROUTE_PERMISSIONS_MAP[baseRoute];
        if (!requiredCodes || requiredCodes.length === 0) {
            return false; // Fail closed: unmapped routes cannot be accessed without permissions
        }

        return hasAnyPermission(requiredCodes);
    };

    const canShowOnSidebar = (routePath: string): boolean => {
        if (!canAccessRoute(routePath)) return false;

        const cleanPath = routePath.split("?")[0];
        const normalized = cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`;
        const baseRoute = "/" + (normalized.split("/")[1] || "");
        const sidebarPerms = ROUTE_SIDEBAR_PERMISSION_MAP[baseRoute];
        if (!sidebarPerms || sidebarPerms.length === 0) return false;
        return hasAnyPermission(sidebarPerms);
    };

    const canShowSubItemOnSidebar = (subPath: string): boolean => {
        if (!user) return false;
        if (isAdmin) return true;
        if (subPath === "/teller?tab=WITHDRAWAL&method=CHEQUE" && !isModuleSubscribed("CHEQUES")) {
            return false;
        }
        const subPerms = SIDEBAR_SUBITEM_PERMISSION_MAP[subPath];
        if (!subPerms || subPerms.length === 0) return true;
        return hasAnyPermission(subPerms);
    };

    const permittedRoutes = Object.keys(ROUTE_MODULE_MAP).filter((r) => canAccessRoute(r));

    const getDefaultRoute = (): string => {
        const candidateRoutes = [
            "/dashboard",
            "/teller",
            "/clients",
            "/accounts",
            "/deposits",
            "/loans",
            "/converter",
            "/gl",
            "/reconciliation",
            "/eod",
            "/users",
            "/permissions",
            "/branches",
            "/institutions",
            "/currencies",
            "/lookups",
            "/reports",
        ];

        for (const r of candidateRoutes) {
            if (canAccessRoute(r)) {
                return r;
            }
        }
        return permittedRoutes[0] || "/login";
    };

    const hasFinancialGLAccount = Boolean(user?.gl_account_id || user?.is_financial_operator);
    const glAccountCode = user?.gl_account_code || null;
    const glAccountName = user?.gl_account_name || null;

    const checkFinancialOperationAllowed = (actionName: string = "perform financial operations"): { allowed: boolean; message: string } => {
        if (hasFinancialGLAccount) {
            return { allowed: true, message: "" };
        }
        return {
            allowed: false,
            message: `⚠️ Financial Operation Prohibited: Staff account (@${user?.username || "user"}) is not linked to any Chart of Accounts (GL) operating ledger or teller till. You cannot ${actionName} until an administrator links your account in Staff & User Management.`,
        };
    };

    const canViewOtherVaults = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        hasAnyPermission([
            "TELLER_DRAWER_VIEW_OTHERS",
            "TELLER_VAULT_VIEW_OTHERS",
            "MANAGEMENT_VAULT_VIEW",
            "MANAGEMENT_VAULT_APPROVE",
            "MANAGEMENT_VAULT_TRANSFER",
            "MANAGEMENT_DRAWER_ASSIGN",
            "MANAGEMENT_DRAWER_UNASSIGN",
            "MANAGEMENT_VAULTTRANSFER_VIEW",
            "MANAGEMENT_VAULTTRANSFER_APPROVE",
            "TELLER_CASHSESSION_APPROVE",
            "TELLER_CASHCOUNT_APPROVE",
        ])
    );

    const canDeposit = Boolean(
        isAdmin ||
        hasAnyPermission([
            "TRANSACTION_DEPOSIT_CREATE",
            "TELLER_CASHIN_CREATE",
        ])
    );

    const canWithdraw = Boolean(
        isAdmin ||
        hasAnyPermission([
            "TRANSACTION_WITHDRAWAL_CREATE",
            "TELLER_CASHOUT_CREATE",
        ])
    );

    const canFX = Boolean(
        isAdmin ||
        hasAnyPermission([
            "CURRENCY_CURRENCY_EXCHANGE",
            "CURRENCY_EXCHANGE_CREATE",
            "TELLER_FX_CREATE",
        ])
    );

    const canVaultTransfer = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        hasAnyPermission([
            "TELLER_CASHTRANSFER_APPROVE",
            "MANAGEMENT_VAULT_TRANSFER",
        ]) ||
        (hasFinancialGLAccount &&
            hasAnyPermission([
                "TELLER_CASHTRANSFER_CREATE",
            ]))
    );

    const canInternalTransfer = Boolean(
        hasFinancialGLAccount &&
        (isAdmin ||
            hasAnyPermission([
                "TRANSACTION_TRANSFER_CREATE",
                "PAYMENT_TRANSFER_CREATE",
                "ACCOUNT_TRANSFER_CREATE",
                "TRANSACTION_TRANSFER_APPROVE",
                "TELLER_CASHTRANSFER_CREATE",
                "PAYMENT_ORDER_CREATE",
            ]))
    );

    const canApproveTransfer = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        hasAnyPermission([
            "TRANSACTION_TRANSFER_APPROVE",
            "PAYMENT_TRANSFER_APPROVE",
            "PAYMENT_ORDER_APPROVE",
            "PAYMENT_ORDER_COMPLETE",
            "TELLER_CASHTRANSFER_APPROVE",
        ])
    );

    const canViewJournal = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        canViewOtherVaults ||
        hasAnyPermission([
            "TRANSACTION_TRANSACTION_VIEW",
            "TELLER_TELLER_VIEW",
            "TELLER_CASHSESSION_VIEW",
            "BRANCH_BRANCHTRANSACTION_VIEW",
            "TRANSACTION_DEPOSIT_VIEW",
            "TRANSACTION_WITHDRAWAL_VIEW",
            "TELLER_CASHIN_VIEW",
            "TELLER_CASHOUT_VIEW",
        ])
    );

    const canReverseTransaction = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        hasAnyPermission([
            "TRANSACTION_TRANSACTION_REVERSE",
            "TRANSACTION_DEPOSIT_REVERSE",
            "TRANSACTION_WITHDRAWAL_REVERSE",
            "TELLER_CASHIN_REVERSE",
            "TELLER_CASHOUT_REVERSE",
            "TELLER_CASHTRANSFER_REVERSE",
            "TRANSACTION_ADJUSTMENT_REVERSE",
        ])
    );

    const canApproveShift = Boolean(
        isAdmin ||
        isSupervisorOrManager ||
        hasAnyPermission([
            "TELLER_CASHSESSION_APPROVE",
            "TELLER_CASHCOUNT_APPROVE",
            "MANAGEMENT_VAULT_APPROVE",
            "MANAGEMENT_VAULTTRANSFER_APPROVE",
        ])
    );

    const canOpenShift = Boolean(
        isAdmin ||
        hasAnyPermission([
            "TELLER_CASHSESSION_OPEN",
            "TELLER_TELLER_OPEN",
            "TELLER_CASHSESSION_CREATE",
        ])
    );

    const canCloseShift = Boolean(
        isAdmin ||
        hasAnyPermission([
            "TELLER_CASHSESSION_CLOSE",
            "TELLER_TELLER_CLOSE",
        ])
    );

    const canActivateLicense = Boolean(
        isAdmin ||
        hasPermission("INSTITUTION_LICENSE_ACTIVATE") ||
        hasPermission("LICENSING_LICENSE_ACTIVATE") ||
        hasPermission("INSTITUTION_INSTITUTION_ACTIVATE") ||
        hasPermission("INSTITUTION_INSTITUTION_UPDATE") ||
        hasPermission("INSTITUTION_") ||
        userRoles.some((r) => ["ADMIN", "SUPER_ADMIN", "MANAGER", "BRANCH_MANAGER", "SYSTEM_ADMIN"].includes(r))
    );

    const canAccessConverter = Boolean(
        isAdmin ||
        hasAnyPermission([
            "CURRENCY_CONVERTER_VIEW",
            "CURRENCY_CONVERTER_EXECUTE",
            "CURRENCY_FXCONVERT_VIEW",
            "CURRENCY_FXCONVERT_EXECUTE",
            "CURRENCY_EXCHANGERATE_VIEW",
            "CURRENCY_CURRENCY_VIEW",
            "CURRENCY_",
            "CONVERTER",
        ])
    );

    const canConvertFX = Boolean(
        isAdmin ||
        hasAnyPermission([
            "CURRENCY_CONVERTER_EXECUTE",
            "CURRENCY_FXCONVERT_EXECUTE",
            "CURRENCY_CONVERTER_VIEW",
            "CURRENCY_EXCHANGERATE_VIEW",
            "CURRENCY_CURRENCY_EXCHANGE",
            "CURRENCY_EXCHANGE_CREATE",
            "CURRENCY_",
        ])
    );

    const canSyncFXRates = Boolean(
        isAdmin ||
        hasAnyPermission([
            "CURRENCY_EXCHANGERATE_SYNC",
            "CURRENCY_EXCHANGERATE_UPDATE",
            "CURRENCY_CURRENCY_UPDATE",
        ])
    );

    const canViewProvisioning = Boolean(
        isAdmin ||
        hasAnyPermission([
            "PROVISIONING_RUN_VIEW",
            "PROVISIONING_POLICY_VIEW",
            "PROVISIONING_ENTRY_VIEW",
            "PROVISIONING_CLASSIFICATION_VIEW",
            "LOAN_PROVISIONING_VIEW",
            "PROVISIONING_",
            "LOAN_PROVISIONING_",
            "RISK_IFRS9_",
            "PROVISIONING",
            "IFRS9",
        ])
    );

    const canExecuteProvisioning = Boolean(
        isAdmin ||
        hasAnyPermission([
            "PROVISIONING_RUN_CREATE",
            "PROVISIONING_RUN_EXECUTE",
            "LOAN_PROVISIONING_CREATE",
            "LOAN_PROVISIONING_EXECUTE",
            "PROVISIONING_",
            "LOAN_PROVISIONING_",
        ])
    );

    const canManageProvisioningPolicies = Boolean(
        isAdmin ||
        hasAnyPermission([
            "PROVISIONING_POLICY_CREATE",
            "PROVISIONING_POLICY_UPDATE",
            "PROVISIONING_POLICY_DELETE",
            "LOAN_PROVISIONING_UPDATE",
            "LOAN_PROVISIONING_CREATE",
            "LOAN_PROVISIONING_DELETE",
            "PROVISIONING_",
            "LOAN_PROVISIONING_",
        ])
    );

    const canOpenSavingsAccount = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_SAVINGS_CREATE",
            "ACCOUNT_SAVINGS_CREATE",
            "ACCOUNT_SAVINGS_OPEN",
            "DEPOSIT_SAVINGS_CREATE",
            "DEPOSIT_SAVINGS_OPEN",
            "ACCOUNT_ACCOUNT_CREATE",
            "DEPOSIT_CONTRACT_CREATE",
        ])
    );

    // ── General Ledger & Accounting Permissions ──
    const canAccessGL = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_CHARTOFACCOUNT_VIEW",
            "ACCOUNTING_GENERALLEDGER_VIEW",
            "ACCOUNTING_GLACCOUNT_VIEW",
            "ACCOUNTING_JOURNALENTRY_VIEW",
            "ACCOUNTING_TRIALBALANCE_VIEW",
            "ACCOUNTING_SUMMARY_VIEW",
            "GL_ACCOUNT_VIEW",
            "GL_JOURNALENTRY_VIEW",
            "GL_TRIALBALANCE_VIEW",
            "GL_SUMMARY_VIEW",
            "ACCOUNTING_",
            "GL_",
            "GL",
        ])
    );

    const canCreateGLAccount = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_CHARTOFACCOUNT_CREATE",
            "ACCOUNTING_GLACCOUNT_CREATE",
            "GL_ACCOUNT_CREATE",
            "ACCOUNTING_CHARTOFACCOUNT_",
            "GL_",
        ])
    );

    const canUpdateGLAccount = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_CHARTOFACCOUNT_UPDATE",
            "ACCOUNTING_GLACCOUNT_UPDATE",
            "GL_ACCOUNT_UPDATE",
            "ACCOUNTING_CHARTOFACCOUNT_ACTIVATE",
            "ACCOUNTING_CHARTOFACCOUNT_DEACTIVATE",
            "GL_ACCOUNT_ACTIVATE",
            "GL_ACCOUNT_DEACTIVATE",
        ])
    );

    const canDeleteGLAccount = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_CHARTOFACCOUNT_DELETE",
            "ACCOUNTING_GLACCOUNT_DELETE",
            "GL_ACCOUNT_DELETE",
        ])
    );

    const canCreateJournalEntry = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_JOURNALENTRY_CREATE",
            "GL_JOURNALENTRY_CREATE",
            "ACCOUNTING_JOURNALENTRY_SUBMIT",
            "ACCOUNTING_JOURNALLINE_CREATE",
            "ACCOUNTING_JOURNALENTRY_",
            "GL_",
        ])
    );

    const canPostJournalEntry = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_JOURNALENTRY_POST",
            "ACCOUNTING_JOURNALENTRY_APPROVE",
            "ACCOUNTING_LEDGER_POST",
            "GL_JOURNALENTRY_POST",
            "GL_JOURNALENTRY_APPROVE",
        ])
    );

    const canReverseJournalEntry = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_JOURNALENTRY_REVERSE",
            "ACCOUNTING_LEDGER_REVERSE",
            "GL_JOURNALENTRY_REVERSE",
        ])
    );

    const canReconcileGL = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_GENERALLEDGER_RECONCILE",
            "GL_RECONCILE_ALL",
            "ACCOUNTING_LEDGER_POST",
            "RECONCILIATION_STATEMENT_EXECUTE",
            "RECONCILIATION_",
        ])
    );

    const canManageFiscalPeriods = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_ACCOUNTINGPERIOD_OPEN",
            "ACCOUNTING_ACCOUNTINGPERIOD_CLOSE",
            "ACCOUNTING_ACCOUNTINGPERIOD_REOPEN",
            "GL_PERIOD_OPEN",
            "GL_PERIOD_CLOSE",
            "GL_PERIOD_REOPEN",
        ])
    );

    const canSeedCOA = Boolean(
        isAdmin ||
        hasAnyPermission([
            "ACCOUNTING_CHARTOFACCOUNT_SEED",
            "GL_COA_SEED",
            "ACCOUNTING_CHARTOFACCOUNT_CREATE",
            "GL_ACCOUNT_CREATE",
        ])
    );

    return {
        user,
        isAdmin,
        isSupervisorOrManager,
        canViewOtherVaults,
        canDeposit,
        canWithdraw,
        canFX,
        canAccessConverter,
        canConvertFX,
        canSyncFXRates,
        canViewProvisioning,
        canExecuteProvisioning,
        canManageProvisioningPolicies,
        canOpenSavingsAccount,
        canVaultTransfer,
        canInternalTransfer,
        canApproveTransfer,
        canViewJournal,
        canReverseTransaction,
        canApproveShift,
        canOpenShift,
        canCloseShift,
        canActivateLicense,
        canAccessGL,
        canCreateGLAccount,
        canUpdateGLAccount,
        canDeleteGLAccount,
        canCreateJournalEntry,
        canPostJournalEntry,
        canReverseJournalEntry,
        canReconcileGL,
        canManageFiscalPeriods,
        canSeedCOA,
        permissions: userPermissions,
        permittedRoutes,
        subscribedModules,
        departmentName: user?.department_name || null,
        employeeName: user?.employee_name || null,
        hasFinancialGLAccount,
        glAccountCode,
        glAccountName,
        checkFinancialOperationAllowed,
        isModuleSubscribed,
        hasPermission,
        hasAnyPermission,
        hasAllPermissions,
        canAccessRoute,
        canShowOnSidebar,
        canShowSubItemOnSidebar,
        getDefaultRoute,
    };
};
