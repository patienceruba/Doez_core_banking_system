import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AuthAPI, type PreferredLanguage } from "../api/auth";
import { useAuth } from "./useAuth";
import { frenchOperationsMessages } from "./frenchOperations";
import { frenchAdminReportsMessages } from "./frenchAdminReports";
import { frenchOtherPagesMessages } from "./frenchOtherPages";
import { frenchSharedMessages } from "./frenchShared";

type LanguageMessages = Record<string, string>;

const frenchMessages: LanguageMessages = {
    "Language": "Langue",
    "Language preference could not be saved to your account.": "La préférence de langue n’a pas pu être enregistrée sur votre compte.",
    "English": "Anglais",
    "French": "Français",
    "Dashboard": "Tableau de bord",
    "Overview": "Vue d’ensemble",
    "Operations": "Opérations",
    "Analytics & Reports": "Analyses et rapports",
    "System": "Système",
    "Customers": "Clients",
    "Client List": "Liste des clients",
    "Client Onboarding": "Inscription d’un client",
    "Individual Person": "Particulier",
    "Corporate Entity": "Entreprise",
    "Government / Public": "Administration publique",
    "NGO / Non-Profit": "ONG / organisation à but non lucratif",
    "Group / Cooperative": "Groupe / coopérative",
    "Accounts": "Comptes",
    "Transactions": "Transactions",
    "Transactions & Teller": "Transactions et caisse",
    "Cash Deposit": "Dépôt d’espèces",
    "Cash Withdrawal": "Retrait d’espèces",
    "Withdraw by Cheque": "Retrait par chèque",
    "FX Counter Exchange": "Change au guichet",
    "Vault & Float Transfer": "Transfert de coffre et de fonds",
    "Counter Journal": "Journal de caisse",
    "Loans": "Prêts",
    "Loans & Credit": "Prêts et crédit",
    "Savings & Deposits": "Épargne et dépôts",
    "Payments": "Paiements",
    "Transfers & Payments": "Virements et paiements",
    "Cheques": "Chèques",
    "ATM & Cards": "GAB et cartes",
    "ATM Terminals & Cards": "Terminaux GAB et cartes",
    "Reports": "Rapports",
    "Reports & Analytics": "Rapports et analyses",
    "All Reports": "Tous les rapports",
    "Financial & Accounting": "Finance et comptabilité",
    "Customer & CASA": "Clients et comptes courants/épargne",
    "Lending & Credit Risk": "Crédit et risque de crédit",
    "Teller & Operations": "Caisse et opérations",
    "Compliance & Audit": "Conformité et audit",
    "Regulatory & BNR": "Réglementation et BNR",
    "Audit Logs": "Journaux d’audit",
    "Audit Logs & EOD": "Journaux d’audit et clôture journalière",
    "General Ledger": "Grand livre",
    "General Ledger & COA": "Grand livre et plan comptable",
    "Fixed Assets": "Immobilisations",
    "Asset Register & Depreciation": "Registre des immobilisations et amortissements",
    "Reconciliation": "Rapprochement",
    "Bank Reconciliation": "Rapprochement bancaire",
    "Risk & Compliance": "Risques et conformité",
    "Risk & Provisioning": "Risques et provisions",
    "Fee Tariffs": "Tarifs et frais",
    "Fee Tariffs & Corrections": "Tarifs et corrections des frais",
    "Administration": "Administration",
    "Administration & Staff": "Administration et personnel",
    "Permissions": "Autorisations",
    "Permissions Matrix": "Matrice des autorisations",
    "Branches": "Agences",
    "Branch Network": "Réseau d’agences",
    "Institution Profile": "Profil de l’institution",
    "Currencies": "Devises",
    "Currencies & Rates": "Devises et taux",
    "FX Converter": "Convertisseur de devises",
    "FX Currency Converter": "Convertisseur de devises",
    "Lookups & Codes": "Référentiels et codes",
    "Backups": "Sauvegardes",
    "Backup & Recovery": "Sauvegarde et restauration",
    "Licensing": "Licences",
    "License & Modules": "Licence et modules",
    "Integrations": "Intégrations",
    "Integrations & APIs": "Intégrations et API",
    "Mobile Banking App Monitoring": "Suivi de l’application bancaire mobile",
    "Core Banking Platform": "Plateforme bancaire centrale",
    "Teller & Cash Counter": "Caisse et guichet",
    "Customers & KYC": "Clients et connaissance client",
    "Accounts & Balances": "Comptes et soldes",
    "Cheques & Clearing": "Chèques et compensation",
    "Loan Loss Provisioning": "Provisions pour pertes sur prêts",
    "Bank & Statement Reconciliation": "Rapprochement bancaire et des relevés",
    "Currencies & Exchange Rates": "Devises et taux de change",
    "Staff & User Administration": "Gestion du personnel et des utilisateurs",
    "Department Permissions Matrix": "Matrice des autorisations par service",
    "Notification Hub": "Centre de notifications",
    "Home": "Accueil",
    "Search customers, accounts, ref…": "Rechercher des clients, comptes, références…",
    "Search customers, ref…": "Rechercher des clients, références…",
    "Search customers and accounts": "Rechercher des clients et des comptes",
    "Close search": "Fermer la recherche",
    "Open menu": "Ouvrir le menu",
    "Unlicensed": "Sans licence",
    "Timeout:": "Expiration :",
    "Password Expired": "Mot de passe expiré",
    "Password": "Mot de passe",
    "Staff User": "Utilisateur",
    "Operator": "Opérateur",
    "Click to sign out": "Cliquer pour se déconnecter",
    "Switch to light mode": "Passer au mode clair",
    "Switch to dark mode": "Passer au mode sombre",
    "Light": "Clair",
    "Dark": "Sombre",
    "Session Idle": "Session inactive",
    "Session Inactivity Warning": "Avertissement d’inactivité",
    "You have been inactive. In accordance with banking security protocols, your token will expire and you will be automatically signed out in:": "Votre session est inactive. Conformément aux protocoles de sécurité bancaire, votre session expirera et vous serez déconnecté automatiquement dans :",
    "seconds": "secondes",
    "Sign Out": "Se déconnecter",
    "Stay Logged In": "Rester connecté",
    "Tip: Press ": "Conseil : appuyez sur ",
    " or move mouse to continue": " ou bougez la souris pour continuer",
    "Two-Factor Verification": "Vérification à deux facteurs",
    "One-Time Passcode Sign In": "Connexion par code à usage unique",
    "Biometric Facial Recognition": "Reconnaissance faciale biométrique",
    "Operator Sign In": "Connexion opérateur",
    "Sign in with your institutional operator credentials.": "Connectez-vous avec vos identifiants opérateur institutionnels.",
    "Encrypted": "Chiffré",
    "Banking Institution": "Institution bancaire",
    "Back to Password Login": "Retour à la connexion par mot de passe",
    "Step 2 of 2": "Étape 2 sur 2",
    "Session locked due to inactivity. Please sign in again.": "Session verrouillée pour cause d’inactivité. Veuillez vous reconnecter.",
    "Operator Username or Email": "Nom d’utilisateur ou courriel de l’opérateur",
    "e.g. joanadaniella.ishimwe": "ex. joanadaniella.ishimwe",
    "Enter account password": "Saisissez le mot de passe du compte",
    "Caps Lock on": "Verr. Maj. activée",
    "Hide password": "Masquer le mot de passe",
    "Show password": "Afficher le mot de passe",
    "Remember operator": "Mémoriser l’opérateur",
    "Authorizing…": "Autorisation en cours…",
    "Sign In to Terminal": "Se connecter au terminal",
    "Code sent to:": "Code envoyé à :",
    "registered device": "appareil enregistré",
    "Change Account": "Changer de compte",
    "Web camera is not supported or accessible on this device.": "La caméra web n’est pas prise en charge ou accessible sur cet appareil.",
    "Unable to initialize biometric optical camera.": "Impossible d’initialiser la caméra optique biométrique.",
    "Invalid authentication credentials. Please try again.": "Identifiants invalides. Veuillez réessayer.",
    "Session credentials missing. Please sign in again with your password.": "Identifiants de session manquants. Veuillez vous reconnecter avec votre mot de passe.",
    "Unable to dispatch one-time passcode. Please verify credentials.": "Impossible d’envoyer le code à usage unique. Veuillez vérifier vos identifiants.",
    "Missing operator identifier.": "Identifiant de l’opérateur manquant.",
    "Invalid or expired one-time passcode. Please try again.": "Code à usage unique invalide ou expiré. Veuillez réessayer.",
    "Biometric signature not recognized. Please sign in with password.": "Signature biométrique non reconnue. Veuillez vous connecter avec votre mot de passe.",
    "Enterprise Core Banking Platform": "Plateforme bancaire centrale pour entreprises",
    "Role-Based Access & Audit Trail": "Accès basé sur les rôles et piste d’audit",
    "Every posting, approval, and override is attributed and logged.": "Chaque écriture, approbation et dérogation est attribuée et consignée.",
    "Multi-Branch Vault & Ledger Control": "Contrôle des coffres et grands livres multi-agences",
    "Real-time branch cash positions, teller drawers, and EOD safeguards.": "Positions de trésorerie des agences, tiroirs-caisses et contrôles de clôture en temps réel.",
    "Multi-Factor Operator Authentication": "Authentification opérateur multifacteur",
    "Password, one-time passcode, and biometric verification support.": "Prise en charge du mot de passe, du code à usage unique et de la vérification biométrique.",
    "Doez Core Banking System": "Système bancaire central Doez",
    "Authorized Personnel Only": "Personnel autorisé uniquement",
    "Core Banking Gateway": "Passerelle bancaire centrale",
    "Enter the 6-digit security code sent to {{destination}}": "Saisissez le code de sécurité à 6 chiffres envoyé à {{destination}}",
    "your device": "votre appareil",
    "Simulated Code:": "Code simulé :",
    "Auto-fill": "Remplir automatiquement",
    "Enter 6-Digit Code": "Saisissez le code à 6 chiffres",
    "Didn't receive code?": "Vous n’avez pas reçu le code ?",
    "Resend in {{seconds}}s": "Renvoyer dans {{seconds}} s",
    "Sending...": "Envoi en cours…",
    "Resend Passcode": "Renvoyer le code",
    "Verifying Passcode…": "Vérification du code…",
    "Verify & Sign In": "Vérifier et se connecter",
    "Biometric Optical Feed Live": "Flux optique biométrique actif",
    "Initializing Optical Sensor…": "Initialisation du capteur optique…",
    "Analyzing Facial Geometry…": "Analyse de la géométrie du visage…",
    "Scan Face & Authorize": "Scanner le visage et autoriser",
    "Position your face squarely within the reticle. Threshold: {{threshold}}% L2 Euclidean.": "Placez votre visage au centre du cadre. Seuil : {{threshold}} % de distance euclidienne L2.",
    "Doez Core Banking System, Authorized Operator Gateway": "Système bancaire central Doez, passerelle opérateur autorisée",
    ...frenchOperationsMessages,
    ...frenchAdminReportsMessages,
    ...frenchOtherPagesMessages,
    ...frenchSharedMessages,
};

