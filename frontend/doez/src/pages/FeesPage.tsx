import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { X, Trash2 } from 'lucide-react';
import { feesApi, type FeeDefinition, type FeeCorrection, type FeeTier } from '../api/fees';
import { AccountAPI } from '../api/accounts';
import { GLAPI } from '../api/gl';
import { MaskedAmount } from '../components/MaskedAmount';
import { useAuth } from '../context';
import { useLanguage } from "../context/LanguageContext";

const CATEGORIES = [
  { code: 'ALL', label: 'All Categories' },
  { code: 'TRANSACTION', label: 'Transaction Tariffs' },
  { code: 'TELLER_CASH', label: 'Teller & Cash Desk' },
  { code: 'ACCOUNT_MAINTENANCE', label: 'Account Maintenance' },
  { code: 'LOAN_PROCESSING', label: 'Loan Processing & Origination' },
  { code: 'PAYMENT_CHANNEL', label: 'Payment Channels & Switch' },
  { code: 'CARD_SERVICE', label: 'ATM & Card Services' },
  { code: 'CHEQUE_SERVICE', label: 'Cheque Book & Clearing' },
  { code: 'GENERAL', label: 'General / Certificate Fees' },
];

const REASON_CODES = [
  { code: 'OVERCHARGED_CLIENT', label: 'Overcharged Client (System/Tier Error)' },
  { code: 'SYSTEM_GLITCH', label: 'System Glitch / Duplicate Deduction' },
  { code: 'DISPUTE_SETTLED', label: 'Customer Dispute Settled in Favor' },
  { code: 'GOODWILL_WAIVER', label: 'Goodwill Customer Retention Waiver' },
  { code: 'LOAN_RESTRUCTURING', label: 'Loan Restructuring Fee Concession' },
  { code: 'MANAGEMENT_APPROVAL', label: 'Executive Management Concession' },
];

