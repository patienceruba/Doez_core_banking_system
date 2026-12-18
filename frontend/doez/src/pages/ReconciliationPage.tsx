import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    ReconciliationAPI,
    type ReconciliationAccount,
    type ReconciliationBatch,
    type ReconciliationItem,
    type ReconciliationMatch,
    type ReconciliationException,
    type ReconciliationAdjustment,
    type ReconciliationRule,
    type ReconciliationSuggestionItem,
    type ReconciliationDiscrepancyItem,
    type ReconciliationAnalysisReport,
    type ReconciliationBatchCreatePayload,
    type ReconciliationAccountCreatePayload,
    type ReconciliationRuleCreatePayload,
    type ReconciliationItemCreatePayload,
    type ReconciliationAdjustmentCreatePayload,
    type ClientAccountReconciliationItem,
    type ClientAccountReconciliationSummary,
    type ClientAccountMovementDetail,
} from "../api/reconciliation";
import { GLAPI } from "../api/gl";
import { InstitutionAPI } from "../api/institution";
import { useAuth, useBalancePrivacy } from "../context";
import { usePermissions } from "../hooks/usePermissions";
import { FinancialGLBanner } from "../components/FinancialGLBanner";
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner } from "../components/ui";
import { useLanguage } from "../context/LanguageContext";

// ════════════════════════════════════════════════════════════════════════════
// SVG ICON SUITE, Enterprise Tier-1 Banking Icons
// ════════════════════════════════════════════════════════════════════════════
const IconScale: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
        <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
        <path d="M7 21h10" />
        <path d="M12 3v18" />
        <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
    </svg>
);

const IconLayers: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
    </svg>
);

const IconUsers: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
);

const IconBuilding: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect width="16" height="20" x="4" y="2" rx="2" ry="2" />
        <path d="M9 22v-4h6v4" />
        <path d="M8 6h.01" /><path d="M16 6h.01" />
        <path d="M8 10h.01" /><path d="M16 10h.01" />
        <path d="M8 14h.01" /><path d="M16 14h.01" />
    </svg>
);

const IconSliders: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="4" x2="4" y1="21" y2="14" /><line x1="4" x2="4" y1="10" y2="3" />
        <line x1="12" x2="12" y1="21" y2="12" /><line x1="12" x2="12" y1="8" y2="3" />
        <line x1="20" x2="20" y1="21" y2="16" /><line x1="20" x2="20" y1="12" y2="3" />
        <line x1="1" x2="7" y1="14" y2="14" />
        <line x1="9" x2="15" y1="8" y2="8" />
        <line x1="17" x2="23" y1="16" y2="16" />
    </svg>
);

const IconAlertTriangle: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
        <line x1="12" x2="12" y1="9" y2="13" />
        <line x1="12" x2="12.01" y1="17" y2="17" />
    </svg>
);

const IconFileText: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4" />
        <path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" />
    </svg>
);

const IconCheckCircle: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
        <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
);

const IconRefresh: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
        <path d="M21 3v5h-5" />
        <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
        <path d="M8 16H3v5" />
    </svg>
);

const IconDownload: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" x2="12" y1="15" y2="3" />
    </svg>
);

const IconZap: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
);

const IconSparkles: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
    </svg>
);

const IconLink: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
);

const IconSearch: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" x2="16.65" y1="21" y2="16.65" />
    </svg>
);

const IconUploadCloud: React.FC<{ className?: string }> = ({ className = "w-4 h-4" }) => (
    <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
        <path d="M12 12v9" /><path d="m16 16-4-4-4 4" />
    </svg>
);

type ActiveTab = "batches" | "studio" | "client_accounts" | "accounts" | "rules" | "exceptions" | "adjustments";