const LANGUAGE_STORAGE_KEY = "doez_preferred_language";
const LanguageContext = createContext<{
    language: PreferredLanguage;
    setLanguage: (language: PreferredLanguage) => Promise<void>;
    t: (text: string, values?: Record<string, string | number | null | undefined>) => string;
} | null>(null);

function readStoredLanguage(): PreferredLanguage {
    try {
        return localStorage.getItem(LANGUAGE_STORAGE_KEY) === "fr" ? "fr" : "en";
    } catch {
        return "en";
    }
}

export const LanguageProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
    const { user } = useAuth();
    const [language, setLanguageState] = useState<PreferredLanguage>(readStoredLanguage);

    useEffect(() => {
        if (!user?.id) return;
        const accountLanguage = user.preferred_language === "fr" ? "fr" : "en";
        setLanguageState(accountLanguage);
        try {
            localStorage.setItem(LANGUAGE_STORAGE_KEY, accountLanguage);
        } catch {
            // Account preference remains available from the server.
        }
    }, [user?.id, user?.preferred_language]);

    useEffect(() => {
        document.documentElement.lang = language;
    }, [language]);

    const setLanguage = useCallback(async (nextLanguage: PreferredLanguage) => {
        if (user) {
            await AuthAPI.updatePreferredLanguage(nextLanguage);
        }
        setLanguageState(nextLanguage);
        try {
            localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
        } catch {
            // The in-memory language remains active for this session.
        }
    }, [user]);

    const t = useCallback((text: string, values?: Record<string, string | number | null | undefined>) => {
        const message = language === "fr" ? frenchMessages[text] || text : text;
        if (!values) return message;
        return Object.entries(values).reduce(
            (translated, [key, value]) => translated.split(`{{${key}}}`).join(value == null ? "" : String(value)),
            message,
        );
    }, [language]);

    const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
    return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => {
    const context = useContext(LanguageContext);
    if (!context) {
        throw new Error("useLanguage must be used within a LanguageProvider");
    }
    return context;
};

export const LanguageSelector: React.FC<{ className?: string }> = ({ className = "" }) => {
    const { language, setLanguage, t } = useLanguage();
    const [error, setError] = useState(false);

    const handleChange = async (value: PreferredLanguage) => {
        setError(false);
        try {
            await setLanguage(value);
        } catch {
            setError(true);
        }
    };

    return (
        <label className={`inline-flex items-center gap-1.5 ${className}`}>
            <span className="sr-only">{t("Language")}</span>
            <select
                aria-label={t("Language")}
                value={language}
                onChange={(event) => void handleChange(event.target.value as PreferredLanguage)}
                className="h-8 rounded-md border border-rule bg-paper-3 px-2 text-xs font-medium text-ink-2 focus-visible:outline-2 focus-visible:outline-focus"
            >
                <option value="en">English</option>
                <option value="fr">Français</option>
            </select>
            {error && <span role="alert" aria-live="polite" className="text-xs text-error">{t("Language preference could not be saved to your account.")}</span>}
        </label>
    );
};
