import React, { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
    AssetsAPI,
    type Asset,
    type AssetCategory,
    type AssetCreatePayload,
    type AssetUpdatePayload,
    type AssetDisposePayload,
    type AssetCategoryCreatePayload,
    type AssetCategoryUpdatePayload,
} from "../api/assets";
import { GLAPI } from "../api/gl";
import { InstitutionAPI } from "../api/institution";
import { formatErrorMessage } from "../api/client";
import { MaskedAmount } from "../components/MaskedAmount";
import { useAuth, toast } from "../context";
import {
    Badge,
    Button,
    Empty,
    Field,
    Input,
    Modal,
    MotionCard,
    Select,
    Spinner,
    StaggerContainer,
    StaggerItem,
} from "../components/ui";

type ActiveTab = "register" | "depreciation_studio" | "runs_history" | "categories";

const fmt = (val: string | number | undefined | null) => {
    const num = Number(val || 0);
    return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const getDefaultPeriodEndDate = () => {
    const today = new Date();
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return lastDay.toISOString().split("T")[0];
};

const todayIso = () => new Date().toISOString().split("T")[0];

export const AssetsPage: React.FC = () => {
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const { data: institutions = [] } = useQuery({
        queryKey: ["institutions"],
        queryFn: InstitutionAPI.list,
        enabled: !user?.institution_id,
    });
    const institutionId = user?.institution_id || institutions[0]?.id || "";

    const [activeTab, setActiveTab] = useState<ActiveTab>("register");

    // Filters
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("ALL");
    const [selectedBranchFilter, setSelectedBranchFilter] = useState("ALL");
    const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");

    // Modals
    const [isCreateAssetOpen, setIsCreateAssetOpen] = useState(false);
    const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
    const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
    const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
    const [assetToDispose, setAssetToDispose] = useState<Asset | null>(null);
    const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
    const [editingCategory, setEditingCategory] = useState<AssetCategory | null>(null);
    const [isDepreciationConfirmOpen, setIsDepreciationConfirmOpen] = useState(false);

    // Forms
    const blankCreateAsset = (): Partial<AssetCreatePayload> => ({
        name: "",
        category_id: "",
        branch_id: "",
        acquisition_date: todayIso(),
        acquisition_cost: 0,
        salvage_value: 0,
        useful_life_months: 36,
        depreciation_method: "STRAIGHT_LINE",
        currency_code: "RWF",
        serial_number: "",
        model: "",
        location: "",
        custodian_name: "",
        description: "",
    });
    const [createAssetForm, setCreateAssetForm] = useState<Partial<AssetCreatePayload>>(blankCreateAsset);
    const [editAssetForm, setEditAssetForm] = useState<AssetUpdatePayload>({});

    const [disposeForm, setDisposeForm] = useState<AssetDisposePayload>({
        disposal_date: todayIso(),
        disposal_proceeds: 0,
        disposal_notes: "",
        settlement_gl_account_id: "",
    });

    const blankCategoryForm = (): Partial<AssetCategoryCreatePayload & { is_active: boolean }> => ({
        code: "",
        name: "",
        description: "",
        default_useful_life_months: 36,
        depreciation_method: "STRAIGHT_LINE",
        asset_gl_account_id: "",
        accumulated_depreciation_gl_account_id: "",
        depreciation_expense_gl_account_id: "",
        gain_loss_gl_account_id: "",
        is_active: true,
    });
    const [categoryForm, setCategoryForm] = useState(blankCategoryForm);

    const [runPeriodDate, setRunPeriodDate] = useState(getDefaultPeriodEndDate);
    const [runNotes, setRunNotes] = useState("");

    // --- Queries ---
    const { data: summary } = useQuery({
        queryKey: ["assets", "summary", institutionId],
        queryFn: () => AssetsAPI.getSummary(institutionId),
        enabled: !!institutionId,
    });

    const { data: categories = [], isLoading: isCategoriesLoading } = useQuery({
        queryKey: ["assets", "categories", institutionId],
        queryFn: () => AssetsAPI.listCategories(institutionId),
        enabled: !!institutionId,
    });

    const { data: assets = [], isLoading: isAssetsLoading } = useQuery({
        queryKey: ["assets", "list", institutionId],
        queryFn: () => AssetsAPI.listAssets({ institution_id: institutionId }),
        enabled: !!institutionId,
    });

    const { data: depreciationRuns = [], isLoading: isRunsLoading } = useQuery({
        queryKey: ["assets", "depreciation-runs", institutionId],
        queryFn: () => AssetsAPI.listDepreciationRuns(institutionId),
        enabled: !!institutionId,
    });

    const { data: branches = [] } = useQuery({
        queryKey: ["branches", institutionId],
        queryFn: () => InstitutionAPI.listBranches(institutionId),
        enabled: !!institutionId,
    });

    const { data: glAccounts = [] } = useQuery({
        queryKey: ["gl", "accounts", institutionId],
        queryFn: () => GLAPI.listAccounts({ institution_id: institutionId }),
        enabled: !!institutionId,
    });

    const { data: assetDetail, isLoading: isDetailLoading } = useQuery({
        queryKey: ["assets", "detail", selectedAssetId],
        queryFn: () => AssetsAPI.getAsset(selectedAssetId!),
        enabled: !!selectedAssetId && isDetailModalOpen,
    });

    // --- Mutations ---
    const seedCategoriesMutation = useMutation({
        mutationFn: () => AssetsAPI.seedDefaultCategories(institutionId),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            toast.success(`Provisioned ${data.length} standard IFRS asset categories.`);
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    const createAssetMutation = useMutation({
        mutationFn: (payload: AssetCreatePayload) => AssetsAPI.createAsset(payload),
        onSuccess: (asset) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            setIsCreateAssetOpen(false);
            setCreateAssetForm(blankCreateAsset());
            toast.success(`Asset ${asset.asset_number} (${asset.name}) registered.`);
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    const updateAssetMutation = useMutation({
        mutationFn: ({ id, payload }: { id: string; payload: AssetUpdatePayload }) =>
            AssetsAPI.updateAsset(id, payload),
        onSuccess: (asset) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            setEditingAsset(null);
            toast.success(`Asset ${asset.asset_number} updated.`);
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    const disposeAssetMutation = useMutation({
        mutationFn: ({ id, payload }: { id: string; payload: AssetDisposePayload }) =>
            AssetsAPI.disposeAsset(id, payload),
        onSuccess: (asset) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            queryClient.invalidateQueries({ queryKey: ["gl"] });
            setAssetToDispose(null);
            toast.success(`Asset ${asset.asset_number} disposed and posted to GL.`);
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    const runDepreciationMutation = useMutation({
        mutationFn: () =>
            AssetsAPI.runDepreciation({
                institution_id: institutionId,
                period_date: runPeriodDate,
                notes: runNotes || undefined,
            }),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            queryClient.invalidateQueries({ queryKey: ["gl"] });
            setIsDepreciationConfirmOpen(false);
            setRunNotes("");
            toast.success(
                `Depreciation run ${data.period_name} completed (${data.assets_count} assets). Journal: ${
                    data.journal_entry_number || data.id.slice(0, 8)
                }`
            );
            setActiveTab("runs_history");
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    const saveCategoryMutation = useMutation({
        mutationFn: async () => {
            if (editingCategory) {
                const payload: AssetCategoryUpdatePayload = {
                    name: categoryForm.name,
                    description: categoryForm.description || undefined,
                    default_useful_life_months: Number(categoryForm.default_useful_life_months || 36),
                    depreciation_method: categoryForm.depreciation_method || "STRAIGHT_LINE",
                    asset_gl_account_id: categoryForm.asset_gl_account_id || null,
                    accumulated_depreciation_gl_account_id: categoryForm.accumulated_depreciation_gl_account_id || null,
                    depreciation_expense_gl_account_id: categoryForm.depreciation_expense_gl_account_id || null,
                    gain_loss_gl_account_id: categoryForm.gain_loss_gl_account_id || null,
                    is_active: categoryForm.is_active,
                };
                return AssetsAPI.updateCategory(editingCategory.id, payload);
            }
            const payload: AssetCategoryCreatePayload = {
                institution_id: institutionId,
                code: categoryForm.code!,
                name: categoryForm.name!,
                description: categoryForm.description || undefined,
                default_useful_life_months: Number(categoryForm.default_useful_life_months || 36),
                depreciation_method: categoryForm.depreciation_method || "STRAIGHT_LINE",
                asset_gl_account_id: categoryForm.asset_gl_account_id || null,
                accumulated_depreciation_gl_account_id: categoryForm.accumulated_depreciation_gl_account_id || null,
                depreciation_expense_gl_account_id: categoryForm.depreciation_expense_gl_account_id || null,
                gain_loss_gl_account_id: categoryForm.gain_loss_gl_account_id || null,
            };
            return AssetsAPI.createCategory(payload);
        },
        onSuccess: (cat) => {
            queryClient.invalidateQueries({ queryKey: ["assets"] });
            setIsCategoryModalOpen(false);
            setEditingCategory(null);
            setCategoryForm(blankCategoryForm());
            toast.success(`Category ${cat.code} saved.`);
        },
        onError: (err) => toast.error(formatErrorMessage(err)),
    });

    // --- Derived Data ---
    const filteredAssets = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return assets.filter((a) => {
            const matchesCategory =
                selectedCategoryFilter === "ALL" || a.category_id === selectedCategoryFilter;
            const matchesBranch =
                selectedBranchFilter === "ALL" || a.branch_id === selectedBranchFilter;
            const matchesStatus =
                selectedStatusFilter === "ALL" || a.status_code === selectedStatusFilter;
            const matchesSearch =
                !q ||
                a.name.toLowerCase().includes(q) ||
                a.asset_number.toLowerCase().includes(q) ||
                (a.serial_number && a.serial_number.toLowerCase().includes(q)) ||
                (a.custodian_name && a.custodian_name.toLowerCase().includes(q)) ||
                (a.location && a.location.toLowerCase().includes(q));

            return matchesCategory && matchesBranch && matchesStatus && matchesSearch;
        });
    }, [assets, selectedCategoryFilter, selectedBranchFilter, selectedStatusFilter, searchQuery]);

    const activeDepreciatingAssets = useMemo(
        () => assets.filter((a) => a.status_code === "ACTIVE"),
        [assets]
    );

    const hasActiveFilters =
        searchQuery !== "" ||
        selectedCategoryFilter !== "ALL" ||
        selectedBranchFilter !== "ALL" ||
        selectedStatusFilter !== "ALL";

    const grossCost = Number(summary?.total_acquisition_cost || 0);
    const totalAccDep = Number(summary?.total_accumulated_depreciation || 0);
    const accDepRatio = grossCost > 0 ? Math.min(100, Math.round((totalAccDep / grossCost) * 100)) : 0;
    const nbvRatio = grossCost > 0 ? Math.max(0, 100 - accDepRatio) : 0;

    const openEditAsset = (asset: Asset) => {
        setEditingAsset(asset);
        setEditAssetForm({
            category_id: asset.category_id,
            branch_id: asset.branch_id || "",
            name: asset.name,
            description: asset.description || "",
            serial_number: asset.serial_number || "",
            model: asset.model || "",
            location: asset.location || "",
            custodian_name: asset.custodian_name || "",
            salvage_value: Number(asset.salvage_value || 0),
            useful_life_months: asset.useful_life_months,
            status_code: asset.status_code,
        });
    };

    const openDisposeAsset = (asset: Asset) => {
        setAssetToDispose(asset);
        setDisposeForm({
            disposal_date: todayIso(),
            disposal_proceeds: 0,
            disposal_notes: "",
            settlement_gl_account_id: "",
        });
    };

    const openCreateCategory = () => {
        setEditingCategory(null);
        setCategoryForm(blankCategoryForm());
        setIsCategoryModalOpen(true);
    };

    const openEditCategory = (cat: AssetCategory) => {
        setEditingCategory(cat);
        setCategoryForm({
            code: cat.code,
            name: cat.name,
            description: cat.description || "",
            default_useful_life_months: cat.default_useful_life_months,
            depreciation_method: cat.depreciation_method,
            asset_gl_account_id: cat.asset_gl_account_id || "",
            accumulated_depreciation_gl_account_id: cat.accumulated_depreciation_gl_account_id || "",
            depreciation_expense_gl_account_id: cat.depreciation_expense_gl_account_id || "",
            gain_loss_gl_account_id: cat.gain_loss_gl_account_id || "",
            is_active: cat.is_active,
        });
        setIsCategoryModalOpen(true);
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case "ACTIVE":
                return <Badge color="green">ACTIVE</Badge>;
            case "FULLY_DEPRECIATED":
                return <Badge color="blue">FULLY DEPRECIATED</Badge>;
            case "DISPOSED":
                return <Badge color="red">DISPOSED</Badge>;
            case "WRITTEN_OFF":
                return <Badge color="amber">WRITTEN OFF</Badge>;
            default:
                return <Badge color="gray">{status}</Badge>;
        }
    };

    const estimateMonthlyDep = (a: Asset) => {
        const cost = Number(a.acquisition_cost || 0);
        const salvage = Number(a.salvage_value || 0);
        const nbv = Number(a.current_book_value || 0);
        if (nbv <= salvage) return 0;
        if (a.depreciation_method === "REDUCING_BALANCE") {
            const rate = Number(a.annual_depreciation_rate || 20) / 100;
            return Math.min(nbv - salvage, (nbv * rate) / 12);
        }
        return Math.min(nbv - salvage, (cost - salvage) / Math.max(1, a.useful_life_months));
    };

    const disposalNbv = assetToDispose ? Number(assetToDispose.current_book_value || 0) : 0;
    const disposalGainLoss = Number(disposeForm.disposal_proceeds || 0) - disposalNbv;

    return (
        <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6">
            {/* Header Banner */}
            <div className="relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-200/80">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 text-white flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
                        </svg>
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                                Fixed Assets & Depreciation
                            </h1>
                            <Badge color="blue">IFRS IAS 16</Badge>
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                Dedicated Assets DB
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                            Capital asset register, automated monthly depreciation studio, schedule forecasting & GL journal posting
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    {categories.length === 0 && (
                        <Button
                            variant="secondary"
                            onClick={() => seedCategoriesMutation.mutate()}
                            disabled={seedCategoriesMutation.isPending}
                        >
                            {seedCategoriesMutation.isPending ? "Provisioning..." : "Seed Default Categories"}
                        </Button>
                    )}

                    <Button
                        variant="secondary"
                        onClick={() => setIsDepreciationConfirmOpen(true)}
                        disabled={activeDepreciatingAssets.length === 0}
                    >
                        Run Monthly Depreciation
                    </Button>

                    <Button variant="primary" onClick={() => setIsCreateAssetOpen(true)}>
                        + Register New Asset
                    </Button>
                </div>
            </div>

            {/* KPI Cards */}
            <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StaggerItem>
                    <MotionCard className="p-5 border border-slate-200/80 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Gross Asset Cost
                            </span>
                            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                                <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z" />
                                </svg>
                            </div>
                        </div>
                        <div className="text-2xl font-black text-slate-900 mt-2 tabular-nums">
                            <MaskedAmount
                                amount={fmt(summary?.total_acquisition_cost)}
                                currency={summary?.currency_code || "RWF"}
                            />
                        </div>
                        <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between">
                            <span>{summary?.total_assets_count || 0} registered assets</span>
                            <span className="text-[11px] font-semibold text-emerald-600">
                                {summary?.disposed_count || 0} disposed
                            </span>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard className="p-5 border border-slate-200/80 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Acc. Depreciation
                            </span>
                            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
                                <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 6L9 12.75l4.286-4.286a11.948 11.948 0 014.306 6.43l.776 2.898m0 0l3.182-5.511m-3.182 5.51l-5.511-3.181" />
                                </svg>
                            </div>
                        </div>
                        <div className="text-2xl font-black text-amber-600 mt-2 tabular-nums">
                            <MaskedAmount
                                amount={fmt(summary?.total_accumulated_depreciation)}
                                currency={summary?.currency_code || "RWF"}
                            />
                        </div>
                        <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between">
                            <span>Contra-asset reserve</span>
                            <span className="text-[11px] font-semibold text-amber-600">{accDepRatio}% consumed</span>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard className="p-5 border border-slate-200/80 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Net Book Value (NBV)
                            </span>
                            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                                <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0012 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 01-2.031.352 5.988 5.988 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0l2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 01-2.031.352 5.989 5.989 0 01-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971z" />
                                </svg>
                            </div>
                        </div>
                        <div className="text-2xl font-black text-indigo-600 mt-2 tabular-nums">
                            <MaskedAmount
                                amount={fmt(summary?.total_net_book_value)}
                                currency={summary?.currency_code || "RWF"}
                            />
                        </div>
                        <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between">
                            <span>Carrying balance</span>
                            <span className="text-[11px] font-semibold text-indigo-600">{nbvRatio}% remaining</span>
                        </div>
                    </MotionCard>
                </StaggerItem>

                <StaggerItem>
                    <MotionCard className="p-5 border border-slate-200/80 rounded-2xl">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Monthly Run Charge
                            </span>
                            <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center border border-violet-100">
                                <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" />
                                </svg>
                            </div>
                        </div>
                        <div className="text-2xl font-black text-violet-600 mt-2 tabular-nums">
                            <MaskedAmount
                                amount={fmt(summary?.current_month_depreciation)}
                                currency={summary?.currency_code || "RWF"}
                            />
                        </div>
                        <div className="text-xs text-slate-500 mt-1.5 flex items-center justify-between">
                            <span>{summary?.active_assets_count || 0} active assets</span>
                            <span className="text-[11px] font-semibold text-slate-500">
                                {summary?.fully_depreciated_count || 0} fully dep.
                            </span>
                        </div>
                    </MotionCard>
                </StaggerItem>
            </StaggerContainer>

            {/* Portfolio Category Breakdown Strip */}
            {summary?.categories_summary && summary.categories_summary.some((c) => c.count > 0) && (
                <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Asset Valuation by Class
                        </span>
                        <span className="text-[11px] text-slate-400">
                            Net Book Value vs. Accumulated Depreciation
                        </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {summary.categories_summary
                            .filter((c) => c.count > 0)
                            .map((cat) => {
                                const cCost = Number(cat.total_cost || 0);
                                const cDep = Number(cat.total_accumulated_depreciation || 0);
                                const depPct = cCost > 0 ? Math.min(100, Math.round((cDep / cCost) * 100)) : 0;
                                return (
                                    <div
                                        key={cat.category_id}
                                        className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-2"
                                    >
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="text-xs font-bold text-slate-800 truncate">
                                                    {cat.category_name}
                                                </div>
                                                <div className="text-[11px] text-slate-400 font-mono">
                                                    {cat.category_code} • {cat.count} asset{cat.count === 1 ? "" : "s"}
                                                </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="text-xs font-bold text-indigo-600 tabular-nums">
                                                    <MaskedAmount
                                                        amount={fmt(cat.total_net_book_value)}
                                                        currency={summary.currency_code}
                                                    />
                                                </div>
                                                <div className="text-[10px] text-slate-400">NBV</div>
                                            </div>
                                        </div>
                                        <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                            <div
                                                className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all"
                                                style={{ width: `${100 - depPct}%` }}
                                            />
                                        </div>
                                        <div className="flex justify-between text-[10px] text-slate-500">
                                            <span>Cost: {fmt(cCost)}</span>
                                            <span>{depPct}% depreciated</span>
                                        </div>
                                    </div>
                                );
                            })}
                    </div>
                </div>
            )}

            {/* Navigation Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-xl border border-slate-200 w-fit flex-wrap">
                {[
                    { id: "register", label: "Asset Register", count: assets.length },
                    { id: "depreciation_studio", label: "Depreciation Studio", count: activeDepreciatingAssets.length },
                    { id: "runs_history", label: "Audit Runs", count: depreciationRuns.length },
                    { id: "categories", label: "Categories & GL Setup", count: categories.length },
                ].map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as ActiveTab)}
                        className={`px-4 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-2 ${
                            activeTab === tab.id
                                ? "bg-white text-indigo-600 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                        }`}
                    >
                        <span>{tab.label}</span>
                        <span
                            className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                activeTab === tab.id
                                    ? "bg-indigo-50 text-indigo-700"
                                    : "bg-slate-200/70 text-slate-600"
                            }`}
                        >
                            {tab.count}
                        </span>
                    </button>
                ))}
            </div>

            {/* TAB 1: ASSET REGISTER */}
            {activeTab === "register" && (
                <div className="space-y-4">
                    {/* Filters & Search Toolbar */}
                    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[280px]">
                            <div className="relative flex-1 min-w-[220px]">
                                <input
                                    type="text"
                                    placeholder="Search by tag, name, serial, location or custodian..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs bg-white focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none hover:border-slate-400 placeholder:text-slate-400"
                                />
                                <svg
                                    className="w-4 h-4 text-slate-400 absolute left-3 top-2.5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                    viewBox="0 0 24 24"
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 1010.5 18a7.5 7.5 0 006.15-3.35z" />
                                </svg>
                            </div>

                            <Select
                                value={selectedCategoryFilter}
                                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                                className="w-44 text-xs font-medium"
                            >
                                <option value="ALL">All Categories</option>
                                {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </Select>

                            <Select
                                value={selectedBranchFilter}
                                onChange={(e) => setSelectedBranchFilter(e.target.value)}
                                className="w-40 text-xs font-medium"
                            >
                                <option value="ALL">All Branches</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </Select>

                            <Select
                                value={selectedStatusFilter}
                                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                                className="w-40 text-xs font-medium"
                            >
                                <option value="ALL">All Statuses</option>
                                <option value="ACTIVE">Active</option>
                                <option value="FULLY_DEPRECIATED">Fully Depreciated</option>
                                <option value="DISPOSED">Disposed / Sold</option>
                            </Select>

                            {hasActiveFilters && (
                                <Button
                                    size="xs"
                                    variant="secondary"
                                    onClick={() => {
                                        setSearchQuery("");
                                        setSelectedCategoryFilter("ALL");
                                        setSelectedBranchFilter("ALL");
                                        setSelectedStatusFilter("ALL");
                                    }}
                                >
                                    Clear Filters
                                </Button>
                            )}
                        </div>
                        <div className="text-[11px] text-slate-500 font-medium">
                            Showing {filteredAssets.length} of {assets.length} assets
                        </div>
                    </div>

                    {/* Assets Table */}
                    <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-xs">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50/80 text-slate-700 font-semibold border-b border-slate-200">
                                <tr>
                                    <th className="p-3.5">Asset Tag & Name</th>
                                    <th className="p-3.5">Category & Branch</th>
                                    <th className="p-3.5">Method / Life</th>
                                    <th className="p-3.5">Acquired</th>
                                    <th className="p-3.5 text-right">Cost</th>
                                    <th className="p-3.5 text-right">Acc. Dep.</th>
                                    <th className="p-3.5 text-right">Book Value (NBV)</th>
                                    <th className="p-3.5 text-center">Status</th>
                                    <th className="p-3.5 text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {isAssetsLoading ? (
                                    <tr>
                                        <td colSpan={9} className="p-10 text-center text-slate-400">
                                            <Spinner label="Loading asset register..." />
                                        </td>
                                    </tr>
                                ) : filteredAssets.length === 0 ? (
                                    <tr>
                                        <td colSpan={9} className="p-10 text-center text-slate-400">
                                            <Empty message="No assets found matching the criteria. Click '+ Register New Asset' above." />
                                        </td>
                                    </tr>
                                ) : (
                                    filteredAssets.map((asset) => {
                                        const costNum = Number(asset.acquisition_cost || 0);
                                        const depNum = Number(asset.accumulated_depreciation || 0);
                                        const pct = costNum > 0 ? Math.min(100, Math.round((depNum / costNum) * 100)) : 0;

                                        return (
                                            <tr
                                                key={asset.id}
                                                className="hover:bg-slate-50/90 transition cursor-pointer"
                                                onClick={() => {
                                                    setSelectedAssetId(asset.id);
                                                    setIsDetailModalOpen(true);
                                                }}
                                            >
                                                <td className="p-3.5">
                                                    <div className="font-bold text-slate-900">{asset.name}</div>
                                                    <div className="text-[11px] text-indigo-600 font-mono">
                                                        {asset.asset_number}
                                                        {asset.serial_number ? ` • SN: ${asset.serial_number}` : ""}
                                                        {asset.custodian_name ? ` • ${asset.custodian_name}` : ""}
                                                    </div>
                                                </td>

                                                <td className="p-3.5">
                                                    <div className="text-slate-700 font-medium">
                                                        {asset.category_name || "General"}
                                                    </div>
                                                    <div className="text-[11px] text-slate-400">
                                                        {asset.branch_name || "HQ / Unassigned"}
                                                    </div>
                                                </td>

                                                <td className="p-3.5 text-slate-600">
                                                    <div className="font-medium">
                                                        {asset.depreciation_method === "REDUCING_BALANCE" ? "Reducing Bal." : "Straight Line"}
                                                    </div>
                                                    <div className="text-[11px] text-slate-400">
                                                        {asset.useful_life_months} mos
                                                    </div>
                                                </td>

                                                <td className="p-3.5 text-slate-500 font-mono">
                                                    {asset.acquisition_date}
                                                </td>

                                                <td className="p-3.5 text-right font-semibold text-slate-800 tabular-nums">
                                                    <MaskedAmount amount={fmt(asset.acquisition_cost)} currency={asset.currency_code} />
                                                </td>

                                                <td className="p-3.5 text-right font-semibold text-amber-600 tabular-nums">
                                                    <MaskedAmount amount={fmt(asset.accumulated_depreciation)} currency={asset.currency_code} />
                                                    <div className="mt-1 flex items-center justify-end gap-1.5">
                                                        <div className="w-14 h-1 rounded-full bg-slate-200 overflow-hidden">
                                                            <div
                                                                className="h-full bg-amber-500 rounded-full"
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </div>
                                                        <span className="text-[10px] text-slate-400 font-normal">{pct}%</span>
                                                    </div>
                                                </td>

                                                <td className="p-3.5 text-right font-bold text-slate-900 tabular-nums">
                                                    <MaskedAmount amount={fmt(asset.current_book_value)} currency={asset.currency_code} />
                                                </td>

                                                <td className="p-3.5 text-center">
                                                    {getStatusBadge(asset.status_code)}
                                                </td>

                                                <td className="p-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                                                    <div className="flex items-center justify-center gap-1.5">
                                                        <Button
                                                            size="xs"
                                                            variant="secondary"
                                                            onClick={() => {
                                                                setSelectedAssetId(asset.id);
                                                                setIsDetailModalOpen(true);
                                                            }}
                                                        >
                                                            Schedule
                                                        </Button>

                                                        <Button
                                                            size="xs"
                                                            variant="secondary"
                                                            onClick={() => openEditAsset(asset)}
                                                        >
                                                            Edit
                                                        </Button>

                                                        {asset.status_code !== "DISPOSED" && (
                                                            <Button
                                                                size="xs"
                                                                variant="danger"
                                                                onClick={() => openDisposeAsset(asset)}
                                                            >
                                                                Dispose
                                                            </Button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* TAB 2: DEPRECIATION STUDIO */}
            {activeTab === "depreciation_studio" && (
                <div className="space-y-6">
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-5">
                            <div>
                                <h2 className="text-lg font-bold text-slate-900">
                                    Execute Monthly Depreciation Batch Run
                                </h2>
                                <p className="text-xs text-slate-500 mt-1">
                                    Processes all qualifying active assets, calculates straight-line or reducing balance monthly charges,
                                    writes entries to the dedicated assets database, and posts a balanced Journal Entry to the General Ledger.
                                </p>
                            </div>

                            <div className="bg-emerald-50 border border-emerald-200/80 rounded-xl p-4 text-xs space-y-1">
                                <div className="font-bold text-emerald-900">
                                    General Ledger Automatic Double-Entry
                                </div>
                                <div className="text-emerald-700 leading-relaxed">
                                    • <strong>DEBIT (Dr):</strong> Depreciation Expense (GL 5420 / 5410)
                                    <br />• <strong>CREDIT (Cr):</strong> Accumulated Depreciation Contra-Asset (GL 1590)
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <Field label="Depreciation Period End Date *">
                                    <Input
                                        type="date"
                                        value={runPeriodDate}
                                        onChange={(e) => setRunPeriodDate(e.target.value)}
                                    />
                                </Field>

                                <Field label="Batch Run Memo / Notes">
                                    <Input
                                        type="text"
                                        placeholder="e.g. Month-end depreciation close"
                                        value={runNotes}
                                        onChange={(e) => setRunNotes(e.target.value)}
                                    />
                                </Field>
                            </div>

                            <div className="pt-2 flex items-center gap-3">
                                <Button
                                    variant="primary"
                                    size="lg"
                                    onClick={() => setIsDepreciationConfirmOpen(true)}
                                    disabled={runDepreciationMutation.isPending || activeDepreciatingAssets.length === 0}
                                >
                                    {runDepreciationMutation.isPending
                                        ? "Executing Batch & Posting GL..."
                                        : "Execute Run & Post Journal Entry"}
                                </Button>
                                {activeDepreciatingAssets.length === 0 && (
                                    <span className="text-xs text-slate-400">
                                        No active depreciating assets available.
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Side Info */}
                        <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs h-fit space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                                Batch Run Summary
                            </h3>
                            <div className="space-y-3 text-xs">
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500">Active Qualifying Assets</span>
                                    <span className="font-bold text-slate-800">{summary?.active_assets_count || 0}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500">Fully Depreciated</span>
                                    <span className="font-bold text-slate-600">{summary?.fully_depreciated_count || 0}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                    <span className="text-slate-500">Projected Run Charge</span>
                                    <span className="font-bold text-indigo-600 tabular-nums">
                                        <MaskedAmount
                                            amount={fmt(summary?.current_month_depreciation)}
                                            currency={summary?.currency_code || "RWF"}
                                        />
                                    </span>
                                </div>
                                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                                    <span className="text-slate-500">Historical Runs Recorded</span>
                                    <span className="font-bold text-slate-800">{depreciationRuns.length}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Qualifying Assets Preview */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                Qualifying Active Assets ({activeDepreciatingAssets.length})
                            </h3>
                            <span className="text-[11px] text-slate-400">
                                Assets already depreciated for {runPeriodDate.slice(0, 7)} will be skipped automatically
                            </span>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200">
                                    <tr>
                                        <th className="p-3">Asset</th>
                                        <th className="p-3">Category</th>
                                        <th className="p-3">Method</th>
                                        <th className="p-3 text-right">Current NBV</th>
                                        <th className="p-3 text-right">Est. Monthly Charge</th>
                                        <th className="p-3">Last Depreciated</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {activeDepreciatingAssets.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="p-8 text-center text-slate-400">
                                                <Empty message="No active assets eligible for depreciation." />
                                            </td>
                                        </tr>
                                    ) : (
                                        activeDepreciatingAssets.map((a) => (
                                            <tr key={a.id} className="hover:bg-slate-50/70">
                                                <td className="p-3">
                                                    <div className="font-bold text-slate-800">{a.name}</div>
                                                    <div className="text-[11px] font-mono text-indigo-600">{a.asset_number}</div>
                                                </td>
                                                <td className="p-3 text-slate-600">{a.category_name || "General"}</td>
                                                <td className="p-3 text-slate-600">
                                                    {a.depreciation_method === "REDUCING_BALANCE" ? "Reducing Balance" : "Straight Line"}
                                                </td>
                                                <td className="p-3 text-right font-semibold text-slate-800 tabular-nums">
                                                    <MaskedAmount amount={fmt(a.current_book_value)} currency={a.currency_code} />
                                                </td>
                                                <td className="p-3 text-right font-bold text-amber-600 tabular-nums">
                                                    <MaskedAmount amount={fmt(estimateMonthlyDep(a))} currency={a.currency_code} />
                                                </td>
                                                <td className="p-3 font-mono text-slate-500">
                                                    {a.last_depreciation_date || "Never"}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 3: DEPRECIATION AUDIT RUNS */}
            {activeTab === "runs_history" && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-xs">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/80 text-slate-700 font-semibold border-b border-slate-200">
                            <tr>
                                <th className="p-3.5">Period</th>
                                <th className="p-3.5">Execution Date</th>
                                <th className="p-3.5 text-center">Assets Processed</th>
                                <th className="p-3.5 text-right">Total Depreciated</th>
                                <th className="p-3.5">GL Journal Reference</th>
                                <th className="p-3.5">Notes</th>
                                <th className="p-3.5 text-center">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {isRunsLoading ? (
                                <tr>
                                    <td colSpan={7} className="p-8 text-center text-slate-400">
                                        <Spinner label="Loading depreciation audit runs..." />
                                    </td>
                                </tr>
                            ) : depreciationRuns.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="p-8 text-center text-slate-400">
                                        <Empty message="No depreciation runs recorded yet." />
                                    </td>
                                </tr>
                            ) : (
                                depreciationRuns.map((r) => (
                                    <tr key={r.id} className="hover:bg-slate-50/80 transition">
                                        <td className="p-3.5 font-bold text-slate-900">{r.period_name}</td>
                                        <td className="p-3.5 text-slate-500 font-mono">{r.run_date}</td>
                                        <td className="p-3.5 text-center font-semibold text-slate-700">
                                            {r.assets_count}
                                        </td>
                                        <td className="p-3.5 text-right font-bold text-amber-600 tabular-nums">
                                            <MaskedAmount amount={fmt(r.total_depreciation_amount)} currency={r.currency_code} />
                                        </td>
                                        <td className="p-3.5 font-mono text-indigo-600 text-xs">
                                            {r.journal_entry_number ||
                                                (r.journal_entry_id ? `JE-${r.journal_entry_id.slice(0, 8)}` : "Manual Posting")}
                                        </td>
                                        <td className="p-3.5 text-slate-500 max-w-xs truncate">
                                            {r.notes || "—"}
                                        </td>
                                        <td className="p-3.5 text-center">
                                            <Badge color={r.status === "COMPLETED" ? "green" : "gray"}>{r.status}</Badge>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* TAB 4: CATEGORIES & GL SETUP */}
            {activeTab === "categories" && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <p className="text-xs text-slate-500">
                            Configure asset classes, default useful life, depreciation methods, and General Ledger account mappings.
                        </p>
                        <div className="flex items-center gap-2">
                            {categories.length === 0 && (
                                <Button
                                    variant="secondary"
                                    onClick={() => seedCategoriesMutation.mutate()}
                                    disabled={seedCategoriesMutation.isPending}
                                >
                                    {seedCategoriesMutation.isPending ? "Provisioning..." : "Seed Defaults"}
                                </Button>
                            )}
                            <Button variant="primary" onClick={openCreateCategory}>
                                + Add Category
                            </Button>
                        </div>
                    </div>

                    {isCategoriesLoading ? (
                        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200/80">
                            <Spinner label="Loading asset categories..." />
                        </div>
                    ) : categories.length === 0 ? (
                        <div className="p-12 text-center bg-white rounded-2xl border border-slate-200/80">
                            <Empty message="No asset categories configured. Click 'Seed Defaults' or '+ Add Category'." />
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {categories.map((c) => (
                                <div
                                    key={c.id}
                                    className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between space-y-3"
                                >
                                    <div className="space-y-3">
                                        <div className="flex justify-between items-start gap-2">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold text-slate-900 text-sm">{c.name}</span>
                                                    {!c.is_active && <Badge color="gray">INACTIVE</Badge>}
                                                </div>
                                                <div className="text-xs text-indigo-600 font-mono mt-0.5">{c.code}</div>
                                            </div>
                                            <Badge color="blue">
                                                {Math.round((c.default_useful_life_months / 12) * 10) / 10} Yrs ({c.default_useful_life_months}m)
                                            </Badge>
                                        </div>

                                        {c.description && <p className="text-xs text-slate-500">{c.description}</p>}

                                        <div className="border-t border-slate-100 pt-3 text-xs space-y-1.5">
                                            <div className="flex justify-between text-slate-600">
                                                <span>Method</span>
                                                <span className="font-semibold text-slate-800">
                                                    {c.depreciation_method === "REDUCING_BALANCE" ? "Reducing Balance" : "Straight Line"}
                                                </span>
                                            </div>
                                            <div className="flex justify-between text-slate-600">
                                                <span>Asset Cost GL</span>
                                                <span className="font-mono font-bold text-slate-800">
                                                    {c.asset_gl_code ? `${c.asset_gl_code} ${c.asset_gl_name || ""}` : "Unmapped"}
                                                </span>
                                            </div>
                                            <div className="flex justify-between text-slate-600">
                                                <span>Acc. Dep. GL</span>
                                                <span className="font-mono font-bold text-slate-800">
                                                    {c.accumulated_depreciation_gl_code
                                                        ? `${c.accumulated_depreciation_gl_code} ${c.accumulated_depreciation_gl_name || ""}`
                                                        : "Unmapped"}
                                                </span>
                                            </div>
                                            <div className="flex justify-between text-slate-600">
                                                <span>Dep. Expense GL</span>
                                                <span className="font-mono font-bold text-slate-800">
                                                    {c.depreciation_expense_gl_code
                                                        ? `${c.depreciation_expense_gl_code} ${c.depreciation_expense_gl_name || ""}`
                                                        : "Unmapped"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                                        <Button size="xs" variant="secondary" onClick={() => openEditCategory(c)}>
                                            Edit & Map GL
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* MODAL: REGISTER NEW ASSET */}
            <Modal
                isOpen={isCreateAssetOpen}
                onClose={() => setIsCreateAssetOpen(false)}
                title="Register Capital Asset"
                subtitle="Enter asset identification, historical acquisition cost and depreciation parameters"
                size="3xl"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        createAssetMutation.mutate({
                            institution_id: institutionId,
                            name: createAssetForm.name!,
                            category_id: createAssetForm.category_id!,
                            acquisition_date: createAssetForm.acquisition_date!,
                            acquisition_cost: Number(createAssetForm.acquisition_cost),
                            salvage_value: Number(createAssetForm.salvage_value || 0),
                            useful_life_months: Number(createAssetForm.useful_life_months || 36),
                            depreciation_method: createAssetForm.depreciation_method || "STRAIGHT_LINE",
                            currency_code: createAssetForm.currency_code || "RWF",
                            serial_number: createAssetForm.serial_number || undefined,
                            model: createAssetForm.model || undefined,
                            location: createAssetForm.location || undefined,
                            custodian_name: createAssetForm.custodian_name || undefined,
                            description: createAssetForm.description || undefined,
                            branch_id: createAssetForm.branch_id || null,
                        });
                    }}
                    className="space-y-4 text-xs"
                >
                    <Field label="Asset Name / Description *">
                        <Input
                            type="text"
                            required
                            placeholder="e.g. Dell PowerEdge Server R740"
                            value={createAssetForm.name || ""}
                            onChange={(e) => setCreateAssetForm({ ...createAssetForm, name: e.target.value })}
                        />
                    </Field>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Category *">
                            <Select
                                required
                                value={createAssetForm.category_id || ""}
                                onChange={(e) => {
                                    const catId = e.target.value;
                                    const selCat = categories.find((c) => c.id === catId);
                                    setCreateAssetForm({
                                        ...createAssetForm,
                                        category_id: catId,
                                        useful_life_months: selCat?.default_useful_life_months || 36,
                                        depreciation_method: selCat?.depreciation_method || "STRAIGHT_LINE",
                                    });
                                }}
                            >
                                <option value="">Select Category...</option>
                                {categories
                                    .filter((c) => c.is_active)
                                    .map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name} ({c.default_useful_life_months}m)
                                        </option>
                                    ))}
                            </Select>
                        </Field>

                        <Field label="Assigned Branch">
                            <Select
                                value={createAssetForm.branch_id || ""}
                                onChange={(e) =>
                                    setCreateAssetForm({ ...createAssetForm, branch_id: e.target.value || null })
                                }
                            >
                                <option value="">All Branches / HQ</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={b.id}>
                                        {b.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>

                        <Field label="Acquisition Date *">
                            <Input
                                type="date"
                                required
                                value={createAssetForm.acquisition_date || ""}
                                onChange={(e) =>
                                    setCreateAssetForm({ ...createAssetForm, acquisition_date: e.target.value })
                                }
                            />
                        </Field>

                        <Field label="Acquisition Cost (Historical) *">
                            <Input
                                type="number"
                                required
                                min="0.01"
                                step="0.01"
                                placeholder="0.00"
                                value={createAssetForm.acquisition_cost ?? 0}
                                onChange={(e) =>
                                    setCreateAssetForm({
                                        ...createAssetForm,
                                        acquisition_cost: parseFloat(e.target.value) || 0,
                                    })
                                }
                            />
                        </Field>

                        <Field label="Estimated Salvage / Residual Value">
                            <Input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={createAssetForm.salvage_value ?? 0}
                                onChange={(e) =>
                                    setCreateAssetForm({
                                        ...createAssetForm,
                                        salvage_value: parseFloat(e.target.value) || 0,
                                    })
                                }
                            />
                        </Field>

                        <Field label="Useful Life (Months) *">
                            <Input
                                type="number"
                                required
                                min="1"
                                value={createAssetForm.useful_life_months ?? 36}
                                onChange={(e) =>
                                    setCreateAssetForm({
                                        ...createAssetForm,
                                        useful_life_months: parseInt(e.target.value, 10) || 36,
                                    })
                                }
                            />
                        </Field>

                        <Field label="Depreciation Method">
                            <Select
                                value={createAssetForm.depreciation_method || "STRAIGHT_LINE"}
                                onChange={(e) =>
                                    setCreateAssetForm({ ...createAssetForm, depreciation_method: e.target.value })
                                }
                            >
                                <option value="STRAIGHT_LINE">Straight Line (Linear)</option>
                                <option value="REDUCING_BALANCE">Reducing Balance</option>
                            </Select>
                        </Field>

                        <Field label="Currency">
                            <Input
                                type="text"
                                readOnly
                                value={createAssetForm.currency_code || "RWF"}
                                className="bg-slate-100 cursor-not-allowed"
                            />
                        </Field>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Serial / Tag Number">
                            <Input
                                type="text"
                                placeholder="e.g. SN-8823901"
                                value={createAssetForm.serial_number || ""}
                                onChange={(e) =>
                                    setCreateAssetForm({ ...createAssetForm, serial_number: e.target.value })
                                }
                            />
                        </Field>

                        <Field label="Model / Spec">
                            <Input
                                type="text"
                                placeholder="e.g. 2024 Revision"
                                value={createAssetForm.model || ""}
                                onChange={(e) => setCreateAssetForm({ ...createAssetForm, model: e.target.value })}
                            />
                        </Field>

                        <Field label="Physical Location">
                            <Input
                                type="text"
                                placeholder="e.g. Server Room Rack 2"
                                value={createAssetForm.location || ""}
                                onChange={(e) => setCreateAssetForm({ ...createAssetForm, location: e.target.value })}
                            />
                        </Field>

                        <Field label="Custodian Person Name">
                            <Input
                                type="text"
                                placeholder="e.g. Jane Doe (IT Dept)"
                                value={createAssetForm.custodian_name || ""}
                                onChange={(e) =>
                                    setCreateAssetForm({ ...createAssetForm, custodian_name: e.target.value })
                                }
                            />
                        </Field>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                        <Button type="button" variant="secondary" onClick={() => setIsCreateAssetOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={createAssetMutation.isPending}>
                            {createAssetMutation.isPending ? "Registering Asset..." : "Save & Register Asset"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: EDIT ASSET */}
            <Modal
                isOpen={!!editingAsset}
                onClose={() => setEditingAsset(null)}
                title={editingAsset ? `Edit Asset — ${editingAsset.asset_number}` : "Edit Asset"}
                size="2xl"
            >
                {editingAsset && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            updateAssetMutation.mutate({
                                id: editingAsset.id,
                                payload: {
                                    ...editAssetForm,
                                    branch_id: editAssetForm.branch_id || null,
                                },
                            });
                        }}
                        className="space-y-4 text-xs"
                    >
                        <Field label="Asset Name *">
                            <Input
                                type="text"
                                required
                                value={editAssetForm.name || ""}
                                onChange={(e) => setEditAssetForm({ ...editAssetForm, name: e.target.value })}
                            />
                        </Field>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Field label="Category">
                                <Select
                                    value={editAssetForm.category_id || ""}
                                    onChange={(e) => setEditAssetForm({ ...editAssetForm, category_id: e.target.value })}
                                >
                                    {categories.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Assigned Branch">
                                <Select
                                    value={editAssetForm.branch_id || ""}
                                    onChange={(e) =>
                                        setEditAssetForm({ ...editAssetForm, branch_id: e.target.value || null })
                                    }
                                >
                                    <option value="">All Branches / HQ</option>
                                    {branches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Useful Life (Months)">
                                <Input
                                    type="number"
                                    min="1"
                                    value={editAssetForm.useful_life_months ?? 36}
                                    onChange={(e) =>
                                        setEditAssetForm({
                                            ...editAssetForm,
                                            useful_life_months: parseInt(e.target.value, 10) || 36,
                                        })
                                    }
                                />
                            </Field>

                            <Field label="Salvage Value">
                                <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={editAssetForm.salvage_value ?? 0}
                                    onChange={(e) =>
                                        setEditAssetForm({
                                            ...editAssetForm,
                                            salvage_value: parseFloat(e.target.value) || 0,
                                        })
                                    }
                                />
                            </Field>

                            <Field label="Serial / Tag Number">
                                <Input
                                    type="text"
                                    value={editAssetForm.serial_number || ""}
                                    onChange={(e) => setEditAssetForm({ ...editAssetForm, serial_number: e.target.value })}
                                />
                            </Field>

                            <Field label="Model / Spec">
                                <Input
                                    type="text"
                                    value={editAssetForm.model || ""}
                                    onChange={(e) => setEditAssetForm({ ...editAssetForm, model: e.target.value })}
                                />
                            </Field>

                            <Field label="Physical Location">
                                <Input
                                    type="text"
                                    value={editAssetForm.location || ""}
                                    onChange={(e) => setEditAssetForm({ ...editAssetForm, location: e.target.value })}
                                />
                            </Field>

                            <Field label="Custodian Name">
                                <Input
                                    type="text"
                                    value={editAssetForm.custodian_name || ""}
                                    onChange={(e) =>
                                        setEditAssetForm({ ...editAssetForm, custodian_name: e.target.value })
                                    }
                                />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                            <Button type="button" variant="secondary" onClick={() => setEditingAsset(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" variant="primary" disabled={updateAssetMutation.isPending}>
                                {updateAssetMutation.isPending ? "Saving..." : "Save Changes"}
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* MODAL: ASSET DETAIL & DEPRECIATION SCHEDULE */}
            <Modal
                isOpen={isDetailModalOpen}
                onClose={() => {
                    setIsDetailModalOpen(false);
                    setSelectedAssetId(null);
                }}
                title={assetDetail ? `${assetDetail.name} (${assetDetail.asset_number})` : "Asset Schedule"}
                subtitle={
                    assetDetail
                        ? `Category: ${assetDetail.category_name || "General"} • Acquired: ${assetDetail.acquisition_date}`
                        : "Loading asset details..."
                }
                size="5xl"
            >
                {isDetailLoading || !assetDetail ? (
                    <div className="p-12 text-center">
                        <Spinner label="Loading asset schedule..." />
                    </div>
                ) : (
                    <div className="space-y-5">
                        {/* Valuation Overview Banner */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/80 p-4 rounded-xl border border-slate-200">
                            <div>
                                <div className="text-[11px] font-semibold text-slate-500 uppercase">Historical Cost</div>
                                <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
                                    <MaskedAmount amount={fmt(assetDetail.acquisition_cost)} currency={assetDetail.currency_code} />
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] font-semibold text-slate-500 uppercase">Acc. Depreciation</div>
                                <div className="text-base font-bold text-amber-600 mt-1 tabular-nums">
                                    <MaskedAmount
                                        amount={fmt(assetDetail.accumulated_depreciation)}
                                        currency={assetDetail.currency_code}
                                    />
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] font-semibold text-slate-500 uppercase">Net Book Value</div>
                                <div className="text-base font-bold text-indigo-600 mt-1 tabular-nums">
                                    <MaskedAmount
                                        amount={fmt(assetDetail.current_book_value)}
                                        currency={assetDetail.currency_code}
                                    />
                                </div>
                            </div>
                            <div>
                                <div className="text-[11px] font-semibold text-slate-500 uppercase">Useful Life & Status</div>
                                <div className="text-sm font-bold text-slate-900 mt-1 flex items-center gap-2">
                                    <span>{assetDetail.useful_life_months}m</span>
                                    {getStatusBadge(assetDetail.status_code)}
                                </div>
                            </div>
                        </div>

                        {/* Metadata strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white p-3.5 rounded-xl border border-slate-200/80">
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Branch</span>
                                <span className="font-semibold text-slate-700">{assetDetail.branch_name || "HQ / All"}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Custodian</span>
                                <span className="font-semibold text-slate-700">{assetDetail.custodian_name || "—"}</span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Serial / Model</span>
                                <span className="font-semibold text-slate-700">
                                    {[assetDetail.serial_number, assetDetail.model].filter(Boolean).join(" • ") || "—"}
                                </span>
                            </div>
                            <div>
                                <span className="text-slate-400 block text-[10px] uppercase">Location</span>
                                <span className="font-semibold text-slate-700">{assetDetail.location || "—"}</span>
                            </div>
                        </div>

                        {/* Depreciation Forecast Table */}
                        <div className="space-y-2">
                            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                                Depreciation Schedule Breakdown & Forecast
                            </h3>
                            <div className="max-h-[360px] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200 sticky top-0">
                                        <tr>
                                            <th className="p-2.5">Month</th>
                                            <th className="p-2.5">Period</th>
                                            <th className="p-2.5 text-right">Beg. Book Value</th>
                                            <th className="p-2.5 text-right">Depreciation</th>
                                            <th className="p-2.5 text-right">Acc. Depreciation</th>
                                            <th className="p-2.5 text-right">End. Book Value</th>
                                            <th className="p-2.5 text-center">Type</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {assetDetail.depreciation_schedule.map((item) => (
                                            <tr
                                                key={item.month_index}
                                                className={`hover:bg-slate-50/80 transition ${
                                                    item.is_historical ? "bg-emerald-50/30" : "bg-white"
                                                }`}
                                            >
                                                <td className="p-2.5 font-bold text-slate-700">{item.month_index}</td>
                                                <td className="p-2.5 font-mono text-slate-600">{item.period_name}</td>
                                                <td className="p-2.5 text-right font-mono text-slate-600">
                                                    {fmt(item.beginning_book_value)}
                                                </td>
                                                <td className="p-2.5 text-right font-semibold text-amber-600 font-mono">
                                                    {fmt(item.depreciation_amount)}
                                                </td>
                                                <td className="p-2.5 text-right font-mono text-slate-600">
                                                    {fmt(item.accumulated_depreciation)}
                                                </td>
                                                <td className="p-2.5 text-right font-bold text-slate-900 font-mono">
                                                    {fmt(item.ending_book_value)}
                                                </td>
                                                <td className="p-2.5 text-center">
                                                    <span
                                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                            item.is_historical
                                                                ? "bg-emerald-100 text-emerald-800"
                                                                : "bg-slate-100 text-slate-600"
                                                        }`}
                                                    >
                                                        {item.is_historical ? "POSTED" : "FORECAST"}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <div className="flex justify-between items-center pt-2">
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={() => {
                                        setIsDetailModalOpen(false);
                                        openEditAsset(assetDetail);
                                    }}
                                >
                                    Edit Asset
                                </Button>
                                {assetDetail.status_code !== "DISPOSED" && (
                                    <Button
                                        variant="danger"
                                        onClick={() => {
                                            setIsDetailModalOpen(false);
                                            openDisposeAsset(assetDetail);
                                        }}
                                    >
                                        Dispose Asset
                                    </Button>
                                )}
                            </div>
                            <Button
                                variant="secondary"
                                onClick={() => {
                                    setIsDetailModalOpen(false);
                                    setSelectedAssetId(null);
                                }}
                            >
                                Close
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* MODAL: DISPOSE ASSET */}
            <Modal
                isOpen={!!assetToDispose}
                onClose={() => setAssetToDispose(null)}
                title="Dispose / Retire Capital Asset"
                size="md"
            >
                {assetToDispose && (
                    <div className="space-y-4 text-xs">
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                            <div className="font-bold text-slate-900">
                                {assetToDispose.name} ({assetToDispose.asset_number})
                            </div>
                            <div className="text-slate-600 flex justify-between">
                                <span>Current Net Book Value:</span>
                                <span className="font-bold text-slate-900">
                                    {fmt(disposalNbv)} {assetToDispose.currency_code}
                                </span>
                            </div>
                            <div className="text-slate-600 flex justify-between">
                                <span>Estimated Gain / (Loss):</span>
                                <span
                                    className={`font-bold ${
                                        disposalGainLoss >= 0 ? "text-emerald-600" : "text-rose-600"
                                    }`}
                                >
                                    {disposalGainLoss >= 0 ? "+" : ""}
                                    {fmt(disposalGainLoss)} {assetToDispose.currency_code}
                                </span>
                            </div>
                        </div>

                        <div className="space-y-3">
                            <Field label="Disposal Date *">
                                <Input
                                    type="date"
                                    required
                                    value={disposeForm.disposal_date}
                                    onChange={(e) => setDisposeForm({ ...disposeForm, disposal_date: e.target.value })}
                                />
                            </Field>

                            <Field label={`Disposal Proceeds / Sale Amount (${assetToDispose.currency_code})`}>
                                <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="0.00"
                                    value={disposeForm.disposal_proceeds}
                                    onChange={(e) =>
                                        setDisposeForm({
                                            ...disposeForm,
                                            disposal_proceeds: parseFloat(e.target.value) || 0,
                                        })
                                    }
                                />
                            </Field>

                            <Field label="Settlement Cash / Bank GL Account (Optional)">
                                <Select
                                    value={disposeForm.settlement_gl_account_id || ""}
                                    onChange={(e) =>
                                        setDisposeForm({
                                            ...disposeForm,
                                            settlement_gl_account_id: e.target.value || null,
                                        })
                                    }
                                >
                                    <option value="">Auto-select Teller / Bank GL</option>
                                    {glAccounts
                                        .filter((g) => g.code.startsWith("1"))
                                        .map((g) => (
                                            <option key={g.id} value={g.id}>
                                                {g.code} - {g.name}
                                            </option>
                                        ))}
                                </Select>
                            </Field>

                            <Field label="Disposal Reason / Remarks">
                                <Input
                                    type="text"
                                    placeholder="e.g. Sold to third party / Scrapped"
                                    value={disposeForm.disposal_notes || ""}
                                    onChange={(e) => setDisposeForm({ ...disposeForm, disposal_notes: e.target.value })}
                                />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                            <Button type="button" variant="secondary" onClick={() => setAssetToDispose(null)}>
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant="danger"
                                onClick={() =>
                                    disposeAssetMutation.mutate({
                                        id: assetToDispose.id,
                                        payload: {
                                            ...disposeForm,
                                            settlement_gl_account_id: disposeForm.settlement_gl_account_id || null,
                                        },
                                    })
                                }
                                disabled={disposeAssetMutation.isPending}
                            >
                                {disposeAssetMutation.isPending ? "Processing..." : "Confirm Disposal & Post GL"}
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* MODAL: CREATE / EDIT CATEGORY */}
            <Modal
                isOpen={isCategoryModalOpen}
                onClose={() => {
                    setIsCategoryModalOpen(false);
                    setEditingCategory(null);
                }}
                title={editingCategory ? `Edit Category — ${editingCategory.code}` : "Add Asset Category"}
                subtitle="Configure useful life defaults and GL account mappings"
                size="2xl"
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        saveCategoryMutation.mutate();
                    }}
                    className="space-y-4 text-xs"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Field label="Category Code *">
                            <Input
                                type="text"
                                required
                                disabled={!!editingCategory}
                                placeholder="e.g. LAB_EQUIP"
                                value={categoryForm.code || ""}
                                onChange={(e) =>
                                    setCategoryForm({ ...categoryForm, code: e.target.value.toUpperCase() })
                                }
                                className={editingCategory ? "bg-slate-100 cursor-not-allowed" : ""}
                            />
                        </Field>

                        <Field label="Category Name *">
                            <Input
                                type="text"
                                required
                                placeholder="e.g. Laboratory & Testing Equipment"
                                value={categoryForm.name || ""}
                                onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                            />
                        </Field>

                        <Field label="Default Useful Life (Months) *">
                            <Input
                                type="number"
                                required
                                min="1"
                                value={categoryForm.default_useful_life_months ?? 36}
                                onChange={(e) =>
                                    setCategoryForm({
                                        ...categoryForm,
                                        default_useful_life_months: parseInt(e.target.value, 10) || 36,
                                    })
                                }
                            />
                        </Field>

                        <Field label="Depreciation Method">
                            <Select
                                value={categoryForm.depreciation_method || "STRAIGHT_LINE"}
                                onChange={(e) =>
                                    setCategoryForm({ ...categoryForm, depreciation_method: e.target.value })
                                }
                            >
                                <option value="STRAIGHT_LINE">Straight Line</option>
                                <option value="REDUCING_BALANCE">Reducing Balance</option>
                            </Select>
                        </Field>
                    </div>

                    <Field label="Description">
                        <Input
                            type="text"
                            placeholder="Optional asset class description"
                            value={categoryForm.description || ""}
                            onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                        />
                    </Field>

                    <div className="border-t border-slate-100 pt-3">
                        <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-3">
                            General Ledger Account Mapping
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Field label="Asset Cost GL">
                                <Select
                                    value={categoryForm.asset_gl_account_id || ""}
                                    onChange={(e) =>
                                        setCategoryForm({ ...categoryForm, asset_gl_account_id: e.target.value })
                                    }
                                >
                                    <option value="">Select Asset GL...</option>
                                    {glAccounts.map((g) => (
                                        <option key={g.id} value={g.id}>
                                            {g.code} - {g.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Accumulated Depreciation GL">
                                <Select
                                    value={categoryForm.accumulated_depreciation_gl_account_id || ""}
                                    onChange={(e) =>
                                        setCategoryForm({
                                            ...categoryForm,
                                            accumulated_depreciation_gl_account_id: e.target.value,
                                        })
                                    }
                                >
                                    <option value="">Select Acc. Dep. GL...</option>
                                    {glAccounts.map((g) => (
                                        <option key={g.id} value={g.id}>
                                            {g.code} - {g.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Depreciation Expense GL">
                                <Select
                                    value={categoryForm.depreciation_expense_gl_account_id || ""}
                                    onChange={(e) =>
                                        setCategoryForm({
                                            ...categoryForm,
                                            depreciation_expense_gl_account_id: e.target.value,
                                        })
                                    }
                                >
                                    <option value="">Select Expense GL...</option>
                                    {glAccounts.map((g) => (
                                        <option key={g.id} value={g.id}>
                                            {g.code} - {g.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>

                            <Field label="Disposal Gain / Loss GL">
                                <Select
                                    value={categoryForm.gain_loss_gl_account_id || ""}
                                    onChange={(e) =>
                                        setCategoryForm({ ...categoryForm, gain_loss_gl_account_id: e.target.value })
                                    }
                                >
                                    <option value="">Select Gain/Loss GL...</option>
                                    {glAccounts.map((g) => (
                                        <option key={g.id} value={g.id}>
                                            {g.code} - {g.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                    </div>

                    {editingCategory && (
                        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-1">
                            <input
                                type="checkbox"
                                checked={categoryForm.is_active ?? true}
                                onChange={(e) => setCategoryForm({ ...categoryForm, is_active: e.target.checked })}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Category is active</span>
                        </label>
                    )}

                    <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                        <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                                setIsCategoryModalOpen(false);
                                setEditingCategory(null);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" variant="primary" disabled={saveCategoryMutation.isPending}>
                            {saveCategoryMutation.isPending ? "Saving..." : "Save Category"}
                        </Button>
                    </div>
                </form>
            </Modal>

            {/* MODAL: RUN DEPRECIATION CONFIRMATION */}
            <Modal
                isOpen={isDepreciationConfirmOpen}
                onClose={() => setIsDepreciationConfirmOpen(false)}
                title="Execute Monthly Depreciation Run"
                size="md"
            >
                <div className="space-y-4 text-xs">
                    <p className="text-slate-600 leading-relaxed">
                        This will process all{" "}
                        <strong className="text-slate-900">{summary?.active_assets_count || 0} active assets</strong> for
                        the period ending <strong className="text-slate-900">{runPeriodDate}</strong> and automatically
                        post the balanced double-entry journal entry to the General Ledger.
                    </p>

                    <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100 flex justify-between items-center">
                        <span className="font-semibold text-indigo-900">Estimated Monthly Charge</span>
                        <span className="font-black text-indigo-700 tabular-nums">
                            <MaskedAmount
                                amount={fmt(summary?.current_month_depreciation)}
                                currency={summary?.currency_code || "RWF"}
                            />
                        </span>
                    </div>

                    <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                        <Button type="button" variant="secondary" onClick={() => setIsDepreciationConfirmOpen(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="primary"
                            onClick={() => runDepreciationMutation.mutate()}
                            disabled={runDepreciationMutation.isPending}
                        >
                            {runDepreciationMutation.isPending ? "Processing..." : "Confirm & Execute"}
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
};