export const ReconciliationPage: React.FC = () => {
    const { t } = useLanguage();
    const qc = useQueryClient();
    const { user } = useAuth();
    const { formatBalance } = useBalancePrivacy();
    const { isAdmin, hasPermission } = usePermissions();

    const canManageRecon = isAdmin || hasPermission("RECONCILIATION_") || hasPermission("RECONCILIATION");

    const [activeTab, setActiveTab] = useState<ActiveTab>("batches");
    const [selectedInstId, setSelectedInstId] = useState<string>("");
    const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

    // Filters
    const [statusFilter, setStatusFilter] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState<string>("");

    // Client Accounts Audit States
    const [clientAccFilter, setClientAccFilter] = useState<"ALL" | "DISCREPANCY" | "BALANCED">("ALL");
    const [clientAccTypeFilter, setClientAccTypeFilter] = useState<string>("ALL");
    const [clientAccSearch, setClientAccSearch] = useState<string>("");
    const [highVarianceOnly, setHighVarianceOnly] = useState<boolean>(false);
    const [selectedAccIds, setSelectedAccIds] = useState<Set<string>>(new Set());
    const [selectedInspectAccountId, setSelectedInspectAccountId] = useState<string | null>(null);
    const [inspectSubTab, setInspectSubTab] = useState<"transactions" | "journals">("transactions");
    const [syncReason, setSyncReason] = useState<string>("Audit reconciliation balance re-sync");
    const [showBulkSyncModal, setShowBulkSyncModal] = useState<boolean>(false);

    // Studio Selection States
    const [selectedInternalItemId, setSelectedInternalItemId] = useState<string | null>(null);
    const [selectedExternalItemId, setSelectedExternalItemId] = useState<string | null>(null);
    const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
    const [studioSideFilter, setStudioSideFilter] = useState<"ALL" | "UNMATCHED" | "MATCHED">("UNMATCHED");
    const [internalSearch, setInternalSearch] = useState("");
    const [externalSearch, setExternalSearch] = useState("");

    // Modals
    const [showNewBatchModal, setShowNewBatchModal] = useState(false);
    const [showNewAccountModal, setShowNewAccountModal] = useState(false);
    const [showNewRuleModal, setShowNewRuleModal] = useState(false);
    const [showAddItemModal, setShowAddItemModal] = useState(false);
    const [showImportCSVModal, setShowImportCSVModal] = useState(false);
    const [showAdjustmentModal, setShowAdjustmentModal] = useState(false);
    const [showResolveExceptionModal, setShowResolveExceptionModal] = useState<ReconciliationException | null>(null);

    // Form States
    const [batchForm, setBatchForm] = useState<ReconciliationBatchCreatePayload>({
        institution_id: "",
        reconciliation_account_id: "",
        batch_number: "",
        batch_date: new Date().toISOString().split("T")[0],
        period_start: new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split("T")[0],
        period_end: new Date().toISOString().split("T")[0],
        opening_balance: 0,
        closing_balance: 0,
        notes: "",
    });

    const [accountForm, setAccountForm] = useState<ReconciliationAccountCreatePayload>({
        institution_id: "",
        code: "",
        name: "",
        description: "",
        source_code: "EXTERNAL_BANK",
        currency_code: "RWF",
        external_source: "",
        external_account_ref: "",
        gl_account_id: null,
        account_id: null,
        default_rule_id: null,
    });

    const [ruleForm, setRuleForm] = useState<ReconciliationRuleCreatePayload>({
        institution_id: "",
        code: "",
        name: "",
        description: "",
        source_code: "BANK_STATEMENT",
        matching_criteria: { match_on: ["reference", "amount"] },
        tolerance_amount: 0,
        tolerance_percent: 0,
        date_tolerance_days: 3,
        auto_match_exact: true,
        require_same_direction: true,
        priority: 100,
    });

    const [itemForm, setItemForm] = useState<ReconciliationItemCreatePayload>({
        item_source_code: "EXTERNAL",
        source_reference: "",
        source_date: new Date().toISOString().split("T")[0],
        value_date: new Date().toISOString().split("T")[0],
        amount: 0,
        currency_code: "RWF",
        description: "",
    });

    const [csvRawText, setCsvRawText] = useState("");
    const [csvParsedRows, setCsvParsedRows] = useState<any[]>([]);
    const [adjForm, setAdjForm] = useState<ReconciliationAdjustmentCreatePayload>({
        adjustment_number: "",
        amount: 0,
        currency_code: "RWF",
        description: "",
        reason: "",
    });
    const [resolutionNotes, setResolutionNotes] = useState("");
    const [actionMsg, setActionMsg] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

    const triggerMsg = (type: "success" | "error" | "info", text: string) => {
        setActionMsg({ type, text });
        setTimeout(() => setActionMsg(null), 6000);
    };

    // --- Query: Institutions ---
    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
    });

    React.useEffect(() => {
        if (!selectedInstId && institutions.length > 0) {
            const defaultId = user?.institution_id || institutions[0].id;
            setSelectedInstId(defaultId);
            setBatchForm((prev) => ({ ...prev, institution_id: defaultId }));
            setAccountForm((prev) => ({ ...prev, institution_id: defaultId }));
            setRuleForm((prev) => ({ ...prev, institution_id: defaultId }));
        }
    }, [institutions, selectedInstId, user?.institution_id]);

    // --- Query: Accounts (Pairings) ---
    const { data: accounts = [], isLoading: accountsLoading } = useQuery({
        queryKey: ["recon-accounts", selectedInstId],
        queryFn: () => ReconciliationAPI.listAccounts(selectedInstId || undefined),
        enabled: Boolean(selectedInstId),
    });

    // --- Query: GL Accounts ---
    const { data: glAccounts = [] } = useQuery({
        queryKey: ["gl-accounts", selectedInstId],
        queryFn: () => GLAPI.listAccounts(selectedInstId || undefined),
        enabled: Boolean(selectedInstId),
    });

    // --- Query: Rules ---
    const { data: rules = [] } = useQuery({
        queryKey: ["recon-rules", selectedInstId],
        queryFn: () => ReconciliationAPI.listRules(selectedInstId || undefined),
        enabled: Boolean(selectedInstId),
    });

    // --- Query: Batches ---
    const { data: batches = [], isLoading: batchesLoading } = useQuery({
        queryKey: ["recon-batches", selectedInstId],
        queryFn: () => ReconciliationAPI.listBatches({ institution_id: selectedInstId || undefined, limit: 100 }),
        enabled: Boolean(selectedInstId),
    });

    React.useEffect(() => {
        if (!selectedBatchId && batches.length > 0) {
            setSelectedBatchId(batches[0].id);
        }
    }, [batches, selectedBatchId]);

    const selectedBatch = useMemo(
        () => batches.find((b) => b.id === selectedBatchId) || batches[0] || null,
        [batches, selectedBatchId]
    );

    // --- Query: Studio Analysis Report ---
    const { data: analysisReport, isLoading: analysisLoading } = useQuery<ReconciliationAnalysisReport>({
        queryKey: ["recon-batch-analysis", selectedBatchId],
        queryFn: () => ReconciliationAPI.getBatchAnalysis(selectedBatchId!),
        enabled: Boolean(selectedBatchId),
    });

    // --- Query: Matches ---
    const { data: matches = [], isLoading: matchesLoading } = useQuery<ReconciliationMatch[]>({
        queryKey: ["recon-matches", selectedBatchId],
        queryFn: () => ReconciliationAPI.listMatches(selectedBatchId!),
        enabled: Boolean(selectedBatchId),
    });

    // --- Query: Exceptions ---
    const { data: exceptions = [], isLoading: exceptionsLoading } = useQuery<ReconciliationException[]>({
        queryKey: ["recon-exceptions", selectedBatchId],
        queryFn: () => ReconciliationAPI.listExceptions(selectedBatchId!),
        enabled: Boolean(selectedBatchId),
    });

    // --- Query: Adjustments ---
    const { data: adjustments = [], isLoading: adjustmentsLoading } = useQuery<ReconciliationAdjustment[]>({
        queryKey: ["recon-adjustments", selectedBatchId],
        queryFn: () => ReconciliationAPI.listAdjustments(selectedBatchId!),
        enabled: Boolean(selectedBatchId),
    });

    // --- Query: Client Accounts Audit ---
    const {
        data: clientAccountsData,
        isLoading: clientAccountsLoading,
        refetch: refetchClientAccounts,
    } = useQuery<ClientAccountReconciliationSummary>({
        queryKey: [
            "client-accounts-recon",
            selectedInstId,
            clientAccTypeFilter,
            clientAccSearch,
        ],
        queryFn: () =>
            ReconciliationAPI.getClientAccountsReconciliation({
                institution_id: selectedInstId || undefined,
                account_type_code: clientAccTypeFilter !== "ALL" ? clientAccTypeFilter : undefined,
                search: clientAccSearch || undefined,
                limit: 300,
            }),
        enabled: Boolean(selectedInstId),
    });

    // Filtered Client Accounts
    const displayedClientAccounts = useMemo(() => {
        if (!clientAccountsData?.items) return [];
        let list = clientAccountsData.items;
        if (clientAccFilter === "BALANCED") {
            list = list.filter((i) => i.reconciliation_status === "BALANCED");
        } else if (clientAccFilter === "DISCREPANCY") {
            list = list.filter((i) => i.reconciliation_status !== "BALANCED");
        }
        if (highVarianceOnly) {
            list = list.filter((i) =>
                Math.abs(i.tx_variance) >= 100000 ||
                i.loan_reconciliation_variance >= 100000
            );
        }
        return list;
    }, [clientAccountsData, clientAccFilter, highVarianceOnly]);

    const accountAuditStats = useMemo(() => {
        const accounts = clientAccountsData?.items ?? [];
        const discrepantCount = accounts.filter((account) => account.reconciliation_status !== "BALANCED").length;
        const auditedCount = accounts.length;

        return {
            auditedCount,
            balancedCount: auditedCount - discrepantCount,
            discrepantCount,
            balancedPercentage: auditedCount > 0 ? ((auditedCount - discrepantCount) / auditedCount) * 100 : 100,
            totalVariance: accounts.reduce((total, account) => total + Math.abs(account.tx_variance), 0),
        };
    }, [clientAccountsData]);

    // Inspect Movement Detail Query
    const { data: movementsDetail, isLoading: movementsLoading } = useQuery<ClientAccountMovementDetail>({
        queryKey: ["client-account-movements", selectedInspectAccountId],
        queryFn: () => ReconciliationAPI.getClientAccountMovements(selectedInspectAccountId!),
        enabled: Boolean(selectedInspectAccountId),
    });

    // ════════════════════════════════════════════════════════════════════════
    // MUTATIONS
    // ════════════════════════════════════════════════════════════════════════
    const createBatchMutation = useMutation({
        mutationFn: ReconciliationAPI.createBatch,
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            setSelectedBatchId(res.id);
            setShowNewBatchModal(false);
            setActiveTab("studio");
            triggerMsg("success", t("Reconciliation Batch #{{number}} initialized.", { number: res.batch_number }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to create batch."));
        },
    });

    const updateBatchStatusMutation = useMutation({
        mutationFn: ({ batchId, status }: { batchId: string; status: ReconciliationBatch["status_code"] }) =>
            ReconciliationAPI.updateBatchStatus(batchId, { status_code: status }),
        onSuccess: (updated) => {
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            triggerMsg("success", t("Batch status advanced to {{status}}.", { status: updated.status_code }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to update batch status."));
        },
    });

    const populateCBSMutation = useMutation({
        mutationFn: () => {
            if (!selectedBatchId) throw new Error(t("No batch selected"));
            return ReconciliationAPI.populateCBSItems(selectedBatchId, true);
        },
        onSuccess: (items) => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            triggerMsg("success", t("Populated {{count}} internal CBS ledger records.", { count: items.length }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to fetch CBS ledger records."));
        },
    });

    const importCSVMutation = useMutation({
        mutationFn: async (raw: string) => {
            if (!selectedBatchId) throw new Error(t("No batch selected"));
            const lines = raw.trim().split("\n");
            const itemsToCreate: ReconciliationItemCreatePayload[] = [];

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i].trim();
                if (!line) continue;
                if (i === 0 && (line.toLowerCase().includes("date") || line.toLowerCase().includes("amount"))) continue;

                const cols = line.split(",").map((c) => c.trim().replace(/^["']|["']$/g, ""));
                if (cols.length >= 3) {
                    const dateVal = cols[0];
                    const refVal = cols[1];
                    const amtVal = parseFloat(cols[2].replace(/[^\d.-]/g, ""));
                    const descVal = cols[3] || "External Bank Statement Entry";

                    if (!isNaN(amtVal)) {
                        itemsToCreate.push({
                            item_source_code: "EXTERNAL",
                            source_reference: refVal,
                            source_date: dateVal,
                            value_date: dateVal,
                            amount: amtVal,
                            currency_code: selectedBatch?.currency_code || "RWF",
                            description: descVal,
                        });
                    }
                }
            }

            if (itemsToCreate.length === 0) {
                throw new Error(t("No valid statement rows parsed. Expected format: Date, Reference, Amount, Description"));
            }
            return await ReconciliationAPI.bulkAddItems(selectedBatchId, itemsToCreate);
        },
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            setShowImportCSVModal(false);
            setCsvRawText("");
            setCsvParsedRows([]);
            triggerMsg("success", t("Successfully imported {{count}} statement line(s).", { count: res.length }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.message || err?.response?.data?.detail || t("Failed to import statement CSV."));
        },
    });

    const matchMutation = useMutation({
        mutationFn: () => {
            if (!selectedBatchId || !selectedInternalItemId || !selectedExternalItemId) {
                throw new Error(t("Please select one internal item and one external item to match."));
            }
            return ReconciliationAPI.createMatch(selectedBatchId, {
                internal_item_id: selectedInternalItemId,
                external_item_id: selectedExternalItemId,
                match_type_code: "MANUAL",
                confidence: 1.0,
            });
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-matches", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            setSelectedInternalItemId(null);
            setSelectedExternalItemId(null);
            triggerMsg("success", t("Selected items matched successfully."));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to match selected items."));
        },
    });

    const acceptSuggestionMutation = useMutation({
        mutationFn: (suggestion: ReconciliationSuggestionItem) => {
            if (!selectedBatchId) throw new Error(t("No batch selected"));
            return ReconciliationAPI.createMatch(selectedBatchId, {
                internal_item_id: suggestion.internal_item.id,
                external_item_id: suggestion.external_item.id,
                match_type_code: suggestion.match_type_code,
                confidence: suggestion.confidence,
                amount_difference: suggestion.amount_difference,
                notes: suggestion.reason,
            });
        },
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-matches", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            triggerMsg("success", t("Match suggestion accepted."));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to accept suggestion."));
        },
    });

    const bulkAcceptSuggestionsMutation = useMutation({
        mutationFn: (suggestionsToAccept: ReconciliationSuggestionItem[]) => {
            if (!selectedBatchId) throw new Error(t("No batch selected"));
            const pairs = suggestionsToAccept.map((s) => ({
                internal_item_id: s.internal_item.id,
                external_item_id: s.external_item.id,
                match_type_code: s.match_type_code,
                confidence: s.confidence,
                amount_difference: s.amount_difference,
                notes: s.reason,
            }));
            return ReconciliationAPI.bulkAcceptMatches(selectedBatchId, pairs);
        },
        onSuccess: (created) => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-matches", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            setSelectedSuggestionIds([]);
            triggerMsg("success", t("Confirmed and linked {{count}} match pair(s).", { count: created.length }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to bulk accept suggestions."));
        },
    });

    const unmatchMutation = useMutation({
        mutationFn: (matchId: string) => ReconciliationAPI.unmatch(matchId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-matches", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            triggerMsg("success", t("Match unlinked and restored to unmatched."));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to unmatch."));
        },
    });

    const flagDiscrepanciesMutation = useMutation({
        mutationFn: () => {
            if (!selectedBatchId) throw new Error(t("No batch selected"));
            return ReconciliationAPI.flagDiscrepanciesAsExceptions(selectedBatchId);
        },
        onSuccess: (exceptionsList) => {
            qc.invalidateQueries({ queryKey: ["recon-exceptions", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batch-analysis", selectedBatchId] });
            qc.invalidateQueries({ queryKey: ["recon-batches"] });
            triggerMsg("success", t("Flagged {{count}} discrepancy record(s) into the Exception Register.", { count: exceptionsList.length }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to flag discrepancies."));
        },
    });

    const syncAccountBalanceMutation = useMutation({
        mutationFn: ({ accountId, reason }: { accountId: string; reason?: string }) =>
            ReconciliationAPI.syncClientAccountBalance(accountId, { reason }),
        onSuccess: (item) => {
            qc.invalidateQueries({ queryKey: ["client-accounts-recon"] });
            qc.invalidateQueries({ queryKey: ["client-account-movements", item.account_id] });
            triggerMsg("success", t("Account {{account}} ledger balance re-synchronized with verified movements.", { account: item.account_number }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to re-sync balance."));
        },
    });

    const bulkSyncMutation = useMutation({
        mutationFn: (accountIds: string[]) => ReconciliationAPI.bulkSyncClientAccounts(accountIds, syncReason),
        onSuccess: (res) => {
            qc.invalidateQueries({ queryKey: ["client-accounts-recon"] });
            setSelectedAccIds(new Set());
            setShowBulkSyncModal(false);
            triggerMsg("success", t("Batch re-sync complete: {{count}} account(s) reconciled.", { count: res.synchronized_count }));
        },
        onError: (err: any) => {
            triggerMsg("error", err?.response?.data?.detail || t("Failed to batch re-sync accounts."));
        },
    });

    // CSV Audit Export
    const handleExportCSV = async () => {
        try {
            triggerMsg("info", t("Generating Client Accounts Audit CSV report..."));
            const blob = await ReconciliationAPI.exportClientAccountsReconciliation({
                institution_id: selectedInstId,
                account_type_code: clientAccTypeFilter !== "ALL" ? clientAccTypeFilter : undefined,
                discrepancy_only: clientAccFilter === "DISCREPANCY",
                search: clientAccSearch || undefined,
            });
            const url = window.URL.createObjectURL(new Blob([blob]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `client_accounts_reconciliation_audit_${new Date().toISOString().split("T")[0]}.csv`);
            document.body.appendChild(link);
            link.click();
            link.parentNode?.removeChild(link);
            triggerMsg("success", t("Audit CSV downloaded successfully."));
        } catch {
            triggerMsg("error", t("Failed to export audit report."));
        }
    };

    const handleDownloadSampleCSV = () => {
        const sample = `Date,Reference,Amount,Description\n2026-10-01,TXN-9021,1500000.00,Interbank Nostro Wire Credit\n2026-10-02,STLM-4421,-45000.00,Clearing Settlement Fee\n2026-10-03,RSW-8812,750000.00,RSwitch ATM Settlement Switch\n2026-10-04,BNR-RTGS-01,-1200000.00,Central Bank RTGS Outward Transfer`;
        const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.setAttribute("download", "sample_bank_statement.csv");
        document.body.appendChild(link);
        link.click();
        link.parentNode?.removeChild(link);
    };

    // Executive KPI Summary
    const kpiSummary = useMemo(() => {
        const totalBatches = batches.length;
        const totalItems = batches.reduce((acc, b) => acc + (b.total_items || 0), 0);
        const matchedItems = batches.reduce((acc, b) => acc + (b.matched_items || 0), 0);
        const matchRate = totalItems > 0 ? ((matchedItems / totalItems) * 100).toFixed(1) : "100.0";
        const openExceptions = exceptions.filter((e) => e.status_code === "OPEN").length;
        const totalVariance = batches.reduce((acc, b) => acc + (b.variance_amount || 0), 0);

        return {
            totalBatches,
            totalItems,
            matchedItems,
            matchRate,
            openExceptions,
            totalVariance,
        };
    }, [batches, exceptions]);

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-5 animate-fade-in pb-16">
            <FinancialGLBanner />

            {/* Notification Toast */}
            {actionMsg && (
                <div
                    className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-lg transition-colors animate-fade-in border ${
                        actionMsg.type === "success"
                            ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/20"
                            : actionMsg.type === "error"
                            ? "bg-rose-500/10 text-rose-800 dark:text-rose-300 border-rose-500/20"
                            : "bg-cyan-500/10 text-cyan-800 dark:text-cyan-300 border-cyan-500/20"
                    }`}
                >
                    <div className="flex items-center gap-2">
                        {actionMsg.type === "success" ? (
                            <IconCheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : actionMsg.type === "error" ? (
                            <IconAlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                        ) : (
                            <IconSparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                        )}
                        <span>{actionMsg.text}</span>
                    </div>
                    <button onClick={() => setActionMsg(null)} className="text-muted hover:text-ink-2 dark:hover:text-slate-200">
                        
                    </button>
                </div>
            )}

            {/* Top Header Card */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-paper-2 dark:bg-slate-900/80 p-5 rounded-2xl shadow-xs border border-rule/80 dark:border-slate-800 backdrop-blur-md">
                <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-chrome text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
                        <IconScale className="w-6 h-6 text-white" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h1 className="text-xl font-bold tracking-tight text-ink dark:text-white">
                                {t("Reconciliation & Balance Integrity Engine")}</h1>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 dark:bg-indigo-950/60 text-accent dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800 ">
                                {t("Non-Destructive Audit")}</span>
                        </div>
                        <p className="text-xs text-muted dark:text-muted mt-0.5">
                            {t("Dual-ledger matching intelligence • Core movement verification • Automated bank statement reconciliation")}</p>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                    {/* Institution Selector */}
                    {institutions.length > 1 && (
                        <div className="w-56">
                            <Select
                                value={selectedInstId}
                                onChange={(e) => setSelectedInstId(e.target.value)}
                                className="font-medium text-xs bg-paper-3 dark:bg-slate-800 border-rule-2 dark:border-slate-700 dark:text-white"
                            >
                                {institutions.map((i) => (
                                    <option key={i.id} value={i.id}>
                                        {i.name} ({i.code})
                                    </option>
                                ))}
                            </Select>
                        </div>
                    )}

                    {canManageRecon && (
                        <Button
                            onClick={() => {
                                setBatchForm({
                                    institution_id: selectedInstId,
                                    reconciliation_account_id: accounts[0]?.id || "",
                                    batch_number: `REC-${Date.now().toString().slice(-6)}`,
                                    batch_date: new Date().toISOString().split("T")[0],
                                    period_start: new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split("T")[0],
                                    period_end: new Date().toISOString().split("T")[0],
                                    opening_balance: 0,
                                    closing_balance: 0,
                                    notes: "",
                                });
                                setShowNewBatchModal(true);
                            }}
                            className="bg-accent hover:bg-accent-hover text-white shadow-xs flex items-center gap-1.5 text-xs py-2 px-3.5 font-bold"
                        >
                            <span>+</span>
                            <span>{t("New Recon Batch")}</span>
                        </Button>
                    )}
                </div>
            </div>

            {/* Executive KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
                <div className="bg-paper-2 dark:bg-slate-900/70 p-4 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-accent dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <IconLayers className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-muted dark:text-muted  truncate">{t("Total Batches")}</p>
                        <p className="text-lg font-bold text-ink dark:text-white tabular-nums">{kpiSummary.totalBatches}</p>
                    </div>
                </div>

                <div className="bg-paper-2 dark:bg-slate-900/70 p-4 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <IconCheckCircle className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-muted dark:text-muted  truncate">{t("Match Efficiency")}</p>
                        <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">{kpiSummary.matchRate}%</p>
                    </div>
                </div>

                <div className="bg-paper-2 dark:bg-slate-900/70 p-4 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                        <IconAlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-muted dark:text-muted  truncate">{t("Open Exceptions")}</p>
                        <p className="text-lg font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums">{kpiSummary.openExceptions}</p>
                    </div>
                </div>

                <div className="bg-paper-2 dark:bg-slate-900/70 p-4 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-cyan-50 dark:bg-cyan-950/50 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                        <IconUsers className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-muted dark:text-muted  truncate">{t("Client Integrity")}</p>
                        <p className="text-lg font-bold text-cyan-700 dark:text-cyan-400 font-mono tabular-nums">
                            {clientAccountsData?.balanced_percentage ? `${clientAccountsData.balanced_percentage.toFixed(1)}%` : "100%"}
                        </p>
                    </div>
                </div>

                <div className="bg-paper-2 dark:bg-slate-900/70 p-4 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs flex items-center gap-3 col-span-2 md:col-span-1">
                    <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <IconScale className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-muted dark:text-muted  truncate">{t("Net Batch Variance")}</p>
                        <p className="text-sm font-bold text-ink dark:text-white font-mono truncate tabular-nums">
                            {formatBalance(kpiSummary.totalVariance)} {t("RWF")}</p>
                    </div>
                </div>
            </div>

            {/* Navigation Tabs Bar */}
            <div className="flex items-center gap-1.5 border-b border-rule dark:border-slate-800 bg-paper-2 dark:bg-slate-900/60 px-3 pt-2 rounded-t-xl shadow-xs overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                <button
                    onClick={() => setActiveTab("batches")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "batches"
                            ? "border-accent text-accent dark:text-indigo-400 font-bold bg-indigo-50/60 dark:bg-indigo-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconLayers className="w-4 h-4" />
                    <span>{t("Recon Batches (")}{batches.length})</span>
                </button>

                <button
                    onClick={() => setActiveTab("studio")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "studio"
                            ? "border-cyan-600 text-cyan-700 dark:text-cyan-400 font-bold bg-cyan-50/60 dark:bg-cyan-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconSparkles className="w-4 h-4" />
                    <span>{t("Matching Studio")}</span>
                    {analysisReport && analysisReport.suggestions_count > 0 && (
                        <span className="px-1.5 py-0.2 bg-emerald-500 text-white rounded-full text-[10px] font-bold">
                            {analysisReport.suggestions_count}
                        </span>
                    )}
                    {analysisReport && analysisReport.discrepancies_count > 0 && (
                        <span className="px-1.5 py-0.2 bg-rose-500 text-white rounded-full text-[10px] font-bold animate-pulse">
                            {analysisReport.discrepancies_count}
                        </span>
                    )}
                </button>

                <button
                    onClick={() => setActiveTab("client_accounts")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "client_accounts"
                            ? "border-accent text-accent dark:text-indigo-400 font-bold bg-indigo-50/60 dark:bg-indigo-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconUsers className="w-4 h-4" />
                    <span>{t("Client Accounts Audit")}</span>
                    {accountAuditStats.discrepantCount > 0 && (
                        <span className="px-1.5 py-0.5 bg-rose-500 text-white rounded-full text-[10px] font-bold animate-pulse">
                            {accountAuditStats.discrepantCount}
                        </span>
                    )}
                </button>

                <button
                    onClick={() => setActiveTab("accounts")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "accounts"
                            ? "border-accent text-accent dark:text-indigo-400 font-bold bg-indigo-50/60 dark:bg-indigo-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconBuilding className="w-4 h-4" />
                    <span>{t("Pairing Accounts (")}{accounts.length})</span>
                </button>

                <button
                    onClick={() => setActiveTab("rules")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "rules"
                            ? "border-accent text-accent dark:text-indigo-400 font-bold bg-indigo-50/60 dark:bg-indigo-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconSliders className="w-4 h-4" />
                    <span>{t("Matching Rules (")}{rules.length})</span>
                </button>

                <button
                    onClick={() => setActiveTab("exceptions")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "exceptions"
                            ? "border-rose-600 text-rose-700 dark:text-rose-400 font-bold bg-rose-50/60 dark:bg-rose-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconAlertTriangle className="w-4 h-4" />
                    <span>{t("Exceptions (")}{exceptions.length})</span>
                </button>

                <button
                    onClick={() => setActiveTab("adjustments")}
                    className={`px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 transition select-none whitespace-nowrap shrink-0 ${
                        activeTab === "adjustments"
                            ? "border-teal-600 text-teal-700 dark:text-teal-400 font-bold bg-teal-50/60 dark:bg-teal-950/30 rounded-t-lg"
                            : "border-transparent text-ink-2 dark:text-muted hover:text-ink dark:hover:text-white hover:bg-paper-3 dark:hover:bg-slate-800/50 rounded-t-lg"
                    }`}
                >
                    <IconFileText className="w-4 h-4" />
                    <span>{t("Adjustments (")}{adjustments.length})</span>
                </button>
            </div>

            {/* ══════════════════════════════════════════════════════════════════
                TAB 1: RECONCILIATION BATCHES
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "batches" && (
                <div className="space-y-4">
                    <Card className="p-5 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                            <div className="flex items-center gap-2 w-full sm:w-auto">
                                <div className="relative w-full sm:w-72">
                                    <Input
                                        placeholder={t("Search batch number, notes...")}
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="text-xs pl-8 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                                    />
                                    <IconSearch className="w-3.5 h-3.5 text-muted absolute left-2.5 top-3" />
                                </div>
                                <Select
                                    value={statusFilter}
                                    onChange={(e) => setStatusFilter(e.target.value)}
                                    className="text-xs w-36 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                                >
                                    <option value="ALL">{t("All Statuses")}</option>
                                    <option value="DRAFT">{t("Draft")}</option>
                                    <option value="IMPORTING">{t("Importing")}</option>
                                    <option value="MATCHING">{t("Matching")}</option>
                                    <option value="COMPLETED">{t("Completed")}</option>
                                    <option value="APPROVED">{t("Approved")}</option>
                                </Select>
                            </div>

                            <span className="text-xs text-muted dark:text-muted font-medium">
                                {t("Showing")}{batches.length} {t("batch run(s)")}</span>
                        </div>

                        {batchesLoading ? (
                            <div className="py-16 flex justify-center"><Spinner /></div>
                        ) : batches.length === 0 ? (
                            <Empty message={t("No reconciliation batches found for this institution. Click '+ New Recon Batch' above to initialize your first matching cycle.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800/80 text-[10.5px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            <th className="py-3 px-4">{t("Batch Number")}</th>
                                            <th className="py-3 px-4">{t("Reconciliation Pairing")}</th>
                                            <th className="py-3 px-4">{t("Audit Period")}</th>
                                            <th className="py-3 px-4 text-center">{t("Match Progress")}</th>
                                            <th className="py-3 px-4 text-right">{t("Variance")}</th>
                                            <th className="py-3 px-4 text-center">{t("Status")}</th>
                                            <th className="py-3 px-4 text-right">{t("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800/60 font-medium">
                                        {batches
                                            .filter((b) => {
                                                if (statusFilter !== "ALL" && b.status_code !== statusFilter) return false;
                                                if (searchQuery) {
                                                    const q = searchQuery.toLowerCase();
                                                    return b.batch_number.toLowerCase().includes(q) || (b.notes || "").toLowerCase().includes(q);
                                                }
                                                return true;
                                            })
                                            .map((b) => {
                                                const reconAcc = accounts.find((a) => a.id === b.reconciliation_account_id);
                                                const matchPct = b.total_items > 0 ? Math.round((b.matched_items / b.total_items) * 100) : 0;
                                                return (
                                                    <tr key={b.id} className="hover:bg-paper-3/80 dark:hover:bg-slate-800/40 transition">
                                                        <td className="py-3 px-4">
                                                            <div className="flex items-center gap-2">
                                                                <span className="font-mono font-bold text-ink dark:text-white">
                                                                    #{b.batch_number}
                                                                </span>
                                                                {b.id === selectedBatchId && (
                                                                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300">
                                                                        {t("Active")}</span>
                                                                )}
                                                            </div>
                                                            <p className="text-[10.5px] text-muted truncate max-w-xs">{b.notes || "Standard statement cycle"}</p>
                                                        </td>

                                                        <td className="py-3 px-4">
                                                            <p className="font-semibold text-ink dark:text-slate-200">{reconAcc?.name || "Counterparty Account"}</p>
                                                            <p className="text-[10.5px] text-muted font-mono">{reconAcc?.external_source || "External"}</p>
                                                        </td>

                                                        <td className="py-3 px-4 font-mono text-[11px] text-muted dark:text-muted">
                                                            {b.period_start} → {b.period_end}
                                                        </td>

                                                        <td className="py-3 px-4">
                                                            <div className="flex flex-col items-center">
                                                                <div className="w-28 bg-paper-3 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                                                    <div
                                                                        className={`h-full rounded-full transition-colors duration-500 ${
                                                                            matchPct === 100 ? "bg-emerald-500" : matchPct > 50 ? "bg-cyan-500" : "bg-amber-500"
                                                                        }`}
                                                                        style={{ width: `${matchPct}%` }}
                                                                    />
                                                                </div>
                                                                <span className="text-[10px] text-muted mt-1 font-mono">
                                                                    {b.matched_items} / {b.total_items} {t("items (")}{matchPct}%)
                                                                </span>
                                                            </div>
                                                        </td>

                                                        <td className="py-3 px-4 text-right font-mono font-bold">
                                                            <span className={b.variance_amount === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
                                                                {formatBalance(b.variance_amount)} {t("RWF")}</span>
                                                        </td>

                                                        <td className="py-3 px-4 text-center">
                                                            <span
                                                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold  ${
                                                                    b.status_code === "COMPLETED" || b.status_code === "APPROVED"
                                                                        ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300"
                                                                        : b.status_code === "MATCHING"
                                                                        ? "bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300"
                                                                        : "bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300"
                                                                }`}
                                                            >
                                                                {b.status_code}
                                                            </span>
                                                        </td>

                                                        <td className="py-3 px-4 text-right">
                                                            <Button
                                                                onClick={() => {
                                                                    setSelectedBatchId(b.id);
                                                                    setActiveTab("studio");
                                                                }}
                                                                className="text-xs py-1 px-3 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-accent dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800 font-bold"
                                                            >
                                                                {t("Launch Studio")}</Button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 2: INTERACTIVE MATCHING STUDIO
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "studio" && (
                <div className="space-y-4">
                    {/* Batch Header Bar */}
                    <Card className="p-4 bg-chrome text-white border-0 shadow-md">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="font-mono text-base font-extrabold text-cyan-400">
                                        {t("Batch #")}{selectedBatch?.batch_number || "Select Batch"}
                                    </span>
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-paper-2/10 ">
                                        {selectedBatch?.status_code || "DRAFT"}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-300 mt-0.5">
                                    {t("Audit Period:")}{selectedBatch?.period_start} → {selectedBatch?.period_end} {t("• Currency:")}{selectedBatch?.currency_code || t("RWF")}
                                </p>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <Button
                                    onClick={() => populateCBSMutation.mutate()}
                                    disabled={populateCBSMutation.isPending}
                                    className="text-xs py-1.5 px-3 bg-paper-2/10 hover:bg-paper-2/20 text-white border border-white/20 font-semibold flex items-center gap-1.5"
                                >
                                    <IconRefresh className="w-3.5 h-3.5" />
                                    <span>{populateCBSMutation.isPending ? "Fetching..." : "Fetch CBS Ledger"}</span>
                                </Button>

                                <Button
                                    onClick={() => setShowImportCSVModal(true)}
                                    className="text-xs py-1.5 px-3 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold flex items-center gap-1.5 shadow-xs"
                                >
                                    <IconUploadCloud className="w-3.5 h-3.5" />
                                    <span>{t("Import Statement CSV")}</span>
                                </Button>

                                <Button
                                    onClick={() => flagDiscrepanciesMutation.mutate()}
                                    disabled={flagDiscrepanciesMutation.isPending || !analysisReport?.discrepancies_count}
                                    className="text-xs py-1.5 px-3 bg-rose-600 hover:bg-rose-700 text-white font-semibold flex items-center gap-1.5"
                                >
                                    <IconAlertTriangle className="w-3.5 h-3.5" />
                                    <span>{t("Flag Discrepancies")}</span>
                                </Button>
                            </div>
                        </div>
                    </Card>

                    {/* SUGGESTION HERO BANNER (If any) */}
                    {analysisReport && analysisReport.suggestions.length > 0 && (
                        <Card className="p-4 bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                                <div className="flex items-center gap-2">
                                    <IconSparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                    <h3 className="text-xs font-bold text-emerald-900 dark:text-emerald-300">
                                        {t("Automated Match Suggestions (")}{analysisReport.suggestions.length})
                                    </h3>
                                    <span className="text-[10.5px] text-emerald-700 dark:text-emerald-400">
                                        {t("Engine detected exact/fuzzy counterpart pairs")}</span>
                                </div>

                                <Button
                                    onClick={() => bulkAcceptSuggestionsMutation.mutate(analysisReport.suggestions)}
                                    disabled={bulkAcceptSuggestionsMutation.isPending}
                                    className="text-xs py-1 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                >
                                    {bulkAcceptSuggestionsMutation.isPending ? "Linking..." : " Confirm All Suggestions"}
                                </Button>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto">
                                {analysisReport.suggestions.map((sug) => (
                                    <div
                                        key={sug.suggestion_id}
                                        className="p-3 bg-paper-2 dark:bg-slate-900 rounded-lg border border-emerald-200/80 dark:border-emerald-800 text-xs shadow-2xs"
                                    >
                                        <div className="flex items-center justify-between font-mono font-bold text-ink dark:text-slate-200 mb-1">
                                            <span>{formatBalance(sug.internal_item.amount)} {t("RWF")}</span>
                                            <span className="text-[10px] text-emerald-600 font-bold">{(sug.confidence * 100).toFixed(0)}{t("% Match")}</span>
                                        </div>
                                        <p className="text-[10.5px] text-muted dark:text-muted truncate">
                                            {t("CBS:")}{sug.internal_item.source_reference || "No Ref"} {t("↔ EXT:")}{sug.external_item.source_reference || "No Ref"}
                                        </p>
                                        <div className="flex items-center justify-between mt-2 pt-1 border-t border-rule dark:border-slate-800">
                                            <span className="text-[10px] text-muted">{sug.reason}</span>
                                            <button
                                                onClick={() => acceptSuggestionMutation.mutate(sug)}
                                                className="text-[10.5px] font-bold text-emerald-600 hover:text-emerald-700"
                                            >
                                                {t("Accept Link")}</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    )}

                    {/* DUAL LEDGER SPLIT PANE */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between bg-paper-2 dark:bg-slate-900/80 p-3.5 rounded-xl border border-rule dark:border-slate-800">
                            <div className="flex items-center gap-2">
                                <IconScale className="w-4 h-4 text-accent" />
                                <h3 className="text-xs font-bold text-ink dark:text-white">
                                    {t("Dual Ledger Comparison & Manual Pairing Studio")}</h3>
                            </div>

                            <Button
                                onClick={() => matchMutation.mutate()}
                                disabled={!selectedInternalItemId || !selectedExternalItemId || matchMutation.isPending}
                                className={`text-xs py-1.5 px-4 font-bold shadow-xs transition ${
                                    selectedInternalItemId && selectedExternalItemId
                                        ? "bg-cyan-600 hover:bg-cyan-700 text-white animate-pulse"
                                        : "bg-slate-200 dark:bg-slate-800 text-muted cursor-not-allowed"
                                }`}
                            >
                                <IconLink className="w-3.5 h-3.5 mr-1.5" />
                                <span>{matchMutation.isPending ? "Linking..." : "Pair Selected Items (1-to-1)"}</span>
                            </Button>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {/* LEFT: CBS INTERNAL LEDGER */}
                            <Card className="p-4 border-t-4 border-t-indigo-600 dark:bg-slate-900/70 dark:border-slate-800">
                                <div className="flex items-center justify-between pb-2.5 border-b border-rule dark:border-slate-800 mb-3">
                                    <div className="flex items-center gap-1.5">
                                        <IconBuilding className="w-4 h-4 text-accent" />
                                        <span className="font-bold text-xs text-ink dark:text-white">
                                            {t("CBS Core Ledger (")}{analysisReport?.internal_items.length || 0})
                                        </span>
                                    </div>
                                    <span className="text-[11px] font-mono text-accent dark:text-indigo-400 font-bold">
                                        {t("Total:")}{formatBalance(analysisReport?.total_internal_amount || 0)} {t("RWF")}</span>
                                </div>

                                <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                                    {!analysisReport || analysisReport.internal_items.length === 0 ? (
                                        <div className="py-12 text-center text-xs text-muted">
                                            {t("No CBS records loaded. Click \"Fetch CBS Ledger\" above.")}</div>
                                    ) : (
                                        analysisReport.internal_items.map((item) => {
                                            const isSelected = selectedInternalItemId === item.id;
                                            const isMatched = item.status_code === "MATCHED";

                                            return (
                                                <div
                                                    key={item.id}
                                                    onClick={() => !isMatched && setSelectedInternalItemId(isSelected ? null : item.id)}
                                                    className={`p-2.5 rounded-lg border text-xs transition cursor-pointer ${
                                                        isMatched
                                                            ? "bg-paper-3 dark:bg-slate-800/40 border-rule dark:border-slate-800 opacity-60 cursor-default"
                                                            : isSelected
                                                            ? "bg-indigo-50 dark:bg-indigo-950/50 border-accent ring-2 ring-indigo-400 font-medium"
                                                            : "bg-paper-2 dark:bg-slate-900 border-rule dark:border-slate-800 hover:border-indigo-300"
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono font-bold text-ink dark:text-slate-200">
                                                                {item.source_reference || "No Ref"}
                                                            </span>
                                                            <span className="text-[10px] text-muted">({item.source_date})</span>
                                                        </div>
                                                        <span className={`font-mono font-bold ${item.amount >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                                                            {formatBalance(item.amount)} {item.currency_code}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between mt-1 text-[10.5px] text-muted">
                                                        <span className="truncate max-w-[220px]">{item.description}</span>
                                                        <span
                                                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold  ${
                                                                isMatched
                                                                    ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
                                                                    : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
                                                            }`}
                                                        >
                                                            {item.status_code}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </Card>

                            {/* RIGHT: EXTERNAL STATEMENT */}
                            <Card className="p-4 border-t-4 border-t-cyan-600 dark:bg-slate-900/70 dark:border-slate-800">
                                <div className="flex items-center justify-between pb-2.5 border-b border-rule dark:border-slate-800 mb-3">
                                    <div className="flex items-center gap-1.5">
                                        <IconFileText className="w-4 h-4 text-cyan-600" />
                                        <span className="font-bold text-xs text-ink dark:text-white">
                                            {t("External Statement Lines (")}{analysisReport?.external_items.length || 0})
                                        </span>
                                    </div>
                                    <span className="text-[11px] font-mono text-cyan-700 dark:text-cyan-400 font-bold">
                                        {t("Total:")}{formatBalance(analysisReport?.total_external_amount || 0)} {t("RWF")}</span>
                                </div>

                                <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                                    {!analysisReport || analysisReport.external_items.length === 0 ? (
                                        <div className="py-12 text-center text-xs text-muted">
                                            {t("No statement lines imported. Click \"Import Statement CSV\" above.")}</div>
                                    ) : (
                                        analysisReport.external_items.map((item) => {
                                            const isSelected = selectedExternalItemId === item.id;
                                            const isMatched = item.status_code === "MATCHED";

                                            return (
                                                <div
                                                    key={item.id}
                                                    onClick={() => !isMatched && setSelectedExternalItemId(isSelected ? null : item.id)}
                                                    className={`p-2.5 rounded-lg border text-xs transition cursor-pointer ${
                                                        isMatched
                                                            ? "bg-paper-3 dark:bg-slate-800/40 border-rule dark:border-slate-800 opacity-60 cursor-default"
                                                            : isSelected
                                                            ? "bg-cyan-50 dark:bg-cyan-950/50 border-cyan-500 ring-2 ring-cyan-400 font-medium"
                                                            : "bg-paper-2 dark:bg-slate-900 border-rule dark:border-slate-800 hover:border-cyan-300"
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono font-bold text-ink dark:text-slate-200">
                                                                {item.source_reference || "No Ref"}
                                                            </span>
                                                            <span className="text-[10px] text-muted">({item.source_date})</span>
                                                        </div>
                                                        <span className={`font-mono font-bold ${item.amount >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                                                            {formatBalance(item.amount)} {item.currency_code}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center justify-between mt-1 text-[10.5px] text-muted">
                                                        <span className="truncate max-w-[220px]">{item.description}</span>
                                                        <span
                                                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold  ${
                                                                isMatched
                                                                    ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
                                                                    : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"
                                                            }`}
                                                        >
                                                            {item.status_code}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </Card>
                        </div>
                    </div>

                    {/* CONFIRMED MATCHES REGISTRY */}
                    <Card className="p-4 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-xs font-bold text-ink dark:text-white flex items-center gap-2">
                                <IconLink className="w-4 h-4 text-emerald-600" />
                                <span>{t("Confirmed Matches in this Batch (")}{matches.length})</span>
                            </h3>
                            {selectedBatch?.status_code === "MATCHING" && (
                                <Button
                                    onClick={() =>
                                        updateBatchStatusMutation.mutate({
                                            batchId: selectedBatch.id,
                                            status: "COMPLETED",
                                        })
                                    }
                                    className="text-xs py-1 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                >
                                    {t("Complete & Close Batch")}</Button>
                            )}
                        </div>

                        {matchesLoading ? (
                            <div className="py-8 flex justify-center"><Spinner /></div>
                        ) : matches.length === 0 ? (
                            <p className="text-xs text-muted text-center py-6">
                                {t("No confirmed matches yet. Select an item from CBS and Statement to pair manually or accept suggestions above.")}</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800 text-[10px] font-bold text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            <th className="py-2.5 px-3">{t("Match Type")}</th>
                                            <th className="py-2.5 px-3">{t("Confidence")}</th>
                                            <th className="py-2.5 px-3">{t("Matched At")}</th>
                                            <th className="py-2.5 px-3">{t("Notes")}</th>
                                            <th className="py-2.5 px-3 text-right">{t("Action")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-mono text-[11px]">
                                        {matches.map((m) => (
                                            <tr key={m.id} className="hover:bg-paper-3 dark:hover:bg-slate-800/50">
                                                <td className="py-2 px-3 font-semibold text-ink dark:text-white font-sans">{m.match_type_code}</td>
                                                <td className="py-2 px-3 text-emerald-600 font-bold">{(m.confidence * 100).toFixed(0)}%</td>
                                                <td className="py-2 px-3 text-muted">{m.matched_at ? new Date(m.matched_at).toLocaleString() : t("N/A")}</td>
                                                <td className="py-2 px-3 font-sans text-muted max-w-xs truncate">{m.notes || "Standard exact match"}</td>
                                                <td className="py-2 px-3 text-right font-sans">
                                                    <Button
                                                        onClick={() => unmatchMutation.mutate(m.id)}
                                                        disabled={unmatchMutation.isPending}
                                                        className="text-[10.5px] py-0.5 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-semibold"
                                                    >
                                                        {t("Unmatch")}</Button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 3: CLIENT ACCOUNTS BALANCE VS MOVEMENTS AUDIT
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "client_accounts" && (
                <div className="space-y-4">
                    {/* Sub-KPI Executive Summary Cards */}
                    {clientAccountsData && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                            <div className="bg-paper-2 dark:bg-slate-900/70 p-3.5 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs">
                                <p className="text-[10px] font-semibold text-muted dark:text-muted ">{t("Audited Accounts")}</p>
                                <p className="text-xl font-bold text-ink dark:text-white mt-0.5 tabular-nums">{accountAuditStats.auditedCount}</p>
                            </div>
                            <div className="bg-paper-2 dark:bg-slate-900/70 p-3.5 rounded-xl border border-emerald-200/80 dark:border-emerald-900 bg-emerald-50/20 shadow-xs">
                                <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400  flex items-center gap-1">
                                    <IconCheckCircle className="w-3.5 h-3.5" />
                                    <span>{t("Balanced")}</span>
                                </p>
                                <p className="text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono mt-0.5 tabular-nums">
                                    {accountAuditStats.balancedCount}{" "}
                                    <span className="text-xs font-normal text-emerald-600">({accountAuditStats.balancedPercentage.toFixed(1)}%)</span>
                                </p>
                            </div>
                            <div className={`p-3.5 rounded-xl border shadow-xs ${
                                accountAuditStats.discrepantCount > 0
                                    ? "bg-rose-50/50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-900 text-rose-900 dark:text-rose-300"
                                    : "bg-paper-2 dark:bg-slate-900/70 border-rule/80 dark:border-slate-800 text-ink dark:text-white"
                            }`}>
                                <p className={`text-[10px] font-semibold  flex items-center gap-1 ${
                                    accountAuditStats.discrepantCount > 0 ? "text-rose-700 dark:text-rose-400" : "text-muted dark:text-muted"
                                }`}>
                                    <IconAlertTriangle className="w-3.5 h-3.5" />
                                    <span>{t("Discrepant")}</span>
                                </p>
                                <p className={`text-xl font-bold font-mono mt-0.5 tabular-nums ${
                                    accountAuditStats.discrepantCount > 0 ? "text-rose-700 dark:text-rose-400" : ""
                                }`}>
                                    {accountAuditStats.discrepantCount}
                                </p>
                            </div>
                            <div className="bg-paper-2 dark:bg-slate-900/70 p-3.5 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs">
                                <p className="text-[10px] font-semibold text-muted dark:text-muted ">{t("Actual Balances")}</p>
                                <p className="text-xs font-bold text-ink dark:text-white font-mono mt-1.5 truncate tabular-nums">
                                    {formatBalance(clientAccountsData.total_actual_balance)} {t("RWF")}</p>
                            </div>
                            <div className="bg-paper-2 dark:bg-slate-900/70 p-3.5 rounded-xl border border-rule/80 dark:border-slate-800 shadow-xs">
                                <p className="text-[10px] font-semibold text-muted dark:text-muted ">{t("Tx Movement Sum")}</p>
                                <p className="text-xs font-bold text-cyan-700 dark:text-cyan-400 font-mono mt-1.5 truncate tabular-nums">
                                    {formatBalance(clientAccountsData.total_calculated_balance)} {t("RWF")}</p>
                            </div>
                            <div className={`p-3.5 rounded-xl border shadow-xs ${
                                accountAuditStats.totalVariance !== 0
                                    ? "bg-amber-50/60 dark:bg-amber-950/30 border-amber-300 dark:border-amber-900 text-amber-900 dark:text-amber-300"
                                    : "bg-paper-2 dark:bg-slate-900/70 border-rule/80 dark:border-slate-800 text-ink dark:text-white"
                            }`}>
                                <p className={`text-[10px] font-semibold  ${
                                    accountAuditStats.totalVariance !== 0 ? "text-amber-800 dark:text-amber-400" : "text-muted dark:text-muted"
                                }`}>
                                    {t("Total Transaction Variance")}</p>
                                <p className={`text-xs font-bold font-mono mt-1.5 truncate tabular-nums ${
                                    accountAuditStats.totalVariance !== 0 ? "text-amber-700 dark:text-amber-400 font-extrabold" : "text-emerald-600 dark:text-emerald-400"
                                }`}>
                                    {formatBalance(accountAuditStats.totalVariance)} {t("RWF")}</p>
                            </div>
                        </div>
                    )}

                    {/* Filter & Multi-Action Control Bar */}
                    <Card className="p-4 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
                            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                                <div className="relative w-full sm:w-64">
                                    <Input
                                        placeholder={t("Search account #, client name, ID...")}
                                        value={clientAccSearch}
                                        onChange={(e) => setClientAccSearch(e.target.value)}
                                        className="text-xs pl-8 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                                    />
                                    <IconSearch className="w-3.5 h-3.5 text-muted absolute left-2.5 top-3" />
                                </div>
                                <div className="w-36">
                                    <Select
                                        value={clientAccFilter}
                                        onChange={(e) => setClientAccFilter(e.target.value as any)}
                                        className="text-xs dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                                    >
                                        <option value="ALL">{t("All Statuses")}</option>
                                        <option value="DISCREPANCY">{t("Discrepancies Only")}</option>
                                        <option value="BALANCED"> {t("Balanced Only")}</option>
                                    </Select>
                                </div>
                                <div className="w-40">
                                    <Select
                                        value={clientAccTypeFilter}
                                        onChange={(e) => setClientAccTypeFilter(e.target.value)}
                                        className="text-xs dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                                    >
                                        <option value="ALL">{t("All Account Types")}</option>
                                        <option value="SAVINGS">{t("Savings Accounts")}</option>
                                        <option value="CURRENT">{t("Current Accounts")}</option>
                                        <option value="TERM_DEPOSIT">{t("Term Deposit")}</option>
                                        <option value="LOAN">{t("Loan Accounts")}</option>
                                        <option value="SHARE_CAPITAL">{t("Share Capital")}</option>
                                    </Select>
                                </div>

                                <button
                                    onClick={() => setHighVarianceOnly(!highVarianceOnly)}
                                    className={`text-xs px-2.5 py-1.5 rounded-lg border font-semibold flex items-center gap-1.5 transition ${
                                        highVarianceOnly
                                            ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300"
                                            : "bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-muted border-rule dark:border-slate-700"
                                    }`}
                                >
                                    <span>{t("High Variance (&gt;100k)")}</span>
                                </button>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                {selectedAccIds.size > 0 && canManageRecon && (
                                    <Button
                                        onClick={() => setShowBulkSyncModal(true)}
                                        className="text-xs py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5 shadow-xs animate-pulse"
                                    >
                                        <IconZap className="w-3.5 h-3.5" />
                                        <span>{t("Batch Re-sync (")}{selectedAccIds.size})</span>
                                    </Button>
                                )}

                                <Button
                                    onClick={handleExportCSV}
                                    className="text-xs py-1.5 px-3 bg-paper-3 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-ink-2 dark:text-slate-300 border border-rule-2 dark:border-slate-700 font-semibold flex items-center gap-1.5"
                                >
                                    <IconDownload className="w-3.5 h-3.5" />
                                    <span>{t("Export CSV")}</span>
                                </Button>

                                <Button
                                    onClick={() => refetchClientAccounts()}
                                    disabled={clientAccountsLoading}
                                    className="text-xs py-1.5 px-3 bg-accent hover:bg-accent-hover text-white font-semibold flex items-center gap-1.5 shadow-xs"
                                >
                                    <IconRefresh className="w-3.5 h-3.5" />
                                    <span>{clientAccountsLoading ? "Auditing..." : t("Refresh")}</span>
                                </Button>
                            </div>
                        </div>

                        {/* Audit Comparison Table */}
                        {clientAccountsLoading ? (
                            <div className="py-16 flex justify-center"><Spinner /></div>
                        ) : displayedClientAccounts.length === 0 ? (
                            <Empty message={t("No client accounts matched the selected audit filter criteria.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800/80 text-[10.5px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            {canManageRecon && (
                                                <th className="py-3 px-3 w-8">
                                                    <input
                                                        type="checkbox"
                                                        checked={
                                                            displayedClientAccounts.length > 0 &&
                                                            displayedClientAccounts.every((a) => selectedAccIds.has(a.account_id))
                                                        }
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setSelectedAccIds(new Set(displayedClientAccounts.map((a) => a.account_id)));
                                                            } else {
                                                                setSelectedAccIds(new Set());
                                                            }
                                                        }}
                                                        className="w-4 h-4 rounded text-accent"
                                                    />
                                                </th>
                                            )}
                                            <th className="py-3 px-4">{t("Client & Account")}</th>
                                            <th className="py-3 px-4 text-right">{t("Actual Balance")}</th>
                                            <th className="py-3 px-4 text-right">{t("Calculated Tx Movements")}</th>
                                            <th className="py-3 px-4 text-right">{t("GL Journal Movement")}</th>
                                            <th className="py-3 px-4 text-center">{t("Audit Status")}</th>
                                            <th className="py-3 px-4 text-right">{t("Variance")}</th>
                                            <th className="py-3 px-4 text-right">{t("Actions")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                        {displayedClientAccounts.map((item) => {
                                            const isDiscrepancy = item.reconciliation_status !== "BALANCED";
                                            const isChecked = selectedAccIds.has(item.account_id);

                                            return (
                                                <tr
                                                    key={item.account_id}
                                                    className={`hover:bg-paper-3/80 dark:hover:bg-slate-800/40 transition ${
                                                        isDiscrepancy ? "bg-rose-50/25 dark:bg-rose-950/20" : ""
                                                    }`}
                                                >
                                                    {canManageRecon && (
                                                        <td className="py-3 px-3">
                                                            <input
                                                                type="checkbox"
                                                                checked={isChecked}
                                                                onChange={(e) => {
                                                                    const next = new Set(selectedAccIds);
                                                                    if (e.target.checked) next.add(item.account_id);
                                                                    else next.delete(item.account_id);
                                                                    setSelectedAccIds(next);
                                                                }}
                                                                className="w-4 h-4 rounded text-accent"
                                                            />
                                                        </td>
                                                    )}
                                                    <td className="py-3 px-4">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono font-bold text-ink dark:text-white">
                                                                {item.account_number}
                                                            </span>
                                                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300 border border-rule dark:border-slate-700">
                                                                {item.account_type_code}
                                                            </span>
                                                            <span className="text-[10px] font-mono text-cyan-700 dark:text-cyan-400 font-bold">
                                                                {item.currency_code}
                                                            </span>
                                                        </div>
                                                        <div className="text-[11px] text-ink-2 dark:text-muted mt-0.5 flex items-center gap-1.5 flex-wrap">
                                                            <span className="font-semibold text-ink dark:text-slate-200">
                                                                {item.client_name || "Account Holder"}
                                                            </span>
                                                            {item.client_number && (
                                                                <span className="text-[10px] text-muted">
                                                                    {t("(ID:")}{item.client_number})
                                                                </span>
                                                            )}
                                                            {item.branch_name && (
                                                                <span className="text-[10px] text-muted">
                                                                    • {item.branch_name}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>

                                                    <td className="py-3 px-4 text-right">
                                                        <p className="font-mono font-bold text-ink dark:text-white tabular-nums">
                                                            {formatBalance(item.actual_ledger_balance)} {item.currency_code}
                                                        </p>
                                                        <p className="text-[10px] text-muted font-mono">
                                                            {t("Avail:")}{formatBalance(item.actual_available_balance)}
                                                            {item.actual_blocked_amount > 0 && (
                                                                <span className="text-amber-600 ml-1">
                                                                    {t("(Blk:")}{formatBalance(item.actual_blocked_amount)})
                                                                </span>
                                                            )}
                                                        </p>
                                                    </td>

                                                    <td className="py-3 px-4 text-right">
                                                        <p className="font-mono font-bold text-cyan-700 dark:text-cyan-400 tabular-nums">
                                                            {formatBalance(item.calculated_tx_balance)} {item.currency_code}
                                                        </p>
                                                        <p className="text-[10px] text-muted font-mono">
                                                            {t("Opening:")} {formatBalance(item.opening_balance)}
                                                            {" · "}
                                                            <span className="text-emerald-600">+{formatBalance(item.total_tx_credits)}</span>
                                                            {" / "}
                                                            <span className="text-rose-600">-{formatBalance(item.total_tx_debits)}</span>
                                                            <span className="ml-1 text-muted">({item.tx_count} {t("txs)")}</span>
                                                        </p>
                                                        {(item.loan_disbursement_count > 0 || item.loan_repayment_count > 0) && (
                                                            <p className="text-[10px] text-violet-700 dark:text-violet-300">
                                                                {t("Loans:")} {item.loan_disbursement_count} {t("disbursements")} (
                                                                {formatBalance(item.loan_disbursement_amount)}),{" "}
                                                                {item.loan_repayment_count} {t("repayment entries")} (
                                                                {formatBalance(item.loan_repayment_amount)})
                                                                {item.loan_disbursement_fee_count > 0 && (
                                                                    <> · {t("fees")} {formatBalance(item.loan_disbursement_fee_amount)}</>
                                                                )}
                                                                {item.loan_reconciliation_issue_count > 0 && (
                                                                    <strong className="ml-1 text-rose-600 dark:text-rose-400">
                                                                        {item.loan_reconciliation_issue_count} {t("posting issues")}
                                                                    </strong>
                                                                )}
                                                            </p>
                                                        )}
                                                        {item.loan_reconciliation_issue_count > 0 && (
                                                            <p className="text-[10px] font-mono text-rose-600 dark:text-rose-400">
                                                                {t("Loan variance:")} {formatBalance(item.loan_reconciliation_variance)} {item.currency_code}
                                                            </p>
                                                        )}
                                                    </td>

                                                    <td className="py-3 px-4 text-right">
                                                        <p className="font-mono font-bold text-accent dark:text-indigo-400 tabular-nums">
                                                            {formatBalance(item.calculated_gl_balance)} {item.currency_code}
                                                        </p>
                                                        <p className="text-[10px] text-muted font-mono">
                                                            <span className="text-emerald-600">+{formatBalance(item.total_gl_credits)}</span>
                                                            {" / "}
                                                            <span className="text-rose-600">-{formatBalance(item.total_gl_debits)}</span>
                                                            <span className="ml-1 text-muted">({item.gl_lines_count} {t("linked lines)")}</span>
                                                        </p>
                                                    </td>

                                                    <td className="py-3 px-4 text-center">
                                                        {!isDiscrepancy ? (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                                                <IconCheckCircle className="w-3 h-3 text-emerald-600" />
                                                                <span>{t("Balanced")}</span>
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800 animate-pulse">
                                                                <IconAlertTriangle className="w-3 h-3 text-rose-600" />
                                                                <span>{t("Discrepancy")}</span>
                                                            </span>
                                                        )}
                                                    </td>

                                                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                                                        {item.tx_variance === 0 ? (
                                                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">0.00 {item.currency_code}</span>
                                                        ) : (
                                                            <div>
                                                                <span className="text-rose-600 dark:text-rose-400 font-bold">
                                                                    {item.tx_variance > 0 ? "+" : ""}
                                                                    {formatBalance(item.tx_variance)} {item.currency_code}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </td>

                                                    <td className="py-3 px-4 text-right">
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <Button
                                                                onClick={() => {
                                                                    setSelectedInspectAccountId(item.account_id);
                                                                    setInspectSubTab("transactions");
                                                                }}
                                                                className="text-xs py-1 px-2.5 bg-paper-3 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-ink dark:text-slate-200 border border-rule dark:border-slate-700 font-semibold"
                                                            >
                                                                {t("Inspect")}</Button>

                                                            {canManageRecon && Math.abs(item.tx_variance) >= 0.01 && (
                                                                <Button
                                                                    onClick={() => {
                                                                        if (window.confirm(t("Re-sync balance for account {{account}}? This adjusts ledger balance from {{actual}} to {{calculated}} to match verified transactions.", {
                                                                            account: item.account_number,
                                                                            actual: formatBalance(item.actual_ledger_balance),
                                                                            calculated: formatBalance(item.calculated_tx_balance),
                                                                        }))) {
                                                                            syncAccountBalanceMutation.mutate({
                                                                                accountId: item.account_id,
                                                                                reason: "Supervisor audited balance re-synchronization with core transaction movements",
                                                                            });
                                                                        }
                                                                    }}
                                                                    disabled={syncAccountBalanceMutation.isPending}
                                                                    className="text-xs py-1 px-2.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-800 font-bold"
                                                                >
                                                                    {t("Re-sync")}</Button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 4: RECONCILIATION ACCOUNTS (PAIRINGS)
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "accounts" && (
                <div className="space-y-4">
                    <Card className="p-5 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-sm font-bold text-ink dark:text-white">{t("Reconciliation Pairing Accounts")}</h3>
                                <p className="text-xs text-muted dark:text-muted">
                                    {t("Configure core GL accounts paired with external counterparty nostro, mobile money switch, or central bank accounts")}</p>
                            </div>
                            {canManageRecon && (
                                <Button
                                    onClick={() => {
                                        setAccountForm({
                                            institution_id: selectedInstId,
                                            code: `REC-${Date.now().toString().slice(-4)}`,
                                            name: "",
                                            description: "",
                                            source_code: "EXTERNAL_BANK",
                                            currency_code: "RWF",
                                            external_source: "Central Bank (BNR) / Commercial Bank Nostro",
                                            external_account_ref: "",
                                            gl_account_id: glAccounts[0]?.id || null,
                                            account_id: null,
                                            default_rule_id: rules[0]?.id || null,
                                        });
                                        setShowNewAccountModal(true);
                                    }}
                                    className="text-xs py-1.5 px-3 bg-accent hover:bg-accent-hover text-white font-bold"
                                >
                                    {t("+ New Pairing Account")}</Button>
                            )}
                        </div>

                        {accountsLoading ? (
                            <div className="py-12 flex justify-center"><Spinner /></div>
                        ) : accounts.length === 0 ? (
                            <Empty message={t("No reconciliation pairing accounts configured yet.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800/80 text-[10.5px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            <th className="py-3 px-4">{t("Code & Name")}</th>
                                            <th className="py-3 px-4">{t("Internal GL Mapping")}</th>
                                            <th className="py-3 px-4">{t("External Counterparty")}</th>
                                            <th className="py-3 px-4">{t("Currency")}</th>
                                            <th className="py-3 px-4">{t("Default Rule")}</th>
                                            <th className="py-3 px-4 text-center">{t("Status")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                        {accounts.map((acct) => {
                                            const rule = rules.find((r) => r.id === acct.default_rule_id);
                                            const glAcc = glAccounts.find((g) => g.id === acct.gl_account_id);
                                            return (
                                                <tr key={acct.id} className="hover:bg-paper-3 dark:hover:bg-slate-800/40">
                                                    <td className="py-3 px-4">
                                                        <p className="font-bold text-ink dark:text-white">{acct.name}</p>
                                                        <p className="text-[10.5px] font-mono text-muted">{acct.code}</p>
                                                    </td>
                                                    <td className="py-3 px-4 font-mono text-[11px]">
                                                        {glAcc ? `${t("GL:")} ${glAcc.code} - ${glAcc.name}` : t("Unlinked")}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <p className="font-semibold text-ink dark:text-slate-200">{acct.external_source || "External"}</p>
                                                        <p className="text-[10.5px] font-mono text-muted">{acct.external_account_ref || t("N/A")}</p>
                                                    </td>
                                                    <td className="py-3 px-4 font-mono font-bold text-ink-2 dark:text-slate-300">{acct.currency_code}</td>
                                                    <td className="py-3 px-4 text-muted">{rule?.name || "Standard Default"}</td>
                                                    <td className="py-3 px-4 text-center">
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            acct.is_active ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300" : "bg-paper-3 dark:bg-slate-800 text-ink-2"
                                                        }`}>
                                                            {acct.is_active ? t("Active") : "Inactive"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 5: MATCHING RULES
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "rules" && (
                <div className="space-y-4">
                    <Card className="p-5 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-sm font-bold text-ink dark:text-white">{t("Reconciliation Matching Rules")}</h3>
                                <p className="text-xs text-muted dark:text-muted">
                                    {t("Define tolerances for amount differences, date drift, and reference heuristics")}</p>
                            </div>
                            {canManageRecon && (
                                <Button
                                    onClick={() => {
                                        setRuleForm({
                                            institution_id: selectedInstId,
                                            code: `RULE-${Date.now().toString().slice(-4)}`,
                                            name: "",
                                            description: "",
                                            source_code: "BANK_STATEMENT",
                                            matching_criteria: { match_on: ["reference", "amount"] },
                                            tolerance_amount: 0,
                                            tolerance_percent: 0,
                                            date_tolerance_days: 3,
                                            auto_match_exact: true,
                                            require_same_direction: true,
                                            priority: 100,
                                        });
                                        setShowNewRuleModal(true);
                                    }}
                                    className="text-xs py-1.5 px-3 bg-accent hover:bg-accent-hover text-white font-bold"
                                >
                                    {t("+ New Matching Rule")}</Button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                            {rules.map((r) => (
                                <div key={r.id} className="p-4 rounded-xl border border-rule dark:border-slate-800 bg-paper-2 dark:bg-slate-900 shadow-2xs space-y-2.5">
                                    <div className="flex items-center justify-between">
                                        <span className="font-mono text-xs font-bold text-ink dark:text-white">{r.name}</span>
                                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300">
                                            {t("Priority")}{r.priority}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-muted dark:text-muted">{r.description || "Standard matching rule"}</p>
                                    <div className="pt-2 border-t border-rule dark:border-slate-800 grid grid-cols-2 gap-2 text-[10.5px]">
                                        <div>
                                            <span className="text-muted">{t("Amount Tol:")}</span>{" "}
                                            <span className="font-mono font-bold text-ink dark:text-slate-200">±{r.tolerance_amount} {t("RWF")}</span>
                                        </div>
                                        <div>
                                            <span className="text-muted">{t("Date Drift:")}</span>{" "}
                                            <span className="font-mono font-bold text-ink dark:text-slate-200">±{r.date_tolerance_days} {t("days")}</span>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 6: EXCEPTION REGISTER
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "exceptions" && (
                <div className="space-y-4">
                    <Card className="p-5 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-sm font-bold text-ink dark:text-white">{t("Exception Register")}</h3>
                                <p className="text-xs text-muted dark:text-muted">
                                    {t("Audit register of unmatched or disputed items requiring supervisory resolution")}</p>
                            </div>
                        </div>

                        {exceptionsLoading ? (
                            <div className="py-12 flex justify-center"><Spinner /></div>
                        ) : exceptions.length === 0 ? (
                            <Empty message={t("No open exceptions registered for this batch.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800/80 text-[10.5px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            <th className="py-3 px-4">{t("Exception Type")}</th>
                                            <th className="py-3 px-4">{t("Description & Reason")}</th>
                                            <th className="py-3 px-4 text-right">{t("Amount")}</th>
                                            <th className="py-3 px-4 text-center">{t("Status")}</th>
                                            <th className="py-3 px-4 text-right">{t("Action")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                        {exceptions.map((exc) => (
                                            <tr key={exc.id} className="hover:bg-paper-3 dark:hover:bg-slate-800/40">
                                                <td className="py-3 px-4 font-mono font-bold text-rose-600">{exc.exception_type_code}</td>
                                                <td className="py-3 px-4">
                                                    <p className="font-semibold text-ink dark:text-white">{exc.description}</p>
                                                    <p className="text-[10.5px] text-muted">{exc.reason}</p>
                                                </td>
                                                <td className="py-3 px-4 text-right font-mono font-bold">
                                                    {formatBalance(exc.amount || 0)} {exc.currency_code || t("RWF")}
                                                </td>
                                                <td className="py-3 px-4 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        exc.status_code === "RESOLVED" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                                                    }`}>
                                                        {exc.status_code}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    {exc.status_code === "OPEN" && (
                                                        <Button
                                                            onClick={() => setShowResolveExceptionModal(exc)}
                                                            className="text-xs py-1 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                                        >
                                                            {t("Resolve")}</Button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                TAB 7: CORRECTIVE ADJUSTMENTS
                ══════════════════════════════════════════════════════════════════ */}
            {activeTab === "adjustments" && (
                <div className="space-y-4">
                    <Card className="p-5 dark:bg-slate-900/70 dark:border-slate-800">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-sm font-bold text-ink dark:text-white">{t("Corrective Adjustments")}</h3>
                                <p className="text-xs text-muted dark:text-muted">
                                    {t("Audited accounting adjustments to eliminate verified ledger variances")}</p>
                            </div>
                            {canManageRecon && (
                                <Button
                                    onClick={() => {
                                        setAdjForm({
                                            adjustment_number: `ADJ-${Date.now().toString().slice(-6)}`,
                                            amount: 0,
                                            currency_code: "RWF",
                                            description: "",
                                            reason: "",
                                        });
                                        setShowAdjustmentModal(true);
                                    }}
                                    className="text-xs py-1.5 px-3 bg-teal-600 hover:bg-teal-700 text-white font-bold"
                                >
                                    {t("+ Post Adjustment")}</Button>
                            )}
                        </div>

                        {adjustmentsLoading ? (
                            <div className="py-12 flex justify-center"><Spinner /></div>
                        ) : adjustments.length === 0 ? (
                            <Empty message={t("No corrective adjustments recorded for this batch.")} />
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                    <thead className="bg-paper-3 dark:bg-slate-800/80 text-[10.5px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800">
                                        <tr>
                                            <th className="py-3 px-4">{t("Adj #")}</th>
                                            <th className="py-3 px-4">{t("Description & Reason")}</th>
                                            <th className="py-3 px-4 text-right">{t("Amount")}</th>
                                            <th className="py-3 px-4 text-center">{t("Status")}</th>
                                            <th className="py-3 px-4">{t("Posted At")}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                        {adjustments.map((adj) => (
                                            <tr key={adj.id} className="hover:bg-paper-3 dark:hover:bg-slate-800/40">
                                                <td className="py-3 px-4 font-mono font-bold text-ink dark:text-white">{adj.adjustment_number}</td>
                                                <td className="py-3 px-4">
                                                    <p className="font-semibold text-ink dark:text-white">{adj.description}</p>
                                                    <p className="text-[10.5px] text-muted">{adj.reason}</p>
                                                </td>
                                                <td className="py-3 px-4 text-right font-mono font-bold text-accent dark:text-indigo-400">
                                                    {formatBalance(adj.amount)} {adj.currency_code}
                                                </td>
                                                <td className="py-3 px-4 text-center">
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                        adj.status_code === "POSTED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                                                    }`}>
                                                        {adj.status_code}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-muted font-mono text-[11px]">
                                                    {adj.posted_at ? new Date(adj.posted_at).toLocaleString() : "Unposted"}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                </div>
            )}

            {/* ══════════════════════════════════════════════════════════════════
                MODALS
                ══════════════════════════════════════════════════════════════════ */}

            {/* Modal: New Batch */}
            {showNewBatchModal && (
                <Modal title={t("Initialize Reconciliation Batch")} onClose={() => setShowNewBatchModal(false)}>
                    <div className="space-y-4">
                        <Field label={t("Reconciliation Pairing Account *")}>
                            <Select
                                value={batchForm.reconciliation_account_id}
                                onChange={(e) => setBatchForm({ ...batchForm, reconciliation_account_id: e.target.value })}
                            >
                                <option value="">{t("Select Pairing Account...")}</option>
                                {accounts.map((a) => (
                                    <option key={a.id} value={a.id}>
                                        {a.name} ({a.code}), {a.external_source}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Batch Number *")}>
                                <Input
                                    value={batchForm.batch_number}
                                    onChange={(e) => setBatchForm({ ...batchForm, batch_number: e.target.value })}
                                />
                            </Field>
                            <Field label={t("Batch Date *")}>
                                <Input
                                    type="date"
                                    value={batchForm.batch_date}
                                    onChange={(e) => setBatchForm({ ...batchForm, batch_date: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Period Start *")}>
                                <Input
                                    type="date"
                                    value={batchForm.period_start}
                                    onChange={(e) => setBatchForm({ ...batchForm, period_start: e.target.value })}
                                />
                            </Field>
                            <Field label={t("Period End *")}>
                                <Input
                                    type="date"
                                    value={batchForm.period_end}
                                    onChange={(e) => setBatchForm({ ...batchForm, period_end: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Opening Balance (RWF)")}>
                                <Input
                                    type="number"
                                    value={batchForm.opening_balance}
                                    onChange={(e) => setBatchForm({ ...batchForm, opening_balance: parseFloat(e.target.value) || 0 })}
                                />
                            </Field>
                            <Field label={t("Closing Balance (RWF)")}>
                                <Input
                                    type="number"
                                    value={batchForm.closing_balance}
                                    onChange={(e) => setBatchForm({ ...batchForm, closing_balance: parseFloat(e.target.value) || 0 })}
                                />
                            </Field>
                        </div>

                        <Field label={t("Notes / Run Description")}>
                            <Input
                                placeholder={t("E.g. Monthly Central Bank Nostro settlement check")}
                                value={batchForm.notes || ""}
                                onChange={(e) => setBatchForm({ ...batchForm, notes: e.target.value })}
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowNewBatchModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => createBatchMutation.mutate(batchForm)}
                                disabled={createBatchMutation.isPending || !batchForm.reconciliation_account_id}
                                className="bg-accent hover:bg-accent-hover text-white font-bold"
                            >
                                {createBatchMutation.isPending ? "Creating..." : "Create Batch & Launch Studio"}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: Smart Import Statement CSV */}
            {showImportCSVModal && (
                <Modal title={t("Import External Bank Statement")} onClose={() => setShowImportCSVModal(false)} size="2xl">
                    <div className="space-y-4">
                        <div className="flex items-center justify-between p-3 bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 rounded-xl text-xs">
                            <div className="flex items-center gap-2">
                                <IconSparkles className="w-4 h-4 text-cyan-600" />
                                <span>{t("Paste statement rows or drop CSV. Standard Format:")}<code>{t("Date, Reference, Amount, Description")}</code></span>
                            </div>
                            <button
                                onClick={handleDownloadSampleCSV}
                                className="text-cyan-700 dark:text-cyan-300 hover:underline font-bold flex items-center gap-1 shrink-0"
                            >
                                <IconDownload className="w-3.5 h-3.5" />
                                <span>{t("Sample CSV")}</span>
                            </button>
                        </div>

                        <textarea
                            rows={8}
                            value={csvRawText}
                            onChange={(e) => {
                                setCsvRawText(e.target.value);
                                const lines = e.target.value.trim().split("\n");
                                setCsvParsedRows(lines.filter((l) => l.trim().length > 0));
                            }}
                            placeholder={`2026-10-01, TX-9842, 150000, Bank Nostro Credit Wire\n2026-10-02, TX-9843, -25000, Interbank Settlement Fee\n2026-10-03, RSW-5510, 500000, RSwitch Switch Clearing`}
                            className="w-full text-xs font-mono p-3 rounded-xl border border-rule-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-cyan-500 focus:outline-none"
                        />

                        {csvParsedRows.length > 0 && (
                            <div className="text-[11px] text-muted dark:text-muted flex items-center justify-between font-mono">
                                <span>{t("Detected")}{csvParsedRows.length} {t("statement line(s) ready for parsing")}</span>
                                <span className="text-emerald-600 font-bold"> {t("Ready to commit")}</span>
                            </div>
                        )}

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowImportCSVModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => importCSVMutation.mutate(csvRawText)}
                                disabled={importCSVMutation.isPending || !csvRawText.trim()}
                                className="bg-cyan-600 hover:bg-cyan-700 text-white font-bold"
                            >
                                {importCSVMutation.isPending ? "Importing..." : "Parse & Import Statement Lines"}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: Bulk Client Accounts Re-sync */}
            {showBulkSyncModal && (
                <Modal title={t("Batch Balance Re-synchronization")} onClose={() => setShowBulkSyncModal(false)}>
                    <div className="space-y-4">
                        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-300 text-xs">
                            <p className="font-bold flex items-center gap-1.5 mb-1">
                                <IconZap className="w-4 h-4 text-amber-600" />
                                <span>{t("Batch Re-synchronization Confirmation")}</span>
                            </p>
                            <p>
                                {t("You are about to re-sync")}<strong>{selectedAccIds.size} {t("account(s)")}</strong> {t("with their verified core transaction ledger history. Actual balances will be recalculated to match total credits minus debits.")}</p>
                        </div>

                        <Field label={t("Supervisory Audit Reason *")}>
                            <Input
                                value={syncReason}
                                onChange={(e) => setSyncReason(e.target.value)}
                                placeholder={t("E.g. Quarterly balance audit adjustment")}
                                className="text-xs"
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowBulkSyncModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => bulkSyncMutation.mutate(Array.from(selectedAccIds))}
                                disabled={bulkSyncMutation.isPending}
                                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
                            >
                                {bulkSyncMutation.isPending ? t("Re-syncing...") : t("Confirm Re-sync ({{count}})", { count: selectedAccIds.size })}
                            </Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: Client Account Movements Inspector */}
            {selectedInspectAccountId && (
                <Modal
                    isOpen={true}
                    title={t("Client Account Movement Audit: {{account}}", {
                        account: movementsDetail?.account.account_number || t("Loading..."),
                    })}
                    subtitle={t("Detailed audit trail of actual account balance against historical transactions and linked double-entry journal entries")}
                    onClose={() => setSelectedInspectAccountId(null)}
                    size="4xl"
                >
                    {movementsLoading || !movementsDetail ? (
                        <div className="py-16 flex justify-center"><Spinner /></div>
                    ) : (
                        <div className="space-y-4">
                            {/* Account Balance Summary Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 bg-paper-3 dark:bg-slate-800/60 rounded-xl border border-rule dark:border-slate-800">
                                <div>
                                    <p className="text-[10px] font-bold text-muted ">{t("Account & Client")}</p>
                                    <p className="text-sm font-bold text-ink dark:text-white mt-0.5 font-mono">
                                        {movementsDetail.account.account_number}
                                    </p>
                                    <p className="text-xs text-ink-2 dark:text-slate-300 font-medium">
                                        {movementsDetail.account.client_name || t("N/A")}
                                    </p>
                                    <p className="text-[10.5px] text-muted">
                                        {movementsDetail.account.account_type_code} • {movementsDetail.account.currency_code}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-[10px] font-bold text-muted ">{t("Actual System Balance")}</p>
                                    <div className="mt-0.5 space-y-0.5 font-mono text-xs">
                                        <p className="text-ink dark:text-white font-bold">
                                            {t("Ledger:")}{formatBalance(movementsDetail.account.actual_ledger_balance)} {movementsDetail.account.currency_code}
                                        </p>
                                        <p className="text-muted">
                                            {t("Available:")}{formatBalance(movementsDetail.account.actual_available_balance)}
                                        </p>
                                        {movementsDetail.account.actual_blocked_amount > 0 && (
                                            <p className="text-amber-600">
                                                {t("Blocked:")}{formatBalance(movementsDetail.account.actual_blocked_amount)}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <p className="text-[10px] font-bold text-muted ">{t("Verified Movement Sum")}</p>
                                    <div className="mt-0.5 space-y-0.5 font-mono text-xs">
                                        <p className="text-cyan-700 dark:text-cyan-400 font-bold">
                                            {t("Tx Sum:")}{formatBalance(movementsDetail.account.calculated_tx_balance)} {movementsDetail.account.currency_code}
                                        </p>
                                        <p className="text-accent dark:text-indigo-400 font-bold">
                                            {t("Linked GL Activity:")}{formatBalance(movementsDetail.account.calculated_gl_balance)} {movementsDetail.account.currency_code}
                                        </p>
                                        <p className="text-[10px] text-muted font-sans">
                                            {t("Shared current-account control total; informational only, not compared to this client balance.")}
                                        </p>
                                        <p className={`font-bold ${
                                            Math.abs(movementsDetail.account.tx_variance) < 0.01 ? "text-emerald-600" : "text-rose-600"
                                        }`}>
                                            {t("Transaction Variance:")}{movementsDetail.account.tx_variance > 0 ? "+" : ""}{formatBalance(movementsDetail.account.tx_variance)} {movementsDetail.account.currency_code}
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {/* Discrepancy Alert / Re-sync Action */}
                            {Math.abs(movementsDetail.account.tx_variance) >= 0.01 ? (
                                <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl text-rose-900 dark:text-rose-300 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                        <IconAlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                                        <div className="space-y-1">
                                            <strong>{t("Audit Discrepancy Detected:")}</strong>
                                            {Math.abs(movementsDetail.account.tx_variance) >= 0.01 && (
                                                <p>
                                                    {t("Account balance differs from transaction movements by")}{" "}
                                                    <strong>{formatBalance(Math.abs(movementsDetail.account.tx_variance))} {movementsDetail.account.currency_code}</strong>.
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    {canManageRecon && Math.abs(movementsDetail.account.tx_variance) >= 0.01 && (
                                        <Button
                                            onClick={() => {
                                                syncAccountBalanceMutation.mutate({
                                                    accountId: movementsDetail.account.account_id,
                                                    reason: syncReason,
                                                });
                                            }}
                                            disabled={syncAccountBalanceMutation.isPending}
                                            className="text-xs py-1.5 px-3 bg-rose-600 hover:bg-rose-700 text-white font-bold whitespace-nowrap shadow-xs"
                                        >
                                            {syncAccountBalanceMutation.isPending ? "Rebalancing..." : "Re-sync Account Balance"}
                                        </Button>
                                    )}
                                </div>
                            ) : (
                                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl text-emerald-900 dark:text-emerald-300 text-xs flex items-center gap-2">
                                    <IconCheckCircle className="w-4 h-4 text-emerald-600" />
                                    <span>
                                        <strong>{t("Account Reconciled:")}</strong> {t("Actual account ledger balance matches transaction movement history perfectly (0 variance).")}</span>
                                </div>
                            )}
                            {movementsDetail.account.loan_reconciliation_issue_count > 0 && (
                                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl text-amber-900 dark:text-amber-300 text-xs">
                                    <strong>{t("Loan posting discrepancy:")}</strong>{" "}
                                    {movementsDetail.account.loan_reconciliation_issue_count} {t("loan payment or disbursement transaction(s) are missing or do not agree with loan records.")}{" "}
                                    {t("Amount at risk:")}{" "}
                                    <strong>{formatBalance(movementsDetail.account.loan_reconciliation_variance)} {movementsDetail.account.currency_code}</strong>
                                </div>
                            )}

                            {/* Sub-tab navigation */}
                            <div className="flex items-center gap-2 border-b border-rule dark:border-slate-800 pt-1">
                                <button
                                    onClick={() => setInspectSubTab("transactions")}
                                    className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition ${
                                        inspectSubTab === "transactions"
                                            ? "border-cyan-600 text-cyan-700 dark:text-cyan-400 font-bold bg-cyan-50/50 dark:bg-cyan-950/30 rounded-t-md"
                                            : "border-transparent text-muted hover:text-ink dark:hover:text-white"
                                    }`}
                                >
                                    <span>{t("Core Transactions Ledger (")}{movementsDetail.transactions.length})</span>
                                </button>
                                <button
                                    onClick={() => setInspectSubTab("journals")}
                                    className={`px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition ${
                                        inspectSubTab === "journals"
                                            ? "border-cyan-600 text-cyan-700 dark:text-cyan-400 font-bold bg-cyan-50/50 dark:bg-cyan-950/30 rounded-t-md"
                                            : "border-transparent text-muted hover:text-ink dark:hover:text-white"
                                    }`}
                                >
                                    <span>{t("Linked GL Journal Entries (")}{movementsDetail.journal_entries.length})</span>
                                </button>
                            </div>

                            {/* Sub-tab 1: Transactions Table */}
                            {inspectSubTab === "transactions" && (
                                <div>
                                    {movementsDetail.transactions.length === 0 ? (
                                        <p className="text-xs text-muted text-center py-8">
                                            {t("No core transactions recorded for this account.")}</p>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-left text-xs text-ink-2 dark:text-slate-300">
                                                <thead className="bg-paper-3 dark:bg-slate-800 text-[10px] font-bold text-ink-2 dark:text-muted  border-y border-rule dark:border-slate-800 sticky top-0 z-10">
                                                    <tr>
                                                        <th className="py-2.5 px-3">{t("Date / Time")}</th>
                                                        <th className="py-2.5 px-3">{t("Reference")}</th>
                                                        <th className="py-2.5 px-3">{t("Type")}</th>
                                                        <th className="py-2.5 px-3">{t("Narrative")}</th>
                                                        <th className="py-2.5 px-3 text-right">{t("Debit (-)")}</th>
                                                        <th className="py-2.5 px-3 text-right">{t("Credit (+)")}</th>
                                                        <th className="py-2.5 px-3 text-right">{t("Running Balance")}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                                    {movementsDetail.transactions.map((tx) => (
                                                        <tr key={tx.id} className="hover:bg-paper-3 dark:hover:bg-slate-800/40">
                                                            <td className="py-2 px-3 text-[11px] text-muted font-mono whitespace-nowrap">
                                                                {tx.posted_at ? new Date(tx.posted_at).toLocaleString() : (tx.value_date || "N/A")}
                                                            </td>
                                                            <td className="py-2 px-3 font-mono font-bold text-ink dark:text-white">{tx.reference_number}</td>
                                                            <td className="py-2 px-3">
                                                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                                                    {tx.transaction_type_code}
                                                                </span>
                                                            </td>
                                                            <td className="py-2 px-3 text-muted max-w-xs truncate" title={tx.narrative || ""}>
                                                                {tx.narrative || "No narrative"}
                                                            </td>
                                                            <td className="py-2 px-3 text-right font-mono font-bold text-rose-600">
                                                                {tx.direction_code === "DEBIT" ? (
                                                                    <div>
                                                                        <span>-{formatBalance(tx.amount)}</span>
                                                                        {tx.fee_amount && tx.fee_amount > 0 ? (
                                                                            <span className="block text-[10px] text-amber-600 font-normal">
                                                                                {t("+ fee")}{formatBalance(tx.fee_amount)}
                                                                            </span>
                                                                        ) : null}
                                                                    </div>
                                                                ) : "—"}
                                                            </td>
                                                            <td className="py-2 px-3 text-right font-mono font-bold text-emerald-600">
                                                                {tx.direction_code === "CREDIT" ? (
                                                                    <div>
                                                                        <span>+{formatBalance(tx.amount)}</span>
                                                                        {tx.fee_amount && tx.fee_amount > 0 ? (
                                                                            <span className="block text-[10px] text-amber-600 font-normal">
                                                                                {t("- fee")}{formatBalance(tx.fee_amount)}
                                                                            </span>
                                                                        ) : null}
                                                                    </div>
                                                                ) : "—"}
                                                            </td>
                                                            <td className="py-2 px-3 text-right font-mono font-bold text-cyan-700 dark:text-cyan-400">
                                                                {formatBalance(tx.running_balance)}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Sub-tab 2: Journal Entries */}
                            {inspectSubTab === "journals" && (
                                <div className="space-y-3">
                                    {movementsDetail.journal_entries.length === 0 ? (
                                        <p className="text-xs text-muted text-center py-8">
                                            {t("No linked double-entry journal entries found for this account.")}</p>
                                    ) : (
                                        movementsDetail.journal_entries.map((je) => (
                                            <div key={je.id} className="p-3 bg-paper-3/80 dark:bg-slate-800/40 rounded-xl border border-rule dark:border-slate-800 space-y-2">
                                                <div className="flex items-center justify-between text-xs">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono font-bold text-ink dark:text-white">{t("Entry #")}{je.entry_number}</span>
                                                        <span className="text-muted">({je.entry_date || t("N/A")})</span>
                                                        <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300">
                                                            {je.status_code}
                                                        </span>
                                                    </div>
                                                    <span className="text-[11px] text-muted">{je.description}</span>
                                                </div>

                                                <table className="w-full text-left text-[11px] text-ink-2 dark:text-slate-300 bg-paper-2 dark:bg-slate-900 rounded-lg border border-rule dark:border-slate-800">
                                                    <thead className="bg-paper-3/70 dark:bg-slate-800 text-[10px] font-bold text-ink-2 dark:text-muted  border-b border-rule dark:border-slate-800">
                                                        <tr>
                                                            <th className="py-1.5 px-3">{t("GL Account")}</th>
                                                            <th className="py-1.5 px-3">{t("Category")}</th>
                                                            <th className="py-1.5 px-3 text-right">{t("Debit")}</th>
                                                            <th className="py-1.5 px-3 text-right">{t("Credit")}</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-rule dark:divide-slate-800 font-medium">
                                                        {je.lines.map((l, idx) => (
                                                            <tr key={idx}>
                                                                <td className="py-1.5 px-3 font-mono font-semibold text-ink dark:text-white">
                                                                    {l.gl_account_code} <span className="text-muted">({l.gl_account_name})</span>
                                                                </td>
                                                                <td className="py-1.5 px-3">
                                                                    <span className="px-1 py-0.2 rounded text-[9.5px] bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-muted">
                                                                        {l.gl_account_category}
                                                                    </span>
                                                                </td>
                                                                <td className="py-1.5 px-3 text-right font-mono text-rose-600">
                                                                    {l.debit_amount > 0 ? formatBalance(l.debit_amount) : "—"}
                                                                </td>
                                                                <td className="py-1.5 px-3 text-right font-mono text-emerald-600">
                                                                    {l.credit_amount > 0 ? formatBalance(l.credit_amount) : "—"}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        ))
                                    )}
                                </div>
                            )}

                            {/* Footer */}
                            <div className="flex items-center justify-between pt-2 border-t border-rule dark:border-slate-800">
                                <span className="text-[11px] text-muted">
                                    {t("Audited on-demand against Core Ledger & Transactions Repository")}</span>
                                <Button
                                    onClick={() => setSelectedInspectAccountId(null)}
                                    className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300 text-xs py-1.5 px-4 font-semibold"
                                >
                                    {t("Close Inspector")}</Button>
                            </div>
                        </div>
                    )}
                </Modal>
            )}

            {/* Modal: New Pairing Account */}
            {showNewAccountModal && (
                <Modal title={t("Create Reconciliation Pairing Account")} onClose={() => setShowNewAccountModal(false)}>
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Account Code *")}>
                                <Input
                                    value={accountForm.code}
                                    onChange={(e) => setAccountForm({ ...accountForm, code: e.target.value })}
                                />
                            </Field>
                            <Field label={t("Account Name *")}>
                                <Input
                                    placeholder={t("E.g. BNR Central Bank Settlement")}
                                    value={accountForm.name}
                                    onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })}
                                />
                            </Field>
                        </div>

                        <Field label={t("Link to Core General Ledger (GL) Account")}>
                            <Select
                                value={accountForm.gl_account_id || ""}
                                onChange={(e) => setAccountForm({ ...accountForm, gl_account_id: e.target.value || null })}
                            >
                                <option value="">{t("Select GL Account...")}</option>
                                {glAccounts.map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.code}, {g.name} ({g.account_category_code})
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("External Counterparty / Bank")}>
                                <Input
                                    placeholder={t("E.g. National Bank of Rwanda")}
                                    value={accountForm.external_source || ""}
                                    onChange={(e) => setAccountForm({ ...accountForm, external_source: e.target.value })}
                                />
                            </Field>
                            <Field label={t("External Account Number / Ref")}>
                                <Input
                                    placeholder={t("E.g. NOSTRO-BNR-001")}
                                    value={accountForm.external_account_ref || ""}
                                    onChange={(e) => setAccountForm({ ...accountForm, external_account_ref: e.target.value })}
                                />
                            </Field>
                        </div>

                        <Field label={t("Default Matching Rule")}>
                            <Select
                                value={accountForm.default_rule_id || ""}
                                onChange={(e) => setAccountForm({ ...accountForm, default_rule_id: e.target.value || null })}
                            >
                                <option value="">{t("Select Default Rule...")}</option>
                                {rules.map((r) => (
                                    <option key={r.id} value={r.id}>
                                        {r.name} {t("(Tol:")}{r.tolerance_amount} {t("RWF, ±")}{r.date_tolerance_days}d)
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowNewAccountModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => ReconciliationAPI.createAccount(accountForm).then(() => {
                                    qc.invalidateQueries({ queryKey: ["recon-accounts"] });
                                    setShowNewAccountModal(false);
                                    triggerMsg("success", t("Pairing account registered."));
                                })}
                                disabled={!accountForm.name || !accountForm.code}
                                className="bg-accent hover:bg-accent-hover text-white font-bold"
                            >
                                {t("Save Pairing Account")}</Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: New Rule */}
            {showNewRuleModal && (
                <Modal title={t("Create Matching Rule")} onClose={() => setShowNewRuleModal(false)}>
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Rule Code *")}>
                                <Input
                                    value={ruleForm.code}
                                    onChange={(e) => setRuleForm({ ...ruleForm, code: e.target.value })}
                                />
                            </Field>
                            <Field label={t("Rule Name *")}>
                                <Input
                                    placeholder={t("E.g. Exact Ref & 3-Day Tolerance")}
                                    value={ruleForm.name}
                                    onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Amount Tolerance (RWF)")}>
                                <Input
                                    type="number"
                                    value={ruleForm.tolerance_amount}
                                    onChange={(e) => setRuleForm({ ...ruleForm, tolerance_amount: parseFloat(e.target.value) || 0 })}
                                />
                            </Field>
                            <Field label={t("Date Drift Tolerance (Days)")}>
                                <Input
                                    type="number"
                                    value={ruleForm.date_tolerance_days}
                                    onChange={(e) => setRuleForm({ ...ruleForm, date_tolerance_days: parseInt(e.target.value, 10) || 0 })}
                                />
                            </Field>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                            <input
                                type="checkbox"
                                id="auto_match_exact"
                                checked={ruleForm.auto_match_exact}
                                onChange={(e) => setRuleForm({ ...ruleForm, auto_match_exact: e.target.checked })}
                                className="w-4 h-4 rounded text-accent"
                            />
                            <label htmlFor="auto_match_exact" className="text-xs font-semibold text-ink dark:text-slate-200">
                                {t("Suggest exact matches automatically")}</label>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowNewRuleModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => ReconciliationAPI.createRule(ruleForm).then(() => {
                                    qc.invalidateQueries({ queryKey: ["recon-rules"] });
                                    setShowNewRuleModal(false);
                                    triggerMsg("success", t("Matching rule registered."));
                                })}
                                disabled={!ruleForm.name || !ruleForm.code}
                                className="bg-accent hover:bg-accent-hover text-white font-bold"
                            >
                                {t("Save Rule")}</Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: Adjustment */}
            {showAdjustmentModal && (
                <Modal title={t("Post Corrective Adjustment")} onClose={() => setShowAdjustmentModal(false)}>
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <Field label={t("Adjustment Number *")}>
                                <Input
                                    value={adjForm.adjustment_number}
                                    onChange={(e) => setAdjForm({ ...adjForm, adjustment_number: e.target.value })}
                                />
                            </Field>
                            <Field label={t("Adjustment Amount (RWF) *")}>
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={adjForm.amount}
                                    onChange={(e) => setAdjForm({ ...adjForm, amount: parseFloat(e.target.value) || 0 })}
                                />
                            </Field>
                        </div>

                        <Field label={t("Description *")}>
                            <Input
                                value={adjForm.description}
                                onChange={(e) => setAdjForm({ ...adjForm, description: e.target.value })}
                            />
                        </Field>

                        <Field label={t("Audit Reason")}>
                            <Input
                                placeholder={t("E.g. Variance justified by bank charges")}
                                value={adjForm.reason || ""}
                                onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowAdjustmentModal(false)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => {
                                    if (selectedBatchId) {
                                        ReconciliationAPI.createAdjustment(selectedBatchId, adjForm).then(() => {
                                            qc.invalidateQueries({ queryKey: ["recon-adjustments", selectedBatchId] });
                                            setShowAdjustmentModal(false);
                                            triggerMsg("success", t("Adjustment recorded."));
                                        });
                                    }
                                }}
                                disabled={!adjForm.amount}
                                className="bg-accent hover:bg-accent-hover text-white font-bold"
                            >
                                {t("Create Adjustment")}</Button>
                        </div>
                    </div>
                </Modal>
            )}

            {/* Modal: Resolve Exception */}
            {showResolveExceptionModal && (
                <Modal title={t("Resolve Reconciliation Exception")} onClose={() => setShowResolveExceptionModal(null)}>
                    <div className="space-y-4">
                        <p className="text-xs text-ink-2 dark:text-slate-300 font-semibold">
                            {showResolveExceptionModal.description}
                        </p>

                        <Field label={t("Supervisory Resolution Notes *")}>
                            <textarea
                                rows={3}
                                value={resolutionNotes}
                                onChange={(e) => setResolutionNotes(e.target.value)}
                                placeholder={t("E.g. Verified with counterparty statement - variance resolved.")}
                                className="w-full text-xs p-2.5 rounded-xl border border-rule-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                            />
                        </Field>

                        <div className="flex justify-end gap-2 pt-2">
                            <Button onClick={() => setShowResolveExceptionModal(null)} className="bg-paper-3 dark:bg-slate-800 text-ink-2 dark:text-slate-300">
                                {t("Cancel")}</Button>
                            <Button
                                onClick={() => {
                                    ReconciliationAPI.resolveException(showResolveExceptionModal.id, {
                                        resolved_by: user?.id || showResolveExceptionModal.id,
                                        resolution_notes: resolutionNotes,
                                    }).then(() => {
                                        qc.invalidateQueries({ queryKey: ["recon-exceptions", selectedBatchId] });
                                        setShowResolveExceptionModal(null);
                                        setResolutionNotes("");
                                        triggerMsg("success", t("Exception resolved."));
                                    });
                                }}
                                disabled={!resolutionNotes.trim()}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                            >
                                {t("Mark as Resolved")}</Button>
                        </div>
                    </div>
                </Modal>
            )}
        </div>
    );
};

export default ReconciliationPage;
