export interface LookupValue {
    id: string;
    domain: string;
    code: string;
    name: string;
    description?: string | null;
    sort_order: number;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface SystemModule {
    code: string;
    name: string;
    description: string;
    icon: string;
    category: string;
    route: string;
    is_core: boolean;
}

export interface Institution {
    id: string;
    name: string;
    code?: string | null;
    license_number?: string | null;
    currency_code?: string | null;
    status_code: string;
    status_domain: string;
    logo?: string | null;
    address?: string | null;
    subscribed_modules?: string[];
    created_at: string;
    updated_at: string;
    is_licensed?: boolean;
    license_status_code?: string;
    license_status_label?: string;
}

export interface InstitutionSetting {
    id: string;
    institution_id: string;
    settings_key: string;
    settings_value?: string | null;
    created_at: string;
    updated_at: string;
}

export interface Department {
    id: string;
    institution_id: string;
    name: string;
    parent_department_id?: string | null;
    token_expiry_minutes?: number;
    created_at: string;
    updated_at: string;
}

export interface Branch {
    id: string;
    institution_id: string;
    name: string;
    code: string;
    opened_date?: string | null;
    status_code: string;
    status_domain: string;
    is_open: boolean;
    created_at: string;
    updated_at: string;
}

export interface TellerVault {
    id: string;
    institution_id: string;
    branch_id: string;
    code: string;
    name: string;
    currency_code: string;
    balance: string | number;
    min_balance: string | number;
    max_balance?: string | number | null;
    gl_account_id?: string | null;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface TellerDrawer {
    id: string;
    institution_id: string;
    branch_id: string;
    vault_id?: string | null;
    code: string;
    name: string;
    currency_code: string;
    balance: string | number;
    min_balance: string | number;
    max_balance?: string | number | null;
    has_pin?: boolean;
    is_pin_required?: boolean;
    assigned_user_id?: string | null;
    gl_account_id?: string | null;
    status?: "OPEN" | "CLOSED" | string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface MyTillInfo {
    has_till: boolean;
    drawer_id?: string | null;
    drawer_code?: string | null;
    drawer_name?: string | null;
    currency_code?: string | null;
    balance: number | string;
    min_balance: number | string;
    max_balance?: number | string | null;
    has_pin?: boolean;
    is_pin_required?: boolean;
    drawer_status: "OPEN" | "CLOSED" | string;
    has_active_session: boolean;
    active_session_id?: string | null;
    active_session_number?: string | null;
    session_status?: string | null;
    opening_balance: number | string;
    total_cash_in: number | string;
    total_cash_out: number | string;
    transaction_count: number;
}

export interface CashDenomination {
    id: string;
    currency_code: string;
    denomination: string | number;
    label?: string | null;
    denom_type: "NOTE" | "COIN" | string;
    sort_order: number;
    is_active: boolean;
    created_at?: string;
}

export interface TellerSession {
    id: string;
    drawer_id: string;
    teller_user_id: string;
    branch_id: string;
    session_number: string;
    currency_code: string;
    opening_balance: string | number;
    closing_balance?: string | number | null;
    total_cash_in: string | number;
    total_cash_out: string | number;
    transaction_count: number;
    counted_balance?: string | number | null;
    overage_shortage?: string | number | null;
    status: "OPEN" | "BALANCED" | "DISCREPANCY" | "CLOSED" | "SUPERVISOR_REVIEWED" | "PENDING_OPEN" | "PENDING_CLOSE" | "REJECTED_OPEN" | "REJECTED_CLOSE" | string;
    opened_at?: string | null;
    closed_at?: string | null;
    balanced_at?: string | null;
    opened_by?: string | null;
    closed_by?: string | null;
    approved_by?: string | null;
    approved_at?: string | null;
    reviewed_by?: string | null;
    reviewed_at?: string | null;
    rejection_reason?: string | null;
    notes?: string | null;
}

export interface TellerTransaction {
    id: string;
    session_id: string;
    drawer_id: string;
    reference_number: string;
    transaction_type: "DEPOSIT" | "WITHDRAWAL" | "CASH_EXCHANGE" | "VAULT_IN" | "VAULT_OUT" | "LOAN_REPAYMENT" | "LOAN_DISBURSEMENT" | "FEE_COLLECTION" | "MISCELLANEOUS" | string;
    direction: "IN" | "OUT";
    amount: string | number;
    currency_code: string;
    fee_amount?: string | number | null;
    fx_rate?: string | number | null;
    fx_amount?: string | number | null;
    fx_currency_code?: string | null;
    account_id?: string | null;
    client_id?: string | null;
    transaction_id?: string | null;
    description?: string | null;
    status: "PENDING" | "COMPLETED" | "REVERSED" | "CANCELLED" | string;
    reversal_of?: string | null;
    reversed_at?: string | null;
    posted_at: string;
    created_at?: string;
    drawer_name?: string | null;
    drawer_code?: string | null;
    teller_user_id?: string | null;
    teller_name?: string | null;
    reversal_requested_by?: string | null;
    reversal_requested_at?: string | null;
    reversal_reason?: string | null;
    reversal_status?: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | string | null;
    reversal_cash_returned_amount?: string | number | null;
    reversal_cash_return_confirmed?: boolean;
    reversal_supervisor_id?: string | null;
    reversal_supervisor_notes?: string | null;
    denominations?: Record<string, number> | null;
}

export interface TellerDenominationCount {
    id: string;
    session_id: string;
    denomination_id: string;
    count_type: "OPENING" | "CLOSING" | "INTERIM" | string;
    quantity: number;
    total_amount: string | number;
    counted_at: string;
    counted_by?: string | null;
}

export interface VaultTransfer {
    id: string;
    vault_id: string;
    drawer_id: string;
    session_id?: string | null;
    transfer_number: string;
    direction: "VAULT_TO_DRAWER" | "DRAWER_TO_VAULT" | string;
    amount: string | number;
    currency_code: string;
    reason?: string | null;
    status: "REQUESTED" | "PENDING" | "APPROVED" | "REJECTED" | "EXECUTED" | "COMPLETED" | "REVERSED" | "CANCELLED" | string;
    requested_by?: string | null;
    requested_at?: string | null;
    approved_by?: string | null;
    approved_at?: string | null;
    rejection_reason?: string | null;
    authorized_by?: string | null;
    executed_by?: string | null;
    denominations?: Record<string, number> | null;
    transferred_at?: string | null;
    created_at?: string;
}

export interface Employee {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    department_id?: string | null;
    employee_number: string;
    f_name: string;
    l_name?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    hire_date?: string | null;
    job_title?: string | null;
    national_identity?: string | null;
    status_code: string;
    status_domain: string;
    created_at: string;
    updated_at: string;
}

export interface User {
    id: string;
    employee_id: string;
    username: string;
    email?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    is_active: boolean;
    is_admin?: boolean;
    last_login_at?: string | null;
    created_at: string;
    updated_at: string;
}

export interface Role {
    id: string;
    institution_id: string;
    name: string;
    description?: string | null;
    created_at: string;
}

export interface Currency {
    id: string;
    code: string;
    name: string;
    symbol?: string | null;
    decimal_places: number;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface CurrencyDenomination {
    id: string;
    currency_code: string;
    denomination_value: string;
    type_code: string;
    type_domain: string;
    created_at: string;
    updated_at: string;
}

export interface CurrencyRate {
    id: string;
    base_currency_code: string;
    target_currency_code: string;
    rate: string;
    effective_date?: string | null;
    created_at: string;
    updated_at: string;
}

export interface ExchangeRateHistory {
    id: string;
    currency_rate_id: string;
    rate: string;
    recorded_at: string;
}

export interface CurrencyConvertResponse {
    from_currency: string;
    to_currency: string;
    amount: string;
    rate: string;
    converted_amount: string;
    effective_date: string;
}

export interface ClientAddress {
    id: string;
    client_id: string;
    address_type_code: string;
    address_type_domain?: string;
    line1?: string | null;
    line2?: string | null;
    province?: string | null;
    district?: string | null;
    sector?: string | null;
    cell?: string | null;
    village?: string | null;
    postal_code?: string | null;
    country_code?: string | null;
    is_primary: boolean;
    created_at: string;
    updated_at: string;
}

export interface ClientContact {
    id: string;
    client_id: string;
    contact_type_code: string;
    contact_type_domain?: string;
    value: string;
    is_primary: boolean;
    is_verified: boolean;
    verified_at?: string | null;
    created_at: string;
    updated_at: string;
}

export interface ClientIdentification {
    id: string;
    client_id: string;
    id_type_code: string;
    id_type_domain?: string;
    id_number: string;
    issuing_country?: string | null;
    issue_date?: string | null;
    expiry_date?: string | null;
    is_verified: boolean;
    created_at: string;
    updated_at: string;
}

export interface ClientNextOfKin {
    id: string;
    client_id: string;
    f_name: string;
    l_name?: string | null;
    relationship_code: string;
    relationship_domain?: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    is_primary: boolean;
    created_at: string;
    updated_at: string;
}

export interface ClientEmployment {
    id: string;
    client_id: string;
    employer_name: string;
    job_title?: string | null;
    occupation_code?: string | null;
    economic_sector_code?: string | null;
    income_frequency_code?: string | null;
    monthly_income?: string | number | null;
    annual_income?: string | number | null;
    employer_address?: string | null;
    employer_phone?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    is_current: boolean;
    created_at: string;
    updated_at: string;
}

export interface ClientConsent {
    id: string;
    client_id: string;
    consent_type_code: string;
    consent_type_domain?: string;
    granted_at?: string | null;
    revoked_at?: string | null;
    notes?: string | null;
    created_at: string;
}

export interface ClientNote {
    id: string;
    client_id: string;
    author_id?: string | null;
    note: string;
    is_pinned: boolean;
    created_at: string;
    updated_at: string;
}

export interface Client {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    client_number: string;
    client_type_code: string;
    salutation_code?: string | null;
    f_name: string;
    l_name?: string | null;
    middle_name?: string | null;
    date_of_birth?: string | null;
    place_of_birth?: string | null;
    gender_code?: string | null;
    marital_status_code?: string | null;
    legal_status_code?: string | null;
    economic_sector_code?: string | null;
    occupation_code?: string | null;
    income_frequency_code?: string | null;
    status_code: string;
    kyc_status_code: string;
    fatca_status_code?: string | null;
    national_identity?: string | null;
    tax_identification_no?: string | null;
    registration_number?: string | null;
    email?: string | null;
    phone?: string | null;
    is_mobile_app_enabled?: boolean;
    photo_url?: string | null;
    signature_url?: string | null;
    logo_url?: string | null;
    signature_verified?: boolean;
    signature_date?: string | null;
    onboarded_at?: string | null;
    closed_at?: string | null;
    created_at: string;
    updated_at: string;
}

export interface ClientDocumentRecord {
    id: string;
    client_id: string;
    title: string;
    type_code: string;
    file_name: string;
    file_url: string;
    file_size_bytes?: number | null;
    mime_type?: string | null;
    is_verified: boolean;
    verified_by?: string | null;
    verified_at?: string | null;
    uploaded_at: string;
    created_at: string;
    updated_at: string;
}

export interface ClientDetail extends Client {
    addresses: ClientAddress[];
    contacts: ClientContact[];
    identifications: ClientIdentification[];
    next_of_kin: ClientNextOfKin[];
    employment: ClientEmployment[];
    consents: ClientConsent[];
    notes: ClientNote[];
    documents?: ClientDocumentRecord[];
}

// ============================================================
// ACCOUNTS MODULE TYPES
// ============================================================

export interface AccountProduct {
    id: string;
    institution_id: string;
    account_type_code: string;
    account_type_domain?: string;
    gl_account_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    currency_code?: string | null;
    interest_rate: number | string;
    minimum_balance: number | string;
    overdraft_allowed: boolean;
    overdraft_limit: number | string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
    gl_account?: ChartOfAccount | null;
}

export interface AccountBalance {
    id: string;
    account_id: string;
    ledger_balance: number | string;
    available_balance: number | string;
    blocked_amount: number | string;
    as_of: string;
    updated_at?: string;
}

export interface AccountBalanceHistory {
    id: string;
    account_id: string;
    balance: number | string;
    transaction_id?: string | null;
    recorded_at: string;
}

export interface AccountHolder {
    id: string;
    account_id: string;
    client_id: string;
    holder_role_code: string;
    holder_role_domain?: string;
    added_at: string;
    removed_at?: string | null;
    client?: Client | null;
}

export interface AccountSignatory {
    id: string;
    account_id: string;
    client_id: string;
    signing_order: number;
    added_at: string;
    client?: Client | null;
}

export interface AccountLimit {
    id: string;
    account_id: string;
    limit_type_code: string;
    limit_type_domain?: string;
    period_code: string;
    period_domain?: string;
    limit_amount: number | string;
    currency_code?: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface AccountFreeze {
    id: string;
    account_id: string;
    reason: string;
    frozen_by?: string | null;
    frozen_at: string;
    released_by?: string | null;
    released_at?: string | null;
}

export interface AccountBlock {
    id: string;
    account_id: string;
    amount: number | string;
    reason: string;
    blocked_by?: string | null;
    blocked_at: string;
    released_by?: string | null;
    released_at?: string | null;
}

export interface AccountClosure {
    id: string;
    account_id: string;
    requested_by?: string | null;
    reason: string;
    requested_at: string;
    approved_by?: string | null;
    approved_at?: string | null;
    closed_at?: string | null;
}

export interface Account {
    id: string;
    client_id?: string | null;
    institution_id: string;
    branch_id?: string | null;
    account_number: string;
    account_type_code: string;
    account_type_domain?: string;
    account_product_id?: string | null;
    gl_account_id?: string | null;
    currency_code: string;
    status_code: string;
    status_domain?: string;
    opened_date?: string | null;
    closed_date?: string | null;
    opened_by?: string | null;
    closed_by?: string | null;
    notes?: string | null;
    created_at: string;
    updated_at: string;
    balance?: AccountBalance | null;
    holders?: AccountHolder[];
    product?: AccountProduct | null;
    gl_account?: ChartOfAccount | null;
    interest_summary?: AccountInterestSummary | null;
}

export interface AccountInterestAccrualItem {
    id?: string | null;
    accrual_date: string;
    opening_balance: number;
    interest_rate: number;
    accrued_amount: number;
    status_code: string;
    posted_at?: string | null;
}

export interface AccountInterestSummary {
    account_id: string;
    account_number: string;
    account_type_code: string;
    currency_code: string;
    annual_interest_rate: number;
    ledger_balance: number;
    available_balance: number;
    daily_accrual_rate: number;
    projected_monthly_interest: number;
    projected_annual_interest: number;
    accrued_interest_to_date: number;
    accrual_basis: string;
    capitalization_frequency: string;
    days_accrued_in_month: number;
    unposted_accruals_count: number;
    recent_accruals: AccountInterestAccrualItem[];
}

export interface AccountDetail extends Account {
    holders: AccountHolder[];
    signatories: AccountSignatory[];
    limits: AccountLimit[];
    freezes: AccountFreeze[];
    blocks: AccountBlock[];
    closure?: AccountClosure | null;
    gl_account?: ChartOfAccount | null;
    interest_summary?: AccountInterestSummary | null;
}

export interface AccountOpenPayload {
    institution_id: string;
    branch_id?: string | null;
    account_type_code: string;
    account_product_id?: string | null;
    gl_account_id?: string | null;
    currency_code: string;
    primary_client_id: string;
    account_number?: string;
    initial_deposit?: number | string;
    source_account_id?: string | null;
    funding_method?: "CASH" | "TRANSFER" | string;
    drawer_id?: string | null;
    denominations?: Record<string, number> | null;
    opened_date?: string;
    notes?: string;
}


// ============================================================
// SAVINGS & DEPOSITS MODULE TYPES
// ============================================================

export interface DepositTerm {
    id: string;
    deposit_product_id: string;
    term_months: number;
    interest_rate: number | string;
    minimum_amount?: number | string | null;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface SavingsInterestRateTier {
    id: string;
    deposit_product_id: string;
    tier_min_balance: number | string;
    tier_max_balance?: number | string | null;
    rate: number | string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface DepositProduct {
    id: string;
    institution_id: string;
    code: string;
    name: string;
    description?: string | null;
    product_type_code: string;
    product_type_domain?: string;
    currency_code: string;
    interest_rate: number | string;
    interest_method_code: string;
    compounding_frequency_code: string;
    minimum_balance: number | string;
    minimum_opening_amount: number | string;
    maximum_balance?: number | string | null;
    default_term_months?: number | null;
    min_term_months?: number | null;
    max_term_months?: number | null;
    early_withdrawal_allowed: boolean;
    early_withdrawal_penalty_rate?: number | string | null;
    dormancy_days: number;
    auto_renew: boolean;
    gl_liability_account_id?: string | null;
    is_active: boolean;
    terms?: DepositTerm[];
    interest_tiers?: SavingsInterestRateTier[];
    created_at: string;
    updated_at: string;
}

export interface FixedDeposit {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    account_id: string;
    source_account_id?: string | null;
    deposit_product_id: string;
    certificate_number: string;
    currency_code: string;
    principal_amount: number | string;
    interest_rate: number | string;
    term_months: number;
    start_date: string;
    maturity_date: string;
    maturity_instruction_code: string;
    maturity_instruction_domain?: string;
    status_code: string;
    status_domain?: string;
    accrued_interest: number | string;
    paid_interest: number | string;
    premature_withdrawal_penalty: number | string;
    closed_at?: string | null;
    closed_by?: string | null;
    rolled_over_from_id?: string | null;
    auto_renew: boolean;
    created_at: string;
    updated_at: string;
    client?: Client | null;
    account?: Account | null;
    product?: DepositProduct | null;
}

export interface FixedDepositBookingPayload {
    institution_id: string;
    branch_id?: string | null;
    client_id: string;
    source_account_id?: string | null;
    deposit_product_id: string;
    principal_amount: number | string;
    term_months: number;
    interest_rate?: number | string;
    start_date?: string;
    maturity_instruction_code?: string;
    auto_renew?: boolean;
}

export interface FixedDepositWithdrawPayload {
    payout_account_id: string;
    penalty_rate_override?: number | string;
    notes?: string;
}

export interface FixedDepositRolloverPayload {
    new_term_months?: number;
    new_interest_rate?: number | string;
    add_accrued_interest?: boolean;
    auto_renew?: boolean;
}

export interface FixedDepositInterestRecord {
    id: string;
    fixed_deposit_id: string;
    accrual_date: string;
    rate: number | string;
    principal_base: number | string;
    accrued_amount: number | string;
    cumulative_amount: number | string;
    is_posted: boolean;
    created_at: string;
}

export interface DepositWithdrawalRecord {
    id: string;
    fixed_deposit_id?: string | null;
    account_id: string;
    transaction_id?: string | null;
    withdrawal_type_code: string;
    withdrawal_type_domain?: string;
    principal_amount: number | string;
    interest_amount: number | string;
    penalty_amount: number | string;
    net_amount?: number | string | null;
    currency_code: string;
    withdrawn_at: string;
    notes?: string | null;
}

// ============================================================
// GENERAL LEDGER & COA MODULE TYPES
// ============================================================

export interface ChartOfAccount {
    id: string;
    institution_id: string;
    parent_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    account_category_code: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE" | string;
    account_category_domain: string;
    account_type_code: string;
    account_type_domain: string;
    normal_balance_code: "DEBIT" | "CREDIT" | string;
    normal_balance_domain: string;
    usage_type?: string;
    usage_domain?: string;
    currency_code?: string | null;
    balance?: number | string;
    is_postable: boolean;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export interface ChartOfAccountCreatePayload {
    institution_id: string;
    parent_id?: string | null;
    code: string;
    name: string;
    description?: string | null;
    account_category_code: string;
    account_type_code: string;
    normal_balance_code: string;
    usage_type?: string;
    currency_code?: string | null;
    is_postable?: boolean;
    is_active?: boolean;
}

export interface ChartOfAccountUpdatePayload {
    code?: string;
    name?: string;
    description?: string | null;
    account_category_code?: string;
    account_type_code?: string;
    normal_balance_code?: string;
    currency_code?: string | null;
    parent_id?: string | null;
    usage_type?: string;
    is_postable?: boolean;
    is_active?: boolean;
}

export interface AccountingPeriod {
    id: string;
    institution_id: string;
    name: string;
    period_start: string;
    period_end: string;
    status_code: "OPEN" | "CLOSING" | "CLOSED" | "LOCKED" | "FUTURE" | string;
    status_domain: string;
    opened_at?: string | null;
    closed_at?: string | null;
    created_at: string;
    updated_at: string;
}

export interface AccountingPeriodCreatePayload {
    institution_id: string;
    name: string;
    period_start: string;
    period_end: string;
    status_code?: string;
}

export interface JournalEntryLineCreatePayload {
    gl_account_id: string;
    debit_amount: number | string;
    credit_amount: number | string;
    narrative?: string | null;
    cost_center?: string | null;
}

export interface JournalEntryLine {
    id: string;
    journal_entry_id: string;
    gl_account_id: string;
    line_number: number;
    debit_amount: number | string;
    credit_amount: number | string;
    signed_amount?: number | string | null;
    narrative?: string | null;
    cost_center?: string | null;
    created_at: string;
}

export interface JournalEntry {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    transaction_id?: string | null;
    entry_number: string;
    entry_date: string;
    description?: string | null;
    status_code: "DRAFT" | "PENDING" | "APPROVED" | "POSTED" | "REVERSED" | "REJECTED" | string;
    status_domain: string;
    currency_code: string;
    posted_at?: string | null;
    posted_by?: string | null;
    reversal_of?: string | null;
    is_reversal: boolean;
    created_by?: string | null;
    created_at: string;
    updated_at: string;
    lines: JournalEntryLine[];
}

export interface JournalEntryCreatePayload {
    institution_id: string;
    branch_id?: string | null;
    transaction_id?: string | null;
    entry_date?: string;
    description?: string | null;
    currency_code: string;
    created_by?: string | null;
    auto_post?: boolean;
    lines: JournalEntryLineCreatePayload[];
}

export interface TrialBalanceItem {
    gl_account_id: string;
    code: string;
    name: string;
    category: string;
    normal_balance: string;
    debit_balance: number | string;
    credit_balance: number | string;
    net_balance: number | string;
}

export interface TrialBalanceReport {
    institution_id: string;
    period_id?: string | null;
    as_of_date: string;
    total_debit: number | string;
    total_credit: number | string;
    is_balanced: boolean;
    items: TrialBalanceItem[];
}

export interface GeneralLedgerDetail {
    id: string;
    gl_account_id: string;
    account_code: string;
    account_name: string;
    journal_entry_id: string;
    entry_number: string;
    posted_at: string;
    entry_date: string;
    debit_amount: number | string;
    credit_amount: number | string;
    signed_amount: number | string;
    currency_code: string;
    narrative?: string | null;
}

export interface GLSummary {
    institution_id: string;
    total_assets: number | string;
    total_liabilities: number | string;
    total_equity: number | string;
    total_revenue: number | string;
    total_expense: number | string;
    net_income: number | string;
    gl_accounts_count: number;
    journal_entries_count: number;
    active_period_name?: string | null;
    is_in_balance: boolean;
}

// ============================================================
// RBAC & DEPARTMENT PERMISSION MODULE TYPES
// ============================================================

export interface Department {
    id: string;
    institution_id: string;
    name: string;
    parent_department_id?: string | null;
    token_expiry_minutes?: number;
    created_at?: string;
    updated_at?: string;
}

export interface Employee {
    id: string;
    institution_id: string;
    branch_id?: string | null;
    department_id?: string | null;
    employee_number: string;
    f_name: string;
    l_name?: string | null;
    job_title?: string | null;
    national_identity?: string | null;
    status_code: string;
    created_at?: string;
    user?: User | null;
}

export interface Permission {
    id: string;
    code: string;
    name: string;
    module: string;
    resource?: string | null;
    action?: string | null;
}

export interface DepartmentSummary {
    id: string;
    institution_id: string;
    name: string;
    parent_department_id?: string | null;
    token_expiry_minutes?: number;
    permission_count: number;
    employee_count: number;
    created_at?: string;
}

export interface DepartmentDetail {
    id: string;
    institution_id: string;
    name: string;
    parent_department_id?: string | null;
    token_expiry_minutes?: number;
    permission_count: number;
    permissions: Permission[];
    created_at?: string;
}

export interface UserEffectivePermissions {
    user_id: string;
    username: string;
    employee_id?: string | null;
    employee_name?: string | null;
    department_id?: string | null;
    department_name?: string | null;
    department_permissions_count: number;
    direct_role_permissions_count: number;
    total_effective_permissions: number;
    permissions: Permission[];
    permission_codes: string[];
}

export interface PermissionCheckResult {
    user_id: string;
    permission_code: string;
    has_permission: boolean;
    via_department?: string | null;
    via_roles: string[];
}

export interface PermissionGrantResult {
    granted: number;
    already_had: number;
    not_found_codes?: string[];
}

export interface PermissionRevokeResult {
    revoked: number;
    not_had: number;
}

export interface UserGLAccountItem {
    id: string;
    gl_account_id: string;
    code: string;
    name: string;
    category_code?: string | null;
    usage_type?: string | null;
    currency_code?: string | null;
    account_role: string;
    is_default: boolean;
}

export interface StaffUserDetail {
    id: string; // User ID
    employee_id: string;
    username: string;
    email?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    is_active: boolean;
    is_admin?: boolean;
    last_login_at?: string | null;
    created_at: string;
    f_name: string;
    l_name?: string | null;
    full_name: string;
    employee_number: string;
    job_title?: string | null;
    national_identity?: string | null;
    institution_id: string;
    branch_id?: string | null;
    branch_name?: string | null;
    department_id?: string | null;
    department_name?: string | null;
    roles: string[];

    // Financial Operations & Chart of Accounts
    gl_account_id?: string | null;
    gl_account_code?: string | null;
    gl_account_name?: string | null;
    gl_account_category?: string | null;
    gl_account_usage_type?: string | null;
    gl_accounts?: UserGLAccountItem[];
}

export interface StaffUserOnboardPayload {
    institution_id: string;
    branch_id?: string | null;
    department_id?: string | null;
    employee_number?: string | null;
    f_name: string;
    l_name?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    job_title?: string | null;
    national_identity?: string | null;
    username?: string | null;
    email: string;
    password?: string | null;
    is_active?: boolean;
    is_admin?: boolean;
    role_ids?: string[];

    // Financial Operations & Chart of Accounts
    gl_account_id?: string | null;
    gl_account_ids?: string[];
}

export interface StaffUserUpdatePayload {
    f_name?: string | null;
    l_name?: string | null;
    profile_image?: string | null;
    physical_address?: string | null;
    job_title?: string | null;
    department_id?: string | null;
    branch_id?: string | null;
    email?: string | null;
    password?: string | null;
    is_active?: boolean | null;
    is_admin?: boolean | null;
    role_ids?: string[] | null;

    // Financial Operations & Chart of Accounts
    gl_account_id?: string | null;
    gl_account_ids?: string[];
}