export const FeesPage: React.FC = () => {
    const { t } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'matrix' | 'simulator' | 'corrections' | 'maintenance'>('matrix');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [maintBillingMonth, setMaintBillingMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [includeCurrentMonth] = useState<boolean>(true);
  const [lastMaintBatchResult, setLastMaintBatchResult] = useState<any>(null);
  
  // Modals
  const [isDefModalOpen, setIsDefModalOpen] = useState(false);
  const [editingDef, setEditingDef] = useState<FeeDefinition | null>(null);
  const [isCorrModalOpen, setIsCorrModalOpen] = useState(false);
  const [isDecisionModalOpen, setIsDecisionModalOpen] = useState(false);
  const [selectedCorrection, setSelectedCorrection] = useState<FeeCorrection | null>(null);

  // Queries
  const { data: stats } = useQuery({
    queryKey: ['fees', 'stats'],
    queryFn: () => feesApi.getStats()
  });

  const { data: definitions = [], isLoading: isDefLoading, refetch: refetchDefs } = useQuery({
    queryKey: ['fees', 'definitions'],
    queryFn: () => feesApi.getDefinitions()
  });

  const { data: corrections = [], isLoading: isCorrLoading } = useQuery({
    queryKey: ['fees', 'corrections'],
    queryFn: () => feesApi.getCorrections()
  });

  const { data: maintenanceHistory = [], isLoading: isMaintLoading, refetch: refetchMaint } = useQuery({
    queryKey: ['fees', 'monthly-maintenance-history'],
    queryFn: () => feesApi.getMonthlyMaintenanceHistory({ limit: 100 })
  });

  const { data: waitingFees = [], isLoading: isWaitingLoading, refetch: refetchWaiting } = useQuery({
    queryKey: ['fees', 'waiting-fees'],
    queryFn: () => feesApi.getWaitingFees({ limit: 100 })
  });

  const { data: glAccounts = [] } = useQuery({
    queryKey: ['gl', 'accounts'],
    queryFn: () => GLAPI.listAccounts()
  });

  const { data: accountsList = [] } = useQuery({
    queryKey: ['accounts', 'list'],
    queryFn: () => AccountAPI.list({ institution_id: '' })
  });

  // Simulator State
  const [simAmount, setSimAmount] = useState<string>('50000');
  const [simFeeCode, setSimFeeCode] = useState<string>('WITHDRAWAL_COUNTER_RWF');
  const [simResult, setSimResult] = useState<any>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  // Definition Form State
  const [defForm, setDefForm] = useState({
    code: '',
    name: '',
    description: '',
    category_code: 'TRANSACTION',
    fee_type_code: 'FLAT' as any,
    currency_code: 'RWF',
    flat_amount: 0,
    percentage_rate: 0,
    min_fee: 0,
    max_fee: 0,
    is_taxable: true,
    tax_percentage: 18.0,
    income_gl_account_id: '',
    is_active: true,
    tiers: [] as FeeTier[]
  });

  // Correction Form State
  const [corrForm, setCorrForm] = useState({
    account_id: '',
    fee_definition_id: '',
    correction_type_code: 'REFUND_CORRECTION',
    original_fee_amount: 0,
    corrected_fee_amount: 0,
    currency_code: 'RWF',
    reason_code: 'OVERCHARGED_CLIENT',
    reason_narrative: ''
  });

  // Decision Form State
  const [decisionNotes, setDecisionNotes] = useState('');

  // Mutations
  const createDefMutation = useMutation({
    mutationFn: (data: any) => feesApi.createDefinition(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      setIsDefModalOpen(false);
      resetDefForm();
    }
  });

  const updateDefMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => feesApi.updateDefinition(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      setIsDefModalOpen(false);
      resetDefForm();
    }
  });

  const seedMutation = useMutation({
    mutationFn: () => feesApi.seedDefaults(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      refetchDefs();
    }
  });

  const chargeMaintenanceMutation = useMutation({
    mutationFn: (payload?: { billing_month?: string; include_current_month?: boolean; include_savings?: boolean }) =>
      feesApi.chargeMonthlyMaintenance(payload),
    onSuccess: (res) => {
      setLastMaintBatchResult(res);
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      refetchMaint();
      refetchWaiting();
    }
  });

  const collectWaitingMutation = useMutation({
    mutationFn: (accountId: string) => feesApi.collectWaitingFees(accountId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      refetchMaint();
      refetchWaiting();
    }
  });

  const createCorrMutation = useMutation({
    mutationFn: (data: any) => feesApi.createCorrection(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      setIsCorrModalOpen(false);
      resetCorrForm();
    }
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision, notes }: { id: string; decision: 'APPROVE' | 'REJECT'; notes: string }) =>
      feesApi.decideCorrection(id, { decision, checker_notes: notes }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['fees'] });
      setIsDecisionModalOpen(false);
      setSelectedCorrection(null);
    }
  });

  const resetDefForm = () => {
    setDefForm({
      code: '',
      name: '',
      description: '',
      category_code: 'TRANSACTION',
      fee_type_code: 'FLAT',
      currency_code: 'RWF',
      flat_amount: 0,
      percentage_rate: 0,
      min_fee: 0,
      max_fee: 0,
      is_taxable: true,
      tax_percentage: 18.0,
      income_gl_account_id: '',
      is_active: true,
      tiers: []
    });
    setEditingDef(null);
  };

  const resetCorrForm = () => {
    setCorrForm({
      account_id: '',
      fee_definition_id: '',
      correction_type_code: 'REFUND_CORRECTION',
      original_fee_amount: 0,
      corrected_fee_amount: 0,
      currency_code: 'RWF',
      reason_code: 'OVERCHARGED_CLIENT',
      reason_narrative: ''
    });
  };

  const handleOpenEditDef = (def: FeeDefinition) => {
    setEditingDef(def);
    setDefForm({
      code: def.code,
      name: def.name,
      description: def.description || '',
      category_code: def.category_code,
      fee_type_code: def.fee_type_code,
      currency_code: def.currency_code,
      flat_amount: def.flat_amount,
      percentage_rate: def.percentage_rate,
      min_fee: def.min_fee || 0,
      max_fee: def.max_fee || 0,
      is_taxable: def.is_taxable,
      tax_percentage: def.tax_percentage,
      income_gl_account_id: def.income_gl_account_id || '',
      is_active: def.is_active,
      tiers: def.tiers || []
    });
    setIsDefModalOpen(true);
  };

  const handleAddTier = () => {
    setDefForm({
      ...defForm,
      tiers: [
        ...defForm.tiers,
        {
          tier_order: defForm.tiers.length + 1,
          min_amount: 0,
          max_amount: null,
          fee_amount: 0,
          percentage_rate: 0
        }
      ]
    });
  };

  const handleRemoveTier = (index: number) => {
    setDefForm({
      ...defForm,
      tiers: defForm.tiers.filter((_, i) => i !== index)
    });
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSimulating(true);
    try {
      const res = await feesApi.calculate({
        fee_definition_code: simFeeCode,
        amount: parseFloat(simAmount) || 0,
        currency_code: 'RWF'
      });
      setSimResult(res);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSimulating(false);
    }
  };

  const filteredDefinitions = definitions.filter(d => {
    const matchesCat = selectedCategory === 'ALL' || d.category_code === selectedCategory;
    const matchesSearch =
      d.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.code.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <div className="p-4 sm:p-6 max-w-[1600px] w-full mx-auto space-y-6 pb-12">
      {/* ── Top Header ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-chrome p-6 rounded-2xl border border-indigo-900/50 shadow-xl text-white">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-accent/30 border border-indigo-400/30 flex items-center justify-center text-lg font-bold text-indigo-300 shadow-md">
              %
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{t("Universal Fee Management & Tariff Correction")}</h1>
              <p className="text-sm text-slate-300 mt-0.5">
                {t("Centralized banking tariff matrices, fee calculators, and maker-checker fee correction/waiver workflow")}</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => seedMutation.mutate()}
            disabled={seedMutation.isPending}
            className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700 text-sm font-medium transition shadow-sm cursor-pointer"
            title={t("Re-seed standard banking fee definitions")}
          >
            <svg aria-hidden="true" className={`w-4 h-4 ${seedMutation.isPending ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            {t("Seed Default Tariffs")}</button>

          <button
            onClick={() => {
              resetCorrForm();
              setIsCorrModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-sm font-medium shadow-md hover:shadow-amber-500/20 transition cursor-pointer"
          >
            {t("Request Fee Correction / Refund")}</button>

          <button
            onClick={() => {
              resetDefForm();
              setIsDefModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent-hover text-white rounded-xl text-sm font-medium shadow-md hover:shadow-indigo-500/20 transition cursor-pointer"
          >
            <span>+</span>
            {t("Add Fee Rule")}</button>
        </div>
      </div>

      {/* ── Metric Cards ── */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-paper-2 dark:bg-slate-800 p-5 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold  text-muted dark:text-muted">{t("Total Tariffs")}</span>
            <div className="p-2 bg-indigo-50 dark:bg-indigo-900/30 rounded-lg text-accent dark:text-indigo-400 font-bold">
              
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink dark:text-white">{stats?.total_fee_definitions || definitions.length}</span>
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              ({stats?.active_fee_definitions || 0} {t("active)")}</span>
          </div>
          <p className="text-xs text-muted mt-1">{t("Configured across all products")}</p>
        </div>

        <div className="bg-paper-2 dark:bg-slate-800 p-5 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold  text-muted dark:text-muted">{t("Pending Corrections")}</span>
            <div className="p-2 bg-amber-50 dark:bg-amber-900/30 rounded-lg text-amber-600 dark:text-amber-400 font-bold">
              ⏳
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-amber-600 dark:text-amber-400">
              {stats?.pending_corrections || corrections.filter(c => c.status_code === 'PENDING_APPROVAL').length}
            </span>
            <span className="text-xs text-muted">{t("awaiting checker review")}</span>
          </div>
          <p className="text-xs text-muted mt-1">{t("Maker-checker approval queue")}</p>
        </div>

        <div className="bg-paper-2 dark:bg-slate-800 p-5 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold  text-muted dark:text-muted">{t("Total Refunded/Waived")}</span>
            <div className="p-2 bg-emerald-50 dark:bg-emerald-900/30 rounded-lg text-emerald-600 dark:text-emerald-400 font-bold">
              
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink dark:text-white">
              <MaskedAmount amount={stats?.total_refunded_amount || 0} currency="RWF" />
            </span>
          </div>
          <p className="text-xs text-muted mt-1">{t("Posted fee reversals & refunds")}</p>
        </div>

        <div className="bg-paper-2 dark:bg-slate-800 p-5 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold  text-muted dark:text-muted">{t("Monthly Maintenance Collected")}</span>
            <div className="p-2 bg-purple-50 dark:bg-purple-900/30 rounded-lg text-purple-600 dark:text-purple-400 font-bold"></div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-purple-600 dark:text-purple-400">
              <MaskedAmount amount={stats?.monthly_maintenance_total_collected || 0} currency="RWF" />
            </span>
          </div>
          <p className="text-xs text-muted mt-1">
            {stats?.monthly_maintenance_charged_count || maintenanceHistory.length} {t("monthly ledger charge(s) posted")}</p>
        </div>
      </div>

      {/* ── Tabs Navigation ── */}
      <div className="flex flex-wrap border-b border-rule dark:border-slate-700">
        <button
          onClick={() => setActiveTab('matrix')}
          className={`flex items-center gap-2 px-6 py-3 font-medium text-sm border-b-2 transition cursor-pointer ${
            activeTab === 'matrix'
              ? 'border-accent text-accent dark:text-indigo-400'
              : 'border-transparent text-muted hover:text-ink dark:hover:text-slate-300'
          }`}
        >
          {t("Tariff Matrix & Fee Settings")}</button>

        <button
          onClick={() => setActiveTab('maintenance')}
          className={`flex items-center gap-2 px-6 py-3 font-medium text-sm border-b-2 transition cursor-pointer ${
            activeTab === 'maintenance'
              ? 'border-accent text-accent dark:text-indigo-400'
              : 'border-transparent text-muted hover:text-ink dark:hover:text-slate-300'
          }`}
        >
          {t("Monthly Maintenance Fee Collection")}<span className="px-2 py-0.5 text-xs bg-indigo-100 dark:bg-indigo-900/50 text-accent dark:text-indigo-300 rounded-full font-bold">
            {stats?.monthly_maintenance_charged_count ?? maintenanceHistory.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('simulator')}
          className={`flex items-center gap-2 px-6 py-3 font-medium text-sm border-b-2 transition cursor-pointer ${
            activeTab === 'simulator'
              ? 'border-accent text-accent dark:text-indigo-400'
              : 'border-transparent text-muted hover:text-ink dark:hover:text-slate-300'
          }`}
        >
          {t("Tariff Simulator & Calculator")}</button>

        <button
          onClick={() => setActiveTab('corrections')}
          className={`flex items-center gap-2 px-6 py-3 font-medium text-sm border-b-2 transition cursor-pointer ${
            activeTab === 'corrections'
              ? 'border-accent text-accent dark:text-indigo-400'
              : 'border-transparent text-muted hover:text-ink dark:hover:text-slate-300'
          }`}
        >
          {t("Fee Correction Requests & Waivers")}{corrections.filter(c => c.status_code === 'PENDING_APPROVAL').length > 0 && (
            <span className="px-2 py-0.5 text-xs bg-amber-500 text-white rounded-full font-bold">
              {corrections.filter(c => c.status_code === 'PENDING_APPROVAL').length}
            </span>
          )}
        </button>
      </div>

      {/* ── TAB 1: Tariff Matrix & Settings ── */}
      {activeTab === 'matrix' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-3 bg-paper-2 dark:bg-slate-800 p-4 rounded-xl border border-rule dark:border-slate-700/60 shadow-sm">
            <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto">
              {CATEGORIES.map(cat => (
                <button
                  key={cat.code}
                  onClick={() => setSelectedCategory(cat.code)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                    selectedCategory === cat.code
                      ? 'bg-accent text-white shadow-sm'
                      : 'bg-paper-3 dark:bg-slate-700/60 text-ink-2 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <svg aria-hidden="true" className="w-4 h-4 absolute left-3 top-2.5 text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={t("Search fee code or name...")}
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent dark:text-white"
              />
            </div>
          </div>

          {/* Definitions Grid */}
          {isDefLoading ? (
            <div className="text-center py-12 text-muted">{t("Loading tariff rules...")}</div>
          ) : filteredDefinitions.length === 0 ? (
            <div className="text-center py-12 bg-paper-2 dark:bg-slate-800 rounded-2xl border border-rule dark:border-slate-700/60">
              <p className="text-muted font-medium">{t("No fee definitions match your filters.")}</p>
              <button
                onClick={() => setIsDefModalOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-medium cursor-pointer"
              >
                <span>+</span> {t("Create New Tariff")}</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDefinitions.map(def => (
                <div
                  key={def.id}
                  className="bg-paper-2 dark:bg-slate-800 p-5 rounded-2xl border border-rule dark:border-slate-700/60 hover:shadow-md transition flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full  bg-paper-3 dark:bg-slate-700 text-ink-2 dark:text-slate-300">
                          {def.category_code}
                        </span>
                        <h3 className="font-semibold text-ink dark:text-white mt-2 leading-snug">{def.name}</h3>
                        <p className="text-xs font-mono text-accent dark:text-indigo-400 mt-0.5">{def.code}</p>
                      </div>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          def.is_active
                            ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                            : 'bg-paper-3 dark:bg-slate-700 text-muted'
                        }`}
                      >
                        {def.is_active ? t("Active") : 'Disabled'}
                      </span>
                    </div>

                    {def.description && (
                      <p className="text-xs text-muted dark:text-muted mt-2 line-clamp-2">{def.description}</p>
                    )}

                    {/* Tariff Structure details */}
                    <div className="mt-4 p-3 bg-paper-3 dark:bg-slate-900/50 rounded-xl border border-rule dark:border-slate-800 space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted">{t("Calculation Type:")}</span>
                        <span className="font-medium text-ink-2 dark:text-slate-200">{def.fee_type_code}</span>
                      </div>

                      {def.fee_type_code === 'FLAT' && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted">{t("Flat Amount:")}</span>
                          <span className="font-bold text-ink dark:text-white">
                            <MaskedAmount amount={def.flat_amount} currency={def.currency_code} />
                          </span>
                        </div>
                      )}

                      {def.fee_type_code === 'PERCENTAGE' && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted">{t("Rate:")}</span>
                          <span className="font-bold text-accent dark:text-indigo-400">{def.percentage_rate}%</span>
                        </div>
                      )}

                      {def.fee_type_code.startsWith('TIERED') && (
                        <div className="flex justify-between text-xs">
                          <span className="text-muted">{t("Tiers Configured:")}</span>
                          <span className="font-bold text-ink dark:text-white">{def.tiers?.length || 0} {t("Brackets")}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-xs pt-1 border-t border-rule/60 dark:border-slate-800">
                        <span className="text-muted">{t("Tax / VAT:")}</span>
                        <span className="text-ink-2 dark:text-slate-300">
                          {def.is_taxable ? t("{{rate}}% Standard VAT", { rate: def.tax_percentage }) : t("Tax Exempt")}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-rule dark:border-slate-700/60 flex items-center justify-between">
                    <span className="text-[11px] text-muted">{t("Currency:")}{def.currency_code}</span>
                    <button
                      onClick={() => handleOpenEditDef(def)}
                      className="text-xs font-medium text-accent dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {t("Edit Rule")}</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 2: Tariff Simulator & Calculator ── */}
      {activeTab === 'simulator' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-5 bg-paper-2 dark:bg-slate-800 p-6 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <h2 className="text-lg font-bold text-ink dark:text-white">{t("Live Tariff Simulation")}</h2>
            </div>
            <p className="text-xs text-muted dark:text-muted mb-6">
              {t("Simulate fee deductions against active banking tariff tables to preview customer charges and tax breakdown before posting.")}</p>

            <form onSubmit={handleSimulate} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300  mb-1">
                  {t("Select Tariff Definition")}</label>
                <select
                  value={simFeeCode}
                  onChange={e => setSimFeeCode(e.target.value)}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                >
                  {definitions.map(d => (
                    <option key={d.id} value={d.code}>
                      [{d.category_code}] {d.name} ({d.currency_code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300  mb-1">
                  {t("Transaction Amount (RWF)")}</label>
                <input
                  type="number"
                  value={simAmount}
                  onChange={e => setSimAmount(e.target.value)}
                  placeholder="e.g. 50000"
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm font-semibold dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={isSimulating}
                className="w-full py-2.5 bg-accent hover:bg-accent-hover text-white rounded-xl font-medium text-sm shadow-md transition cursor-pointer"
              >
                {isSimulating ? 'Calculating...' : 'Calculate Fee'}
              </button>
            </form>
          </div>

          <div className="md:col-span-7 bg-paper-2 dark:bg-slate-800 p-6 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold  text-muted mb-4">{t("Calculation Breakdown")}</h3>

              {simResult ? (
                <div className="space-y-4">
                  <div className="p-4 bg-indigo-50/50 dark:bg-indigo-950/30 rounded-xl border border-indigo-100 dark:border-indigo-900/50">
                    <span className="text-xs text-accent dark:text-indigo-400 font-semibold ">{t("Rule Applied")}</span>
                    <p className="text-sm font-bold text-ink dark:text-white mt-0.5">{simResult.fee_definition_code}</p>
                    <p className="text-xs text-muted dark:text-muted mt-1">{simResult.calculation_breakdown}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-paper-3 dark:bg-slate-900/50 rounded-xl border border-rule dark:border-slate-800 text-center">
                      <span className="text-[11px] text-muted ">{t("Base Fee")}</span>
                      <p className="text-lg font-bold text-ink dark:text-white mt-1">
                        <MaskedAmount amount={simResult.base_fee} currency={simResult.currency_code} />
                      </p>
                    </div>

                    <div className="p-3 bg-paper-3 dark:bg-slate-900/50 rounded-xl border border-rule dark:border-slate-800 text-center">
                      <span className="text-[11px] text-muted ">{t("Tax / VAT")}</span>
                      <p className="text-lg font-bold text-ink dark:text-white mt-1">
                        <MaskedAmount value={simResult.tax_amount} currency={simResult.currency_code} />
                      </p>
                    </div>

                    <div className="p-3 bg-accent text-white rounded-xl text-center shadow-md">
                      <span className="text-[11px]  opacity-80">{t("Total Debit")}</span>
                      <p className="text-lg font-bold mt-1">
                        <MaskedAmount value={simResult.total_fee} currency={simResult.currency_code} />
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 text-muted">
                  <p className="text-sm">{t("Enter an amount on the left and click Calculate to view tariff simulation.")}</p>
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-rule dark:border-slate-700/60 text-xs text-muted flex items-center gap-2">
              {t("Calculations automatically enforce tiered thresholds, percentage rates, min/max caps, and tax rules.")}</div>
          </div>
        </div>
      )}

      {/* ── TAB 3: Fee Corrections & Waivers ── */}
      {activeTab === 'corrections' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-paper-2 dark:bg-slate-800 p-4 rounded-xl border border-rule dark:border-slate-700/60 shadow-sm">
            <div>
              <h2 className="text-base font-bold text-ink dark:text-white">{t("Fee Correction & Refund Queue")}</h2>
              <p className="text-xs text-muted dark:text-muted">
                {t("Maker-checker audit queue for erroneous fee reversals, client goodwill refunds, and loan fee waivers.")}</p>
            </div>

            <button
              onClick={() => {
                resetCorrForm();
                setIsCorrModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shadow transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>+</span>
              {t("New Correction Request")}</button>
          </div>

          {isCorrLoading ? (
            <div className="text-center py-12 text-muted">{t("Loading correction queue...")}</div>
          ) : corrections.length === 0 ? (
            <div className="text-center py-12 bg-paper-2 dark:bg-slate-800 rounded-2xl border border-rule dark:border-slate-700/60">
              <p className="text-muted font-medium">{t("No fee correction requests recorded.")}</p>
            </div>
          ) : (
            <div className="bg-paper-2 dark:bg-slate-800 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-paper-3 dark:bg-slate-900/60 text-xs font-bold  text-muted dark:text-muted border-b border-rule dark:border-slate-700">
                    <tr>
                      <th className="px-4 py-3">{t("Correction #")}</th>
                      <th className="px-4 py-3">{t("Account & Client")}</th>
                      <th className="px-4 py-3">{t("Original Fee")}</th>
                      <th className="px-4 py-3">{t("Corrected Fee")}</th>
                      <th className="px-4 py-3">{t("Refund Amount")}</th>
                      <th className="px-4 py-3">{t("Reason")}</th>
                      <th className="px-4 py-3">{t("Status")}</th>
                      <th className="px-4 py-3">{t("Maker")}</th>
                      <th className="px-4 py-3 text-right">{t("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule dark:divide-slate-700/60">
                    {corrections.map(c => (
                      <tr key={c.id} className="hover:bg-paper-3/60 dark:hover:bg-slate-900/40 transition">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-accent dark:text-indigo-400">
                          {c.correction_number}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink dark:text-white">{c.client_name || t("Account")}</p>
                          <p className="text-xs font-mono text-muted">{c.account_number}</p>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <MaskedAmount amount={c.original_fee_amount} currency={c.currency_code} />
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <MaskedAmount amount={c.corrected_fee_amount} currency={c.currency_code} />
                        </td>
                        <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                          +<MaskedAmount amount={c.adjustment_amount} currency={c.currency_code} />
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-xs font-medium text-ink-2 dark:text-slate-300">
                            {c.reason_code.replace(/_/g, ' ')}
                          </span>
                          <p className="text-[11px] text-muted line-clamp-1">{c.reason_narrative}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-xs px-2.5 py-1 rounded-full font-bold  ${
                              c.status_code === 'POSTED' || c.status_code === 'APPROVED'
                                ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400'
                                : c.status_code === 'PENDING_APPROVAL'
                                ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                                : 'bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {c.status_code.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">{c.maker_name || 'Staff User'}</td>
                        <td className="px-4 py-3 text-right">
                          {c.status_code === 'PENDING_APPROVAL' ? (
                            <button
                              onClick={() => {
                                setSelectedCorrection(c);
                                setDecisionNotes('');
                                setIsDecisionModalOpen(true);
                              }}
                              className="px-3 py-1 bg-accent hover:bg-accent-hover text-white rounded-lg text-xs font-semibold shadow transition cursor-pointer"
                            >
                              {t("Review & Decide")}</button>
                          ) : (
                            <span className="text-xs text-muted">
                              {c.checker_name ? t("Approved by {{name}}", { name: c.checker_name }) : t("Completed")}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB: Monthly Maintenance Fee Collection ── */}
      {activeTab === 'maintenance' && (
        <div className="space-y-6">
          <div className="bg-paper-2 dark:bg-slate-800 p-6 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-bold text-ink dark:text-white flex items-center gap-2">
 {t("Monthly Account Maintenance Fee Batch Engine")}</h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 dark:bg-indigo-900/50 text-accent dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700">
                    {t("CURRENT Accounts Only")}</span>
                </div>
                <p className="text-xs text-muted dark:text-muted mt-1">
                  {t("Strictly restricted to active CURRENT accounts only. Automatically executed at month-end during EOD, or trigger on-demand below.")}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div>
                  <label className="block text-[11px] font-semibold  text-muted dark:text-muted mb-1">
                    {t("Billing Month (YYYY-MM)")}</label>
                  <input
                    type="month"
                    value={maintBillingMonth}
                    onChange={e => setMaintBillingMonth(e.target.value)}
                    className="px-3 py-1.5 text-sm bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl dark:text-white"
                  />
                </div>

                <button
                  onClick={() =>
                    chargeMaintenanceMutation.mutate({
                      billing_month: maintBillingMonth || undefined,
                      include_current_month: includeCurrentMonth,
                    })
                  }
                  disabled={chargeMaintenanceMutation.isPending}
                  className="mt-4 px-4 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 text-white rounded-xl text-sm font-semibold shadow-md transition cursor-pointer"
                >
                  {chargeMaintenanceMutation.isPending ? t("Charging Current Accounts...") : t("Charge {{month}}", { month: maintBillingMonth || t("Due Months") })}
                </button>

                <button
                  onClick={() =>
                    chargeMaintenanceMutation.mutate({
                      include_current_month: false,
                    })
                  }
                  disabled={chargeMaintenanceMutation.isPending}
                  className="mt-4 px-3.5 py-2 bg-paper-3 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-ink-2 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                  title={t("Catch up all completed calendar months for CURRENT accounts that have not yet been billed")}
                >
                  {t("Auto-Catchup Completed Months")}</button>
              </div>
            </div>

            {lastMaintBatchResult && (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-bold">{t("Batch Run Complete:")}</span> {t("Evaluated")}{' '}
                  <strong>{lastMaintBatchResult.accounts_evaluated}</strong> {t("account(s) for")}{' '}
                  <strong>{(lastMaintBatchResult.billing_months_processed || []).join(', ') || 'due months'}</strong>{t(", Charged:")}{' '}
                  <strong>{lastMaintBatchResult.accounts_charged}</strong> {t("| Already Billed:")}{' '}
                  <strong>{lastMaintBatchResult.already_charged_count}</strong> {t("| Added to Waiting Fee:")}{' '}
                  <strong>{lastMaintBatchResult.added_to_waiting_count ?? lastMaintBatchResult.skipped_insufficient_funds}</strong>
                </div>
                <div className="font-bold text-sm">
                  {t("Total Collected:")}<MaskedAmount amount={lastMaintBatchResult.total_fee_collected || 0} currency="RWF" />
                </div>
              </div>
            )}
          </div>

          <div className="bg-paper-2 dark:bg-slate-800 rounded-2xl border border-amber-200/80 dark:border-amber-800/50 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-amber-100 dark:border-amber-900/40 flex items-center justify-between bg-amber-50/50 dark:bg-amber-950/20">
              <div>
                <h3 className="font-bold text-ink dark:text-white text-sm flex items-center gap-2">
                  <span>⏳</span> {t("Waiting Fees Queue (")}{waitingFees.filter(w => w.status_code === 'WAITING').length} {t("pending)")}</h3>
                <p className="text-xs text-muted dark:text-muted mt-0.5">
                  {t("CURRENT accounts with ≥ 30 days elapsed and zero/insufficient balance. Automatically deducted as soon as the account is recharged.")}</p>
              </div>
            </div>

            {isWaitingLoading ? (
              <div className="p-6 text-center text-muted text-sm">{t("Loading waiting fees...")}</div>
            ) : waitingFees.length === 0 ? (
              <div className="p-6 text-center text-muted text-sm">
                {t("No waiting maintenance fees queued.")}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-paper-3 dark:bg-slate-900/60 text-[11px] font-semibold  text-muted dark:text-muted border-b border-rule dark:border-slate-700">
                      <th className="px-4 py-3">{t("Period")}</th>
                      <th className="px-4 py-3">{t("Account")}</th>
                      <th className="px-4 py-3">{t("Client")}</th>
                      <th className="px-4 py-3 text-center">{t("Days Past")}</th>
                      <th className="px-4 py-3 text-right">{t("Current Bal")}</th>
                      <th className="px-4 py-3 text-right">{t("Waiting Fee")}</th>
                      <th className="px-4 py-3">{t("Status")}</th>
                      <th className="px-4 py-3 text-right">{t("Action")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule dark:divide-slate-700/50 text-sm">
                    {waitingFees.map(wf => (
                      <tr key={wf.id} className="hover:bg-paper-3/80 dark:hover:bg-slate-700/30">
                        <td className="px-4 py-3 font-bold text-accent dark:text-indigo-400">
                          {wf.billing_period} (M{wf.cycle_number})
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-ink dark:text-slate-200">
                          {wf.account_number}
                        </td>
                        <td className="px-4 py-3 text-ink-2 dark:text-slate-300">{wf.client_name || '—'}</td>
                        <td className="px-4 py-3 text-center text-xs font-semibold text-ink-2 dark:text-slate-300">
                          {wf.days_past_when_assessed}d
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-ink-2 dark:text-slate-300">
                          <MaskedAmount amount={wf.current_balance} currency={wf.currency_code} />
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-amber-700 dark:text-amber-400">
                          <MaskedAmount amount={wf.total_fee} currency={wf.currency_code} />
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                              wf.status_code === 'WAITING'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : wf.status_code === 'DEDUCTED'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : 'bg-paper-3 text-ink-2'
                            }`}
                          >
                            {wf.status_code}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {wf.status_code === 'WAITING' && Number(wf.current_balance) >= Number(wf.total_fee) ? (
                            <button
                              onClick={() => collectWaitingMutation.mutate(wf.account_id)}
                              disabled={collectWaitingMutation.isPending}
                              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              {t("Collect Now")}</button>
                          ) : wf.status_code === 'WAITING' ? (
                            <span className="text-xs text-muted italic">{t("Awaiting Recharge")}</span>
                          ) : (
                            <span className="text-xs text-muted">
                              {wf.deducted_at ? new Date(wf.deducted_at).toLocaleDateString() : 'Collected'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-paper-2 dark:bg-slate-800 rounded-2xl border border-rule dark:border-slate-700/60 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-rule dark:border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-ink dark:text-white text-sm">
                {t("Posted Monthly Account Maintenance Fee Ledger (")}{maintenanceHistory.length})
              </h3>
            </div>

            {isMaintLoading ? (
              <div className="p-8 text-center text-muted text-sm">{t("Loading maintenance fee ledger...")}</div>
            ) : maintenanceHistory.length === 0 ? (
              <div className="p-8 text-center text-muted text-sm">
                {t("No monthly maintenance fee charges recorded yet.")}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-paper-3 dark:bg-slate-900/60 text-[11px] font-semibold  text-muted dark:text-muted border-b border-rule dark:border-slate-700">
                      <th className="px-4 py-3">{t("Billing Month")}</th>
                      <th className="px-4 py-3">{t("Account Number")}</th>
                      <th className="px-4 py-3">{t("Client Name")}</th>
                      <th className="px-4 py-3">{t("Type")}</th>
                      <th className="px-4 py-3 text-right">{t("Base Fee")}</th>
                      <th className="px-4 py-3 text-right">{t("VAT (18%)")}</th>
                      <th className="px-4 py-3 text-right">{t("Total Deducted")}</th>
                      <th className="px-4 py-3">{t("Reference")}</th>
                      <th className="px-4 py-3">{t("Posted At")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule dark:divide-slate-700/50 text-sm">
                    {maintenanceHistory.map((item, idx) => (
                      <tr key={item.transaction_id || idx} className="hover:bg-paper-3/80 dark:hover:bg-slate-700/30">
                        <td className="px-4 py-3 font-bold text-accent dark:text-indigo-400">{item.billing_month}</td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-ink dark:text-slate-200">
                          {item.account_number}
                        </td>
                        <td className="px-4 py-3 text-ink-2 dark:text-slate-300">{item.client_name || '—'}</td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-paper-3 dark:bg-slate-700 text-ink-2 dark:text-slate-300">
                            {item.account_type_code}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-ink-2 dark:text-slate-300">
                          <MaskedAmount amount={item.base_fee} currency={item.currency_code} />
                        </td>
                        <td className="px-4 py-3 text-right text-muted dark:text-muted">
                          <MaskedAmount amount={item.tax_amount} currency={item.currency_code} />
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-rose-600 dark:text-rose-400">
                          -<MaskedAmount amount={item.total_fee} currency={item.currency_code} />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted">{item.reference}</td>
                        <td className="px-4 py-3 text-xs text-muted">
                          {item.charged_at ? new Date(item.charged_at).toLocaleString() : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL: Create / Edit Fee Definition ── */}
      {isDefModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-paper-2 dark:bg-slate-800 w-full max-w-2xl max-h-[90vh] rounded-2xl border border-rule dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-rule dark:border-slate-700 shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-ink dark:text-white">
                {editingDef ? 'Edit Tariff Definition' : 'Create Banking Tariff Rule'}
              </h3>
              <button
                type="button"
                aria-label={t("Close modal")}
                onClick={() => setIsDefModalOpen(false)}
                className="p-1.5 rounded-lg text-muted hover:text-ink dark:hover:text-slate-200 hover:bg-paper-3 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                if (editingDef) {
                  updateDefMutation.mutate({ id: editingDef.id, data: defForm });
                } else {
                  createDefMutation.mutate(defForm);
                }
              }}
              className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0"
            >
              {!editingDef && (
                <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 text-xs">
                  <span className="font-semibold text-muted dark:text-muted">{t("Quick Presets:")}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDefForm({
                        code: 'DEPOSIT_COUNTER_RWF',
                        name: 'Over-the-Counter Cash Deposit Processing Fee',
                        description: 'Standard teller cashier cash deposit handling and processing tariff',
                        category_code: 'TELLER_CASH',
                        fee_type_code: 'TIERED_FLAT',
                        currency_code: 'RWF',
                        flat_amount: 0,
                        percentage_rate: 0,
                        min_fee: 0,
                        max_fee: 0,
                        is_taxable: true,
                        tax_percentage: 18.0,
                        income_gl_account_id: '',
                        is_active: true,
                        tiers: [
                          { tier_order: 1, min_amount: 0, max_amount: 50000, fee_amount: 0, percentage_rate: 0 },
                          { tier_order: 2, min_amount: 50001, max_amount: 500000, fee_amount: 200, percentage_rate: 0 },
                          { tier_order: 3, min_amount: 500001, max_amount: 5000000, fee_amount: 500, percentage_rate: 0 },
                          { tier_order: 4, min_amount: 5000001, max_amount: null, fee_amount: 1000, percentage_rate: 0 },
                        ]
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-bold transition cursor-pointer"
                  >
                     {t("Deposit Fee (Tiered)")}</button>
                  <button
                    type="button"
                    onClick={() => {
                      setDefForm({
                        code: 'DEPOSIT_FLAT_RWF',
                        name: 'Counter Flat Cash Deposit Fee',
                        description: 'Flat teller cashier cash deposit charge',
                        category_code: 'TELLER_CASH',
                        fee_type_code: 'FLAT',
                        currency_code: 'RWF',
                        flat_amount: 200,
                        percentage_rate: 0,
                        min_fee: 0,
                        max_fee: 0,
                        is_taxable: true,
                        tax_percentage: 18.0,
                        income_gl_account_id: '',
                        is_active: true,
                        tiers: []
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400 font-semibold transition cursor-pointer"
                  >
                     {t("Deposit Fee (Flat 200 RWF)")}</button>
                  <button
                    type="button"
                    onClick={() => {
                      setDefForm({
                        code: 'WITHDRAWAL_COUNTER_RWF',
                        name: 'Over-the-Counter Cash Withdrawal Fee',
                        description: 'Standard teller cashier cash withdrawal charge',
                        category_code: 'TELLER_CASH',
                        fee_type_code: 'TIERED_FLAT',
                        currency_code: 'RWF',
                        flat_amount: 0,
                        percentage_rate: 0,
                        min_fee: 0,
                        max_fee: 0,
                        is_taxable: true,
                        tax_percentage: 18.0,
                        income_gl_account_id: '',
                        is_active: true,
                        tiers: [
                          { tier_order: 1, min_amount: 0, max_amount: 50000, fee_amount: 300, percentage_rate: 0 },
                          { tier_order: 2, min_amount: 50001, max_amount: 500000, fee_amount: 1000, percentage_rate: 0 },
                          { tier_order: 3, min_amount: 500001, max_amount: 5000000, fee_amount: 2500, percentage_rate: 0 },
                          { tier_order: 4, min_amount: 5000001, max_amount: null, fee_amount: 5000, percentage_rate: 0 },
                        ]
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-accent dark:bg-indigo-950 dark:text-indigo-300 font-semibold transition cursor-pointer"
                  >
                     {t("Withdrawal Fee (Tiered)")}</button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Tariff Code *")}</label>
                  <input
                    type="text"
                    required
                    disabled={!!editingDef}
                    value={defForm.code}
                    onChange={e => setDefForm({ ...defForm, code: e.target.value.toUpperCase().replace(/\s+/g, '_') })}
                    placeholder={t("e.g. DEPOSIT_COUNTER_RWF")}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm font-mono dark:text-white disabled:opacity-60"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Tariff Title *")}</label>
                  <input
                    type="text"
                    required
                    value={defForm.name}
                    onChange={e => setDefForm({ ...defForm, name: e.target.value })}
                    placeholder={t("e.g. Over-the-Counter Cash Deposit Processing Fee")}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Category")}</label>
                  <select
                    value={defForm.category_code}
                    onChange={e => setDefForm({ ...defForm, category_code: e.target.value })}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                  >
                    <option value="TRANSACTION">{t("Transaction Tariff")}</option>
                    <option value="TELLER_CASH">{t("Teller & Cash Desk")}</option>
                    <option value="ACCOUNT_MAINTENANCE">{t("Account Maintenance")}</option>
                    <option value="LOAN_PROCESSING">{t("Loan Processing")}</option>
                    <option value="LOAN_LATE_FEE">{t("Loan Late Fee")}</option>
                    <option value="PAYMENT_CHANNEL">{t("Payment Channel")}</option>
                    <option value="CARD_SERVICE">{t("ATM & Card Services")}</option>
                    <option value="CHEQUE_SERVICE">{t("Cheque Book & Clearing")}</option>
                    <option value="GENERAL">{t("General")}</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Calculation Type")}</label>
                  <select
                    value={defForm.fee_type_code}
                    onChange={e => setDefForm({ ...defForm, fee_type_code: e.target.value as any })}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                  >
                    <option value="FLAT">{t("Flat Amount")}</option>
                    <option value="PERCENTAGE">{t("Percentage (%)")}</option>
                    <option value="TIERED_FLAT">{t("Tiered Range (Flat)")}</option>
                    <option value="TIERED_PERCENTAGE">{t("Tiered Range (%)")}</option>
                    <option value="HYBRID">{t("Hybrid (Flat + %)")}</option>
                  </select>
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Currency")}</label>
                  <select
                    value={defForm.currency_code}
                    onChange={e => setDefForm({ ...defForm, currency_code: e.target.value })}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                  >
                    <option value="RWF">{t("RWF (Rwandan Franc)")}</option>
                    <option value="USD">{t("USD (US Dollar)")}</option>
                    <option value="EUR">{t("EUR (Euro)")}</option>
                  </select>
                </div>
              </div>

              {/* Dynamic Rates based on Type */}
              {(defForm.fee_type_code === 'FLAT' || defForm.fee_type_code === 'HYBRID') && (
                <div>
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Flat Amount (")}{defForm.currency_code})
                  </label>
                  <input
                    type="number"
                    value={defForm.flat_amount}
                    onChange={e => setDefForm({ ...defForm, flat_amount: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                  />
                </div>
              )}

              {(defForm.fee_type_code === 'PERCENTAGE' || defForm.fee_type_code === 'HYBRID') && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                      {t("Percentage Rate (%)")}</label>
                    <input
                      type="number"
                      step="0.01"
                      value={defForm.percentage_rate}
                      onChange={e => setDefForm({ ...defForm, percentage_rate: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                      {t("Min Fee Cap")}</label>
                    <input
                      type="number"
                      value={defForm.min_fee}
                      onChange={e => setDefForm({ ...defForm, min_fee: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                      {t("Max Fee Cap")}</label>
                    <input
                      type="number"
                      value={defForm.max_fee}
                      onChange={e => setDefForm({ ...defForm, max_fee: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                    />
                  </div>
                </div>
              )}

              {/* Tier Builder */}
              {defForm.fee_type_code.startsWith('TIERED') && (
                <div className="p-3 sm:p-4 bg-paper-3 dark:bg-slate-900/50 rounded-xl border border-rule dark:border-slate-700 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-ink-2 dark:text-slate-300">
                      {t("Tier Brackets")}</h4>
                    <button
                      type="button"
                      onClick={handleAddTier}
                      className="px-2.5 py-1 bg-accent text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <span>+</span> {t("Add Bracket")}</button>
                  </div>

                  {defForm.tiers.map((t, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2.5 sm:gap-3 items-end p-2.5 sm:p-0 bg-paper-2 sm:bg-transparent dark:bg-slate-800/60 sm:dark:bg-transparent rounded-lg sm:rounded-none border border-rule/60 sm:border-0"
                    >
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-muted mb-1">{t("Min Amount")}</label>
                        <input
                          type="number"
                          value={t.min_amount}
                          onChange={e => {
                            const newTiers = [...defForm.tiers];
                            newTiers[idx].min_amount = parseFloat(e.target.value) || 0;
                            setDefForm({ ...defForm, tiers: newTiers });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-paper-2 dark:bg-slate-800 border border-rule dark:border-slate-700 rounded-lg dark:text-white font-mono"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-muted mb-1">{t("Max Amount")}</label>
                        <input
                          type="number"
                          value={t.max_amount ?? ''}
                          onChange={e => {
                            const newTiers = [...defForm.tiers];
                            newTiers[idx].max_amount = e.target.value ? parseFloat(e.target.value) : null;
                            setDefForm({ ...defForm, tiers: newTiers });
                          }}
                          placeholder={t("No limit")}
                          className="w-full px-2.5 py-1.5 text-xs bg-paper-2 dark:bg-slate-800 border border-rule dark:border-slate-700 rounded-lg dark:text-white font-mono"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] font-medium text-muted mb-1">
                          {defForm.fee_type_code === 'TIERED_FLAT' ? t("Flat Fee") : t("Rate (%)")}
                        </label>
                        <input
                          type="number"
                          value={defForm.fee_type_code === 'TIERED_FLAT' ? t.fee_amount : t.percentage_rate}
                          onChange={e => {
                            const newTiers = [...defForm.tiers];
                            if (defForm.fee_type_code === 'TIERED_FLAT') {
                              newTiers[idx].fee_amount = parseFloat(e.target.value) || 0;
                            } else {
                              newTiers[idx].percentage_rate = parseFloat(e.target.value) || 0;
                            }
                            setDefForm({ ...defForm, tiers: newTiers });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-paper-2 dark:bg-slate-800 border border-rule dark:border-slate-700 rounded-lg dark:text-white font-mono"
                        />
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          aria-label={t("Remove bracket")}
                          title={t("Remove bracket")}
                          onClick={() => handleRemoveTier(idx)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Tax & GL Accounts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-rule dark:border-slate-700">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="is_taxable"
                    checked={defForm.is_taxable}
                    onChange={e => setDefForm({ ...defForm, is_taxable: e.target.checked })}
                    className="w-4 h-4 rounded text-accent"
                  />
                  <label htmlFor="is_taxable" className="text-xs font-semibold text-ink-2 dark:text-slate-300">
                    {t("Apply Standard 18% VAT / Tax")}</label>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="is_active"
                    checked={defForm.is_active}
                    onChange={e => setDefForm({ ...defForm, is_active: e.target.checked })}
                    className="w-4 h-4 rounded text-accent"
                  />
                  <label htmlFor="is_active" className="text-xs font-semibold text-ink-2 dark:text-slate-300">
                    {t("Active Rule")}</label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                  {t("Fee Income GL Account (Optional)")}</label>
                <select
                  value={defForm.income_gl_account_id}
                  onChange={e => setDefForm({ ...defForm, income_gl_account_id: e.target.value })}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                >
                  <option value="">{t("Default Fee & Charge Income GL")}</option>
                  {glAccounts
                    .filter((g: any) => g.usage_type === 'FEES_CHARGES' || g.account_type_code === 'INCOME')
                    .map((g: any) => (
                      <option key={g.id} value={g.id}>
                        {g.code} - {g.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-rule dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsDefModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 text-sm text-ink-2 dark:text-slate-300 hover:bg-paper-3 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  {t("Cancel")}</button>
                <button
                  type="submit"
                  disabled={createDefMutation.isPending || updateDefMutation.isPending}
                  className="w-full sm:w-auto px-5 py-2 bg-accent hover:bg-accent-hover text-white rounded-xl text-sm font-semibold shadow cursor-pointer"
                >
                  {editingDef ? 'Save Changes' : 'Create Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Request Fee Correction / Refund ── */}
      {isCorrModalOpen && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-paper-2 dark:bg-slate-800 w-full max-w-lg max-h-[90vh] rounded-2xl border border-rule dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-rule dark:border-slate-700 shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-ink dark:text-white">{t("Initiate Fee Correction / Refund")}</h3>
              <button
                type="button"
                aria-label={t("Close modal")}
                onClick={() => setIsCorrModalOpen(false)}
                className="p-1.5 rounded-lg text-muted hover:text-ink dark:hover:text-slate-200 hover:bg-paper-3 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                createCorrMutation.mutate(corrForm);
              }}
              className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0"
            >
              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                  {t("Customer Account *")}</label>
                <select
                  required
                  value={corrForm.account_id}
                  onChange={e => setCorrForm({ ...corrForm, account_id: e.target.value })}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                >
                  <option value="">{t("Select Customer Account...")}</option>
                  {accountsList.map((a: any) => (
                    <option key={a.id} value={a.id}>
                      {a.account_number} ({a.currency_code}{t(") - Bal:")}{Number(a.available_balance).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Original Fee Charged *")}</label>
                  <input
                    type="number"
                    required
                    value={corrForm.original_fee_amount}
                    onChange={e => setCorrForm({ ...corrForm, original_fee_amount: parseFloat(e.target.value) || 0 })}
                    placeholder="e.g. 2500"
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white font-semibold"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                    {t("Corrected Fee (0 for full refund) *")}</label>
                  <input
                    type="number"
                    required
                    value={corrForm.corrected_fee_amount}
                    onChange={e => setCorrForm({ ...corrForm, corrected_fee_amount: parseFloat(e.target.value) || 0 })}
                    placeholder="e.g. 0"
                    className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white font-semibold"
                  />
                </div>
              </div>

              <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="text-amber-800 dark:text-amber-300 font-semibold">{t("Net Refund / Credit Amount:")}</span>
                <span className="text-base font-bold text-amber-900 dark:text-amber-200">
                  <MaskedAmount
                    amount={Math.max(0, corrForm.original_fee_amount - corrForm.corrected_fee_amount)}
                    currency="RWF"
                  />
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                  {t("Reason Code *")}</label>
                <select
                  value={corrForm.reason_code}
                  onChange={e => setCorrForm({ ...corrForm, reason_code: e.target.value })}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                >
                  {REASON_CODES.map(r => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                  {t("Detailed Narrative / Audit Reason *")}</label>
                <textarea
                  required
                  rows={3}
                  value={corrForm.reason_narrative}
                  onChange={e => setCorrForm({ ...corrForm, reason_narrative: e.target.value })}
                  placeholder={t("Explain why this fee was erroneously deducted or why the concession was granted...")}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-4 border-t border-rule dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsCorrModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 text-sm text-ink-2 dark:text-slate-300 hover:bg-paper-3 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  {t("Cancel")}</button>
                <button
                  type="submit"
                  disabled={createCorrMutation.isPending}
                  className="w-full sm:w-auto px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-sm font-semibold shadow cursor-pointer"
                >
                  {createCorrMutation.isPending ? 'Submitting...' : 'Submit to Checker'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Checker Review & Decision ── */}
      {isDecisionModalOpen && selectedCorrection && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-paper-2 dark:bg-slate-800 w-full max-w-lg max-h-[90vh] rounded-2xl border border-rule dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-rule dark:border-slate-700 shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-ink dark:text-white">{t("Review Fee Correction Request")}</h3>
              <button
                type="button"
                aria-label={t("Close modal")}
                onClick={() => setIsDecisionModalOpen(false)}
                className="p-1.5 rounded-lg text-muted hover:text-ink dark:hover:text-slate-200 hover:bg-paper-3 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div className="p-4 bg-paper-3 dark:bg-slate-900/50 rounded-xl border border-rule dark:border-slate-800 space-y-2 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted">{t("Correction Number:")}</span>
                  <span className="font-mono font-bold text-accent dark:text-indigo-400">
                    {selectedCorrection.correction_number}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted">{t("Customer Account:")}</span>
                  <span className="font-semibold text-ink dark:text-white">{selectedCorrection.account_number}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted">{t("Net Refund Amount:")}</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                    +<MaskedAmount amount={selectedCorrection.adjustment_amount} currency={selectedCorrection.currency_code} />
                  </span>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="text-muted">{t("Reason Category:")}</span>
                  <span className="text-ink-2 dark:text-slate-200">{selectedCorrection.reason_code.replace(/_/g, ' ')}</span>
                </div>
                <div className="pt-2 border-t border-rule/60 dark:border-slate-800">
                  <span className="text-muted block mb-1">{t("Maker Narrative:")}</span>
                  <p className="text-ink-2 dark:text-slate-300 italic">{selectedCorrection.reason_narrative}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 dark:text-slate-300 mb-1">
                  {t("Checker Supervisor Notes")}</label>
                <textarea
                  rows={2}
                  value={decisionNotes}
                  onChange={e => setDecisionNotes(e.target.value)}
                  placeholder={t("Optional approval/rejection remarks...")}
                  className="w-full px-3 py-2 bg-paper-3 dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-xl text-sm dark:text-white"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-4 border-t border-rule dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setIsDecisionModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2 text-sm text-ink-2 dark:text-slate-300 hover:bg-paper-3 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                >
                  {t("Cancel")}</button>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      decideMutation.mutate({
                        id: selectedCorrection.id,
                        decision: 'REJECT',
                        notes: decisionNotes
                      })
                    }
                    disabled={decideMutation.isPending}
                    className="w-full sm:w-auto px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-sm font-semibold shadow cursor-pointer"
                  >
                    {t("Reject")}</button>

                  <button
                    type="button"
                    onClick={() =>
                      decideMutation.mutate({
                        id: selectedCorrection.id,
                        decision: 'APPROVE',
                        notes: decisionNotes
                      })
                    }
                    disabled={decideMutation.isPending}
                    className="w-full sm:w-auto px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-semibold shadow cursor-pointer"
                  >
                    {t("Approve & Post Refund")}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default FeesPage;
