/**
 * DOEZ Core Banking System - Canonical Lookup Codes & Descriptions
 * Sourced 1:1 from database_schemas/csv/
 */

export interface LookupOption {
    code: string;
    label: string;
    description: string;
}

// database_schemas/csv/salutations.csv
export const SALUTATION_OPTIONS: LookupOption[] = [
    { code: "MR", label: "MR - Mister", description: "Mister" },
    { code: "MRS", label: "MRS - Mrs", description: "Mrs" },
    { code: "MS", label: "MS - Miss/Mrs", description: "Miss/Mrs" },
    { code: "MISS", label: "MISS - Miss", description: "Miss" },
    { code: "CORP", label: "CORP - Company", description: "Company" },
    { code: "J", label: "J - Joint/Group Acc", description: "Joint/Group Acc" },
];

// database_schemas/csv/marital_status.csv
export const MARITAL_STATUS_OPTIONS: LookupOption[] = [
    { code: "006", label: "006 - Single", description: "Single" },
    { code: "001", label: "001 - Married", description: "Married" },
    { code: "005", label: "005 - Divorced", description: "Divorced" },
    { code: "003", label: "003 - Widowed", description: "Widowed" },
    { code: "004", label: "004 - Separated", description: "Separated" },
    { code: "NA", label: "NA - Not Applicable (Corporates)", description: "Not Applicable (For Corporates)" },
];

// database_schemas/db_load_lookups.sql (GENDER)
export const GENDER_OPTIONS: LookupOption[] = [
    { code: "M", label: "M - Male", description: "Male" },
    { code: "F", label: "F - Female", description: "Female" },
    { code: "O", label: "O - Other", description: "Other" },
    { code: "NA", label: "NA - Not Applicable (Corporate)", description: "Not Applicable (Corporate)" },
];

// database_schemas/db_load_lookups.sql (FATCA_STATUS)
export const FATCA_STATUS_OPTIONS: LookupOption[] = [
    { code: "NON_US", label: "NON_US - Non-US Person", description: "Non-US Person" },
    { code: "US_PERSON", label: "US_PERSON - US Person / Green Card Holder", description: "US Person" },
    { code: "RECALCITRANT", label: "RECALCITRANT - Recalcitrant Account Holder", description: "Recalcitrant" },
    { code: "PENDING", label: "PENDING - Pending Self-Certification", description: "Pending Self-Certification" },
    { code: "NOT_APPLICABLE", label: "NOT_APPLICABLE - Not Applicable", description: "Not Applicable" },
];

// database_schemas/db_load_lookups.sql (CLIENT_TYPE)
export const CLIENT_TYPE_OPTIONS: LookupOption[] = [
    { code: "IND", label: "IND - Individual", description: "Individual" },
    { code: "CORP", label: "CORP - Corporate", description: "Corporate" },
    { code: "GOV", label: "GOV - Government", description: "Government" },
    { code: "NGO", label: "NGO - Non-Government Organisation", description: "Non-Government Organisation" },
    { code: "GRP", label: "GRP - Group / Joint", description: "Group / Joint" },
];

// database_schemas/csv/Account_Status.csv & CBS Client Status
export const CLIENT_STATUS_OPTIONS: LookupOption[] = [
    { code: "0", label: "0 - Active", description: "Active" },
    { code: "1", label: "1 - Inactive", description: "Inactive" },
    { code: "2", label: "2 - Closed", description: "Closed" },
    { code: "3", label: "3 - Dormant", description: "Dormant" },
    { code: "9", label: "9 - Blacklisted", description: "Blacklisted" },
    { code: "PENDING_APPROVAL", label: "PENDING_APPROVAL - Pending Approval", description: "Pending Approval" },
    { code: "REJECTED", label: "REJECTED - Rejected", description: "Rejected" },
];

// database_schemas/db_load_lookups.sql (KYC_STATUS)
export const KYC_STATUS_OPTIONS: LookupOption[] = [
    { code: "PENDING", label: "PENDING - Pending Verification", description: "Pending" },
    { code: "VERIFIED", label: "VERIFIED - Verified / Compliant", description: "Verified" },
    { code: "REJECTED", label: "REJECTED - Rejected / Non-Compliant", description: "Rejected" },
    { code: "EXPIRED", label: "EXPIRED - KYC Expired", description: "Expired" },
];

// database_schemas/csv/legal_status.csv
export const LEGAL_STATUS_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Sole Trader", description: "Sole Trader" },
    { code: "2", label: "2 - Partnership", description: "Partnership" },
    { code: "3", label: "3 - Private Company", description: "Private Company" },
    { code: "4", label: "4 - Public Company", description: "Public Company" },
    { code: "5", label: "5 - Trustee", description: "Trustee" },
    { code: "6", label: "6 - Co operatives", description: "Co operatives" },
    { code: "7", label: "7 - Non-Profit Organization", description: "Non-Profit Organization" },
];

// database_schemas/csv/economic_sector.csv
export const ECONOMIC_SECTOR_OPTIONS: LookupOption[] = [
    { code: "A", label: "A - Agriculture, Forestry And Fishing", description: "Agriculture, Forestry And Fishing" },
    { code: "B", label: "B - Mining And Quarrying", description: "Mining And Quarrying" },
    { code: "C", label: "C - Manufacturing", description: "Manufacturing" },
    { code: "D", label: "D - Electricity, Gas, Steam & Air Conditioning", description: "Electricity, Gas, Steam And Air Conditioning Supply" },
    { code: "E", label: "E - Water Supply, Sewerage & Waste Management", description: "Water Supply; Sewerage, Waste Management And Remediation Activities" },
    { code: "F", label: "F - Construction", description: "Construction" },
    { code: "G", label: "G - Wholesale & Retail Trade; Motor Repair", description: "Wholesale And Retail Trade; Repair Of Motor Vehicles And Motorcycles" },
    { code: "H", label: "H - Transportation And Storage", description: "Transportation And Storage" },
    { code: "I", label: "I - Accommodation & Food Service Activities", description: "Accommodation And Food Service Activities" },
    { code: "J", label: "J - Information And Communication", description: "Information And Communication" },
    { code: "K", label: "K - Financial And Insurance Activities", description: "Financial And Insurance Activities" },
    { code: "L", label: "L - Real Estate Activities", description: "Real Estate Activities" },
    { code: "M", label: "M - Professional, Scientific & Technical", description: "Professional, Scientific And Technical Activities" },
    { code: "N", label: "N - Administrative & Support Service Activities", description: "Administrative And Support Service Activities" },
    { code: "O", label: "O - Public Administration & Defence", description: "Public Administration And Defence; Compulsory Social Security" },
    { code: "P", label: "P - Education", description: "Education" },
    { code: "Q", label: "Q - Human Health & Social Work Activities", description: "Human Health And Social Work Activities" },
    { code: "R", label: "R - Arts, Entertainment And Recreation", description: "Arts, Entertainment And Recreation" },
    { code: "S", label: "S - Other Service Activities", description: "Other Service Activities" },
    { code: "T", label: "T - Activities Of Households As Employers", description: "Activities Of Households As Employers" },
    { code: "U", label: "U - Extraterritorial Organizations & Bodies", description: "Activities Of Extraterritorial Organizations And Bodies" },
];

// database_schemas/csv/income_frequence.csv
export const INCOME_FREQUENCY_OPTIONS: LookupOption[] = [
    { code: "M", label: "M - Monthly", description: "Monthly" },
    { code: "D", label: "D - Daily", description: "Daily" },
    { code: "W", label: "W - Weekly", description: "Weekly" },
    { code: "Q", label: "Q - Quarterly", description: "Quarterly" },
    { code: "A", label: "A - Annual", description: "Annual" },
    { code: "NA", label: "NA - Not Applicable", description: "Not Applicable" },
];

// database_schemas/csv/id_type.csv
export const ID_TYPE_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Driving License", description: "Driving_License" },
    { code: "2", label: "2 - National ID (Mandatory for Rwandan Nationals)", description: "National_ID" },
    { code: "3", label: "3 - Refugee ID", description: "Refugee ID" },
    { code: "4", label: "4 - Passport", description: "Passport" },
    { code: "5", label: "5 - Foreigner's ID", description: "Foreigner's ID" },
    { code: "6", label: "6 - Registration Number (Companies/Organizations)", description: "Registration Number" },
    { code: "7", label: "7 - Government Institutions (BNR, RDB, etc.)", description: "Government Institutions" },
    { code: "8", label: "8 - Birth Certificate / Child ID (< 16 yrs)", description: "Birth certificate for Minors" },
    { code: "9", label: "9 - Groups/Clubs/Associations", description: "Groups/Clubs/Associations" },
];

// database_schemas/csv/Account_Status.csv
export const ACCOUNT_STATUS_OPTIONS: LookupOption[] = [
    { code: "0", label: "0 - Active", description: "Active" },
    { code: "1", label: "1 - Inactive", description: "Inactive" },
    { code: "2", label: "2 - Closed", description: "Closed" },
    { code: "3", label: "3 - Dormant", description: "Dormant" },
    { code: "4", label: "4 - Expired", description: "Expired" },
    { code: "5", label: "5 - Matured", description: "Matured" },
    { code: "9", label: "9 - Deleted", description: "Deleted" },
];

// database_schemas/csv/Branch_Category.csv
export const BRANCH_CATEGORY_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Non-Automated Branch", description: "Non-Automated Branch" },
    { code: "2", label: "2 - Automated Branch", description: "Automated Branch" },
];

// database_schemas/csv/Branch_Category_2.csv
export const BRANCH_CATEGORY_2_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Offers Services", description: "Offers Services" },
    { code: "2", label: "2 - Doesn't offer services (Administrative Branch)", description: "Doesn't offer services(administrative branch)" },
];

// database_schemas/csv/Sub_Branch_Flag.csv
export const SUB_BRANCH_FLAG_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Main Branch (Head-Office)", description: "Main Branch (Head-Office)" },
    { code: "2", label: "2 - Branch", description: "Branch" },
    { code: "3", label: "3 - Sub Branch / Outlet / Counter", description: "Sub Branch/Outlet/Counter" },
];

// database_schemas/csv/Province_List.csv
export const PROVINCE_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - City Of Kigali", description: "City Of Kigali" },
    { code: "2", label: "2 - Northern Province", description: "Northern Province" },
    { code: "3", label: "3 - Eastern Province", description: "Eastern Province" },
    { code: "4", label: "4 - Western Province", description: "Western Province" },
    { code: "5", label: "5 - Southern Province", description: "Southern Province" },
];

// database_schemas/csv/District_Code.csv
export const DISTRICT_OPTIONS: LookupOption[] = [
    { code: "0101", label: "0101 - Nyarugenge", description: "Nyarugenge" },
    { code: "0102", label: "0102 - Gasabo", description: "Gasabo" },
    { code: "0103", label: "0103 - Kicukiro", description: "Kicukiro" },
    { code: "0201", label: "0201 - Nyanza", description: "Nyanza" },
    { code: "0202", label: "0202 - Gisagara", description: "Gisagara" },
    { code: "0203", label: "0203 - Nyaruguru", description: "Nyaruguru" },
    { code: "0204", label: "0204 - Huye", description: "Huye" },
    { code: "0205", label: "0205 - Nyamagabe", description: "Nyamagabe" },
    { code: "0206", label: "0206 - Ruhango", description: "Ruhango" },
    { code: "0207", label: "0207 - Muhanga", description: "Muhanga" },
    { code: "0208", label: "0208 - Kamonyi", description: "Kamonyi" },
    { code: "0301", label: "0301 - Karongi", description: "Karongi" },
    { code: "0302", label: "0302 - Rutsiro", description: "Rutsiro" },
    { code: "0303", label: "0303 - Rubavu", description: "Rubavu" },
    { code: "0304", label: "0304 - Nyabihu", description: "Nyabihu" },
    { code: "0305", label: "0305 - Ngororero", description: "Ngororero" },
    { code: "0306", label: "0306 - Rusizi", description: "Rusizi" },
    { code: "0307", label: "0307 - Nyamasheke", description: "Nyamasheke" },
    { code: "0401", label: "0401 - Rulindo", description: "Rulindo" },
    { code: "0402", label: "0402 - Gakenke", description: "Gakenke" },
    { code: "0403", label: "0403 - Musanze", description: "Musanze" },
    { code: "0404", label: "0404 - Burera", description: "Burera" },
    { code: "0405", label: "0405 - Gicumbi", description: "Gicumbi" },
    { code: "0501", label: "0501 - Rwamagana", description: "Rwamagana" },
    { code: "0502", label: "0502 - Nyagatare", description: "Nyagatare" },
    { code: "0503", label: "0503 - Gatsibo", description: "Gatsibo" },
    { code: "0504", label: "0504 - Kayonza", description: "Kayonza" },
    { code: "0505", label: "0505 - Kirehe", description: "Kirehe" },
    { code: "0506", label: "0506 - Ngoma", description: "Ngoma" },
    { code: "0507", label: "0507 - Bugesera", description: "Bugesera" },
];

export const BRANCH_STATUS_OPTIONS: LookupOption[] = [
    { code: "ACTIVE", label: "ACTIVE - Operational", description: "Operational" },
    { code: "INACTIVE", label: "INACTIVE - Suspended / Closed", description: "Suspended / Inactive" },
    { code: "UNDER_MAINTENANCE", label: "UNDER_MAINTENANCE - Temporary Maintenance", description: "Under Maintenance" },
    { code: "CLOSED", label: "CLOSED - Permanently Closed", description: "Permanently Closed" },
];

export const INSTITUTION_STATUS_OPTIONS: LookupOption[] = [
    { code: "ACTIVE", label: "ACTIVE - Active & Licensed", description: "Active" },
    { code: "INACTIVE", label: "INACTIVE - Inactive", description: "Inactive" },
    { code: "SUSPENDED", label: "SUSPENDED - Suspended / Under Review", description: "Suspended" },
];

// database_schemas/csv/account_type.csv & canonical codes
export const ACCOUNT_TYPE_OPTIONS: LookupOption[] = [
    { code: "SAVINGS", label: "SAVINGS - Savings Account", description: "Savings Account" },
    { code: "CURRENT", label: "CURRENT - Current / Checking Account", description: "Current Account" },
    { code: "FIXED_DEPOSIT", label: "FIXED_DEPOSIT - Term / Fixed Deposit", description: "Fixed Deposit" },
    { code: "CALL_DEPOSIT", label: "CALL_DEPOSIT - Call Deposit Account", description: "Call Deposit" },
    { code: "LOAN", label: "LOAN - Loan Account", description: "Loan Account" },
    { code: "OVERDRAFT", label: "OVERDRAFT - Overdraft Facility", description: "Overdraft Account" },
    { code: "WALLET", label: "WALLET - Mobile / Digital Wallet", description: "Mobile Wallet" },
    { code: "INVESTMENT", label: "INVESTMENT - Investment Account", description: "Investment Account" },
    { code: "TRUSTAC", label: "TRUSTAC - Trust Account", description: "Trust Account" },
    { code: "SED", label: "SED - Security Deposit Account", description: "Security Deposit Account" },
    { code: "GL", label: "GL - General Ledger Linked", description: "General Ledger" },
    { code: "INTERNAL", label: "INTERNAL - Internal Stakeholder / Office Account", description: "Internal Account" },
];

// database_schemas/csv/Account_Status.csv & canonical codes
export const ACCOUNT_STATUS_OPTIONS_MAP: LookupOption[] = [
    { code: "0", label: "0 - Active", description: "Active" },
    { code: "1", label: "1 - Inactive", description: "Inactive" },
    { code: "2", label: "2 - Closed", description: "Closed" },
    { code: "3", label: "3 - Dormant", description: "Dormant" },
    { code: "4", label: "4 - Expired", description: "Expired" },
    { code: "5", label: "5 - Matured", description: "Matured" },
    { code: "9", label: "9 - Deleted", description: "Deleted" },
];

export const ACCOUNT_USER_EDITABLE_STATUS_OPTIONS = ACCOUNT_STATUS_OPTIONS_MAP.filter(
    (status) => !["1", "3", "4", "5"].includes(status.code),
);

// database_schemas/csv/Account_Ownership.csv
export const ACCOUNT_OWNERSHIP_OPTIONS: LookupOption[] = [
    { code: "O", label: "O - Individual or Corporate Single Owner", description: "Individual or Corporate" },
    { code: "J", label: "J - Joint Application / Multi-Owner", description: "Joint Application" },
    { code: "S", label: "S - Sole Proprietorship (Owner = Account Owner)", description: "Sole proprietorship in which the owner is account owner" },
    { code: "P", label: "P - Partnership", description: "By one of the partners" },
    { code: "G", label: "G - Group / Association Owners", description: "Group Owners" },
];

// database_schemas/db_load_lookups.sql (ACCOUNT_HOLDER_ROLE)
export const ACCOUNT_HOLDER_ROLE_OPTIONS: LookupOption[] = [
    { code: "PRIMARY", label: "PRIMARY - Primary Account Holder", description: "Primary Holder" },
    { code: "JOINT", label: "JOINT - Joint Account Holder", description: "Joint Holder" },
    { code: "AUTHORIZED", label: "AUTHORIZED - Authorized Signatory / Operator", description: "Authorized Signatory" },
    { code: "BENEFICIARY", label: "BENEFICIARY - Designated Beneficiary", description: "Beneficiary" },
    { code: "GUARDIAN", label: "GUARDIAN - Legal Guardian / Custodian", description: "Guardian" },
    { code: "POWER_OF_ATTORNEY", label: "POWER_OF_ATTORNEY - Power of Attorney", description: "Power of Attorney" },
];

// database_schemas/db_load_lookups.sql (ACCOUNT_LIMIT_TYPE)
export const ACCOUNT_LIMIT_TYPE_OPTIONS: LookupOption[] = [
    { code: "WITHDRAWAL", label: "WITHDRAWAL - Cash Withdrawal Limit", description: "Withdrawal Limit" },
    { code: "TRANSFER", label: "TRANSFER - Fund Transfer Limit", description: "Transfer Limit" },
    { code: "POS", label: "POS - Point of Sale (POS) Limit", description: "POS Transaction Limit" },
    { code: "ATM", label: "ATM - ATM Cash Limit", description: "ATM Transaction Limit" },
    { code: "ONLINE", label: "ONLINE - Online / Internet Banking Limit", description: "Online Transaction Limit" },
    { code: "MOBILE", label: "MOBILE - Mobile Banking Limit", description: "Mobile Transaction Limit" },
    { code: "PER_TRANSACTION", label: "PER_TRANSACTION - Single Transaction Cap", description: "Per-Transaction Limit" },
];

// database_schemas/db_load_lookups.sql (ACCOUNT_LIMIT_PERIOD)
export const ACCOUNT_LIMIT_PERIOD_OPTIONS: LookupOption[] = [
    { code: "PER_TXN", label: "PER_TXN - Per Transaction", description: "Per Transaction" },
    { code: "DAILY", label: "DAILY - Daily (24h)", description: "Daily" },
    { code: "WEEKLY", label: "WEEKLY - Weekly (7 Days)", description: "Weekly" },
    { code: "MONTHLY", label: "MONTHLY - Monthly (30 Days)", description: "Monthly" },
    { code: "QUARTERLY", label: "QUARTERLY - Quarterly", description: "Quarterly" },
    { code: "ANNUAL", label: "ANNUAL - Annual / Yearly", description: "Annual" },
];

// Quick Lookup Helpers
export const getSalutationLabel = (code?: string | null): string =>
    SALUTATION_OPTIONS.find((s) => s.code === code)?.label || code || "—";

export const getMaritalStatusLabel = (code?: string | null): string =>
    MARITAL_STATUS_OPTIONS.find((m) => m.code === code)?.label || code || "—";

export const getGenderLabel = (code?: string | null): string =>
    GENDER_OPTIONS.find((g) => g.code === code)?.label || code || "—";

export const getFatcaStatusLabel = (code?: string | null): string =>
    FATCA_STATUS_OPTIONS.find((f) => f.code === code)?.label || code || "—";

export const getClientTypeLabel = (code?: string | null): string =>
    CLIENT_TYPE_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getClientStatusLabel = (code?: string | null): string => {
    if (!code) return "—";
    const statusMap: Record<string, string> = {
        "0": "0 - Active",
        "1": "1 - Inactive",
        "2": "2 - Closed",
        "3": "3 - Dormant",
        "9": "9 - Blacklisted",
        "ACTIVE": "0 - Active",
        "INACTIVE": "1 - Inactive",
        "CLOSED": "2 - Closed",
        "DORMANT": "3 - Dormant",
        "BLACKLISTED": "9 - Blacklisted",
        "PENDING_APPROVAL": "Pending Approval",
        "PENDING": "Pending",
        "REJECTED": "Rejected",
    };
    return statusMap[code] || CLIENT_STATUS_OPTIONS.find((c) => c.code === code)?.label || code;
};

export const getKycStatusLabel = (code?: string | null): string =>
    KYC_STATUS_OPTIONS.find((k) => k.code === code)?.label || code || "—";

export const getLegalStatusLabel = (code?: string | null): string =>
    LEGAL_STATUS_OPTIONS.find((l) => l.code === code)?.label || code || "—";

export const getEconomicSectorLabel = (code?: string | null): string =>
    ECONOMIC_SECTOR_OPTIONS.find((e) => e.code === code)?.label || code || "—";

export const getIncomeFrequencyLabel = (code?: string | null): string =>
    INCOME_FREQUENCY_OPTIONS.find((i) => i.code === code)?.label || code || "—";

export const getBranchCategoryLabel = (code?: string | null): string =>
    BRANCH_CATEGORY_OPTIONS.find((b) => b.code === code)?.label || code || "—";

export const getSubBranchFlagLabel = (code?: string | null): string =>
    SUB_BRANCH_FLAG_OPTIONS.find((s) => s.code === code)?.label || code || "—";

export const getProvinceLabel = (code?: string | null): string =>
    PROVINCE_OPTIONS.find((p) => p.code === code)?.label || code || "—";

export const getDistrictLabel = (code?: string | null): string =>
    DISTRICT_OPTIONS.find((d) => d.code === code)?.label || code || "—";

export const getAccountTypeLabel = (code?: string | null): string =>
    ACCOUNT_TYPE_OPTIONS.find((a) => a.code === code)?.label || code || "—";

export const getAccountStatusLabel = (code?: string | null): string => {
    if (!code) return "—";
    const statusMap: Record<string, string> = {
        "0": "0 - Active",
        "1": "1 - Inactive",
        "2": "2 - Closed",
        "3": "3 - Dormant",
        "4": "4 - Expired",
        "5": "5 - Matured",
        "9": "9 - Deleted",
        "ACTIVE": "0 - Active",
        "INACTIVE": "1 - Inactive",
        "CLOSED": "2 - Closed",
        "DORMANT": "3 - Dormant",
        "EXPIRED": "4 - Expired",
        "MATURED": "5 - Matured",
        "DELETED": "9 - Deleted",
        "PENDING_APPROVAL": "Pending Approval",
        "PENDING": "Pending",
        "FROZEN": "Frozen",
        "REJECTED": "Rejected",
    };
    return statusMap[code] || ACCOUNT_STATUS_OPTIONS_MAP.find((a) => a.code === code)?.label || code;
};

export const getHolderRoleLabel = (code?: string | null): string =>
    ACCOUNT_HOLDER_ROLE_OPTIONS.find((h) => h.code === code)?.label || code || "—";

export const getLimitTypeLabel = (code?: string | null): string =>
    ACCOUNT_LIMIT_TYPE_OPTIONS.find((l) => l.code === code)?.label || code || "—";

export const getLimitPeriodLabel = (code?: string | null): string =>
    ACCOUNT_LIMIT_PERIOD_OPTIONS.find((p) => p.code === code)?.label || code || "—";

// ============================================================
// SAVINGS & DEPOSITS MODULE LOOKUPS
// ============================================================

// database_schemas/db_load_lookups.sql (DEPOSIT_PRODUCT_TYPE)
export const DEPOSIT_PRODUCT_TYPE_OPTIONS: LookupOption[] = [
    { code: "SAVINGS", label: "SAVINGS - Standard Savings Account", description: "Savings Account" },
    { code: "CURRENT", label: "CURRENT - Current / Checking Account", description: "Current Account" },
    { code: "FIXED_DEPOSIT", label: "FIXED_DEPOSIT - Term / Fixed Deposit Certificate", description: "Fixed Deposit" },
    { code: "CALL_DEPOSIT", label: "CALL_DEPOSIT - Call / High-Yield Demand Deposit", description: "Call Deposit" },
    { code: "RECURRING", label: "RECURRING - Recurring Savings Plan", description: "Recurring Deposit" },
    { code: "TERM_DEPOSIT", label: "TERM_DEPOSIT - Structured Term Deposit", description: "Term Deposit" },
    { code: "NOTICE", label: "NOTICE - Notice Account (e.g., 30/60/90 Days)", description: "Notice Account" },
    { code: "YOUTH", label: "YOUTH - Youth / Minor Savings Account", description: "Youth / Minor Account" },
    { code: "SENIOR", label: "SENIOR - Senior Citizen Premium Savings", description: "Senior Citizen Account" },
    { code: "CORPORATE", label: "CORPORATE - Corporate Treasury Deposit", description: "Corporate Deposit" },
];

// database_schemas/db_load_lookups.sql (FIXED_DEPOSIT_STATUS)
export const FIXED_DEPOSIT_STATUS_OPTIONS: LookupOption[] = [
    { code: "ACTIVE", label: "ACTIVE - Active & Running", description: "Active" },
    { code: "PENDING", label: "PENDING - Pending Booking / Approval", description: "Pending Booking" },
    { code: "MATURED", label: "MATURED - Matured (Pending Payout/Renewal)", description: "Matured" },
    { code: "PENDING_RENEWAL", label: "PENDING_RENEWAL - Pending Renewal", description: "Pending Renewal" },
    { code: "ROLLED_OVER", label: "ROLLED_OVER - Rolled Over into New Term", description: "Rolled Over" },
    { code: "PREMATURE_CLOSED", label: "PREMATURE_CLOSED - Prematurely Liquidated", description: "Prematurely Closed" },
    { code: "CLOSED", label: "CLOSED - Liquidated & Closed", description: "Closed" },
    { code: "CANCELLED", label: "CANCELLED - Cancelled", description: "Cancelled" },
];

// database_schemas/db_load_lookups.sql (MATURITY_INSTRUCTION)
export const MATURITY_INSTRUCTION_OPTIONS: LookupOption[] = [
    { code: "CREDIT_TO_ACCOUNT", label: "CREDIT_TO_ACCOUNT - Transfer Principal + Interest to Account", description: "Credit Principal + Interest to Source Account" },
    { code: "AUTO_RENEW_ALL", label: "AUTO_RENEW_ALL - Reinvest Principal + Accrued Interest (Compounded Rollover)", description: "Auto Renew Principal + Interest" },
    { code: "AUTO_RENEW_PRINCIPAL", label: "AUTO_RENEW_PRINCIPAL - Renew Principal Only (Payout Interest to Account)", description: "Auto Renew Principal, Payout Interest" },
    { code: "PAY_BY_CHEQUE", label: "PAY_BY_CHEQUE - Issue Cashier Cheque / Draft", description: "Issue Banker's Cheque" },
];

// database_schemas/db_load_lookups.sql (DEPOSIT_WITHDRAWAL_TYPE)
export const DEPOSIT_WITHDRAWAL_TYPE_OPTIONS: LookupOption[] = [
    { code: "MATURITY", label: "MATURITY - Scheduled Maturity Payout", description: "Maturity Payout" },
    { code: "PREMATURE", label: "PREMATURE - Premature Liquidation (Early Exit)", description: "Premature Withdrawal" },
    { code: "PARTIAL", label: "PARTIAL - Partial Withdrawal", description: "Partial Withdrawal" },
    { code: "ROLLOVER_PAYOUT", label: "ROLLOVER_PAYOUT - Rollover Adjustment Payout", description: "Rollover Payout" },
    { code: "LEGAL_HOLD", label: "LEGAL_HOLD - Court / Legal Order Liquidation", description: "Legal / Court Order" },
];

// Compounding Frequencies
export const INTEREST_COMPOUNDING_FREQUENCY_OPTIONS: LookupOption[] = [
    { code: "DAILY", label: "DAILY - Daily Compounding", description: "Daily" },
    { code: "MONTHLY", label: "MONTHLY - Monthly Compounding", description: "Monthly" },
    { code: "QUARTERLY", label: "QUARTERLY - Quarterly Compounding", description: "Quarterly" },
    { code: "ANNUAL", label: "ANNUAL - Annual / Maturity Compounding", description: "Annual" },
];

// Interest Calculation Methods
export const INTEREST_METHOD_OPTIONS: LookupOption[] = [
    { code: "SIMPLE", label: "SIMPLE - Simple Interest (Flat Rate)", description: "Simple Interest" },
    { code: "COMPOUND", label: "COMPOUND - Compounded Interest", description: "Compound Interest" },
    { code: "TIERED", label: "TIERED - Tiered Balance Rate", description: "Tiered Balance Rate" },
];

// Quick Helper Functions
export const getDepositProductTypeLabel = (code?: string | null): string =>
    DEPOSIT_PRODUCT_TYPE_OPTIONS.find((d) => d.code === code)?.label || code || "—";

export const getFixedDepositStatusLabel = (code?: string | null): string =>
    FIXED_DEPOSIT_STATUS_OPTIONS.find((f) => f.code === code)?.label || code || "—";

export const getMaturityInstructionLabel = (code?: string | null): string =>
    MATURITY_INSTRUCTION_OPTIONS.find((m) => m.code === code)?.label || code || "—";

export const getDepositWithdrawalTypeLabel = (code?: string | null): string =>
    DEPOSIT_WITHDRAWAL_TYPE_OPTIONS.find((w) => w.code === code)?.label || code || "—";

// ============================================================
// GENERAL LEDGER & ACCOUNTING LOOKUPS
// ============================================================

// GL Account Categories
export const GL_ACCOUNT_CATEGORY_OPTIONS: LookupOption[] = [
    { code: "ASSET", label: "ASSET - Assets (Resources Owned)", description: "Asset" },
    { code: "LIABILITY", label: "LIABILITY - Liabilities (Obligations Owed)", description: "Liability" },
    { code: "EQUITY", label: "EQUITY - Equity & Capital Reserves", description: "Equity" },
    { code: "REVENUE", label: "REVENUE - Revenue & Interest / Fee Income", description: "Revenue / Income" },
    { code: "EXPENSE", label: "EXPENSE - Expenses & Financial / Operating Costs", description: "Expense" },
];

// GL Account Types
export const GL_ACCOUNT_TYPE_OPTIONS: LookupOption[] = [
    { code: "CURRENT_ASSET", label: "CURRENT_ASSET - Current Asset (Cash, Central Bank, Loans)", description: "Current Asset" },
    { code: "NON_CURRENT_ASSET", label: "NON_CURRENT_ASSET - Non-Current Asset (Fixed Assets, Property)", description: "Non-Current Asset" },
    { code: "CURRENT_LIABILITY", label: "CURRENT_LIABILITY - Current Liability (Customer Deposits, Payables)", description: "Current Liability" },
    { code: "NON_CURRENT_LIABILITY", label: "NON_CURRENT_LIABILITY - Non-Current Liability (Long-Term Borrowings)", description: "Non-Current Liability" },
    { code: "EQUITY", label: "EQUITY - Share Capital & Reserves", description: "Equity" },
    { code: "OPERATING_REVENUE", label: "OPERATING_REVENUE - Operating Revenue (Loan Interest, Service Fees)", description: "Operating Revenue" },
    { code: "NON_OPERATING_REVENUE", label: "NON_OPERATING_REVENUE - Non-Operating Revenue (FX Gains, Sundry)", description: "Non-Operating Revenue" },
    { code: "OPERATING_EXPENSE", label: "OPERATING_EXPENSE - Operating Expense (Staff, IT, Rent, Utilities)", description: "Operating Expense" },
    { code: "NON_OPERATING_EXPENSE", label: "NON_OPERATING_EXPENSE - Non-Operating Expense (Depreciation, Provisions)", description: "Non-Operating Expense" },
    { code: "CONTRA", label: "CONTRA - Contra Account (Accumulated Depreciation, Provisions)", description: "Contra Account" },
];

// Debit / Credit Normal Balance
export const DR_CR_OPTIONS: LookupOption[] = [
    { code: "DEBIT", label: "DEBIT - Normal Debit Balance (Assets, Expenses)", description: "Debit" },
    { code: "CREDIT", label: "CREDIT - Normal Credit Balance (Liabilities, Equity, Revenue)", description: "Credit" },
];

// Accounting Period Statuses
export const ACCOUNTING_PERIOD_STATUS_OPTIONS: LookupOption[] = [
    { code: "OPEN", label: "OPEN - Open for Posting", description: "Open" },
    { code: "CLOSING", label: "CLOSING - Period Close in Progress", description: "Closing" },
    { code: "CLOSED", label: "CLOSED - Closed & Snapshotted", description: "Closed" },
    { code: "LOCKED", label: "LOCKED - Permanently Locked", description: "Locked" },
    { code: "FUTURE", label: "FUTURE - Future Period (Not Yet Open)", description: "Future" },
];

// Journal Entry Statuses
export const JOURNAL_ENTRY_STATUS_OPTIONS: LookupOption[] = [
    { code: "DRAFT", label: "DRAFT - Draft (Unposted)", description: "Draft" },
    { code: "PENDING", label: "PENDING - Pending Approval", description: "Pending Approval" },
    { code: "APPROVED", label: "APPROVED - Approved (Ready to Post)", description: "Approved" },
    { code: "POSTED", label: "POSTED - Posted to General Ledger", description: "Posted" },
    { code: "REVERSED", label: "REVERSED - Reversed via Reversing Entry", description: "Reversed" },
    { code: "REJECTED", label: "REJECTED - Rejected", description: "Rejected" },
    { code: "CANCELLED", label: "CANCELLED - Cancelled", description: "Cancelled" },
];

// GL CBS Module Usage Mapping
export const GL_USAGE_TYPE_OPTIONS: LookupOption[] = [
    { code: "ACCOUNT", label: "ACCOUNT - Customer Accounts (Current / Demand / Wallet)", description: "Customer Current, Demand & Digital Wallet Accounts" },
    { code: "DEPOSIT_PRODUCT", label: "DEPOSIT_PRODUCT - Deposit Products (Savings / Term / Notice)", description: "Deposit & Savings Products (Savings, Fixed Term, Recurring)" },
    { code: "LOAN_PRODUCT", label: "LOAN_PRODUCT - Loan Products & Lending Portfolio Asset", description: "Customer Loans & Credit Principal Portfolio" },
    { code: "TELLER", label: "TELLER - Teller Cash Drawers, Tills & Branch Vaults", description: "Teller Vaults, Tills & Physical Cash" },
    { code: "FEES_CHARGES", label: "FEES_CHARGES - Fee, Commission & Charge Revenue", description: "Account Ledger Fees, Commission & Transaction Charges" },
    { code: "INTEREST_INCOME", label: "INTEREST_INCOME - Loan & Credit Interest Income", description: "Interest Income Accrued & Received on Loans" },
    { code: "INTEREST_EXPENSE", label: "INTEREST_EXPENSE - Deposit & Savings Interest Expense", description: "Interest Expense Payable to Depositors" },
    { code: "RECONCILIATION", label: "RECONCILIATION - Settlement, Clearing & Suspense", description: "Central Bank (BNR), Correspondent Banks & Clearing" },
    { code: "TAX_REGULATORY", label: "TAX_REGULATORY - Tax & Regulatory Withholding", description: "Withholding Taxes & Regulatory Statutory Funds" },
    { code: "GENERAL", label: "GENERAL - General Ledger, Equity & Operating Admin", description: "General Ledger, Capital, Fixed Assets & Operating Expenses" },
];

// GL Lookup Helpers
export const getGLCategoryLabel = (code?: string | null): string =>
    GL_ACCOUNT_CATEGORY_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getGLAccountTypeLabel = (code?: string | null): string =>
    GL_ACCOUNT_TYPE_OPTIONS.find((t) => t.code === code)?.label || code || "—";

export const getNormalBalanceLabel = (code?: string | null): string =>
    DR_CR_OPTIONS.find((d) => d.code === code)?.label || code || "—";

export const getPeriodStatusLabel = (code?: string | null): string =>
    ACCOUNTING_PERIOD_STATUS_OPTIONS.find((p) => p.code === code)?.label || code || "—";

export const getJournalEntryStatusLabel = (code?: string | null): string =>
    JOURNAL_ENTRY_STATUS_OPTIONS.find((j) => j.code === code)?.label || code || "—";

export const getGLUsageLabel = (code?: string | null): string =>
    GL_USAGE_TYPE_OPTIONS.find((u) => u.code === code)?.label || code || "General Ledger";

// ============================================================
// LOANS & CREDIT MODULE LOOKUPS (From database_schemas/csv/)
// ============================================================

// database_schemas/csv/Repayment_Frequency.csv
export const REPAYMENT_FREQUENCY_OPTIONS: LookupOption[] = [
    { code: "MTH", label: "MTH - Monthly", description: "Monthly" },
    { code: "DLY", label: "DLY - Daily", description: "Daily" },
    { code: "WKY", label: "WKY - Weekly", description: "Weekly" },
    { code: "FNY", label: "FNY - Fortnightly / Bi-Weekly", description: "Fortnightly" },
    { code: "QTR", label: "QTR - Quarterly", description: "Quarterly" },
    { code: "HYR", label: "HYR - Half-Yearly (Semi-Annual)", description: "Half-Yearly" },
    { code: "ANN", label: "ANN - Annually", description: "Annually" },
    { code: "BUL", label: "BUL - Bullet (Lump Sum on Maturity)", description: "Bullet (one lump sum upon maturity)" },
    { code: "REV", label: "REV - Revolving Credit", description: "Revolving (revolving credit, trade, forex)" },
    { code: "ODD", label: "ODD - On Demand", description: "On Demand" },
    { code: "IDF", label: "IDF - Indefinite (Overdraft)", description: "Indefinite (eg. for overdraft)" },
    { code: "IRR", label: "IRR - Irregular Schedule", description: "Irregular Schedule" },
    { code: "NA", label: "NA - Not Applicable", description: "Not Applicable" },
];

// database_schemas/csv/Collateral_Type.csv
export const COLLATERAL_TYPE_OPTIONS: LookupOption[] = [
    { code: "CA1", label: "CA1 - Cash / Compulsory Savings", description: "Cash and Cash Equivalents" },
    { code: "CA2", label: "CA2 - Bank Accounts", description: "Bank accounts" },
    { code: "CA3", label: "CA3 - Gold & Precious Metals", description: "Gold" },
    { code: "CA4", label: "CA4 - Promissory Note", description: "Promissory Note" },
    { code: "CA5", label: "CA5 - Bill of Exchange", description: "Bill of Exchange" },
    { code: "CA6", label: "CA6 - Certificate of Deposit", description: "Certificate of Deposit" },
    { code: "FG1", label: "FG1 - Debt Securities (Gov/BNR)", description: "Debt Securities [Issued by Government or BNR]" },
    { code: "FG2", label: "FG2 - Debt Securities (Other)", description: "Debt Securities [Issued by Others]" },
    { code: "FG7", label: "FG7 - Quoted Shares / Equities", description: "Quoted shares/Equities" },
    { code: "FG11", label: "FG11 - Sovereign / Government Guarantee", description: "Sovereign/Government financial guarantee" },
    { code: "FG12", label: "FG12 - Local Bank Financial Guarantee", description: "Local Bank financial guarantee" },
    { code: "FG14", label: "FG14 - Parent / Corporate Guarantee", description: "Parent/Corporate guarantee" },
    { code: "IMA1", label: "IMA1 - Commercial Properties / Real Estate", description: "Commercial properties" },
    { code: "IMA2", label: "IMA2 - Residential Properties / Land Title", description: "Residential properties" },
    { code: "IMA3", label: "IMA3 - Bare Land", description: "Land" },
    { code: "MA1", label: "MA1 - Automobiles / Motor Vehicles", description: "Automobiles/Motor vehicles" },
    { code: "MA3", label: "MA3 - Plant, Machinery & Heavy Equipment", description: "Plant and machinery" },
    { code: "MA6", label: "MA6 - Livestock & Agricultural Crops", description: "Livestock and crops" },
    { code: "MA7", label: "MA7 - Tools & Electronic Devices", description: "Tools and electronic devices" },
    { code: "MA8", label: "MA8 - Rental Incomes & Tenancy Rights", description: "Rental incomes & tenancy rights" },
    { code: "IIA1", label: "IIA1 - Invoice Discounting / Receivables", description: "Invoice discounting-Future payments" },
    { code: "IIA2", label: "IIA2 - Inventory & Stocks Charging", description: "Charging assets (inventory, stocks)" },
    { code: "OA4", label: "OA4 - Personal Guarantee / Non-Legal", description: "Non-legal/personal guarantee" },
    { code: "OA6", label: "OA6 - Other Collateral Assets", description: "Other assets" },
];

// database_schemas/csv/Credit_Category.csv
export const CREDIT_CATEGORY_OPTIONS: LookupOption[] = [
    { code: "10", label: "10 - Cash Advance", description: "Cash Advance" },
    { code: "11", label: "11 - Working Capital Credit", description: "Working Capital Credit" },
    { code: "15", label: "15 - Digital Loan", description: "Digital loan" },
    { code: "20", label: "20 - Inventory Credit", description: "Inventory Credit" },
    { code: "21", label: "21 - Discount Facility", description: "Discount Facility" },
    { code: "22", label: "22 - Bridging Credit", description: "Bridging Credit" },
    { code: "34", label: "34 - Season Credit (Agri)", description: "Season Credit" },
    { code: "40", label: "40 - Personal Loan", description: "Personal Loan" },
    { code: "50", label: "50 - Vehicle Loan", description: "Vehicle Loan" },
    { code: "60", label: "60 - Residential Mortgage Loans", description: "Residential Mortgage Loans" },
    { code: "64", label: "64 - Commercial Mortgages / Real Estate", description: "Commercial Mortgages/Real Estate Leasing" },
    { code: "68", label: "68 - Leasing", description: "Leasing" },
    { code: "70", label: "70 - Fixed-Asset Loan", description: "Fixed-Asset Loan" },
    { code: "71", label: "71 - Equipment Loans", description: "Equipment Loans" },
    { code: "72", label: "72 - Other Cash Loans", description: "Other cash loans" },
    { code: "80", label: "80 - Documentary Credit", description: "Documentary Credit" },
    { code: "83", label: "83 - Guarantee", description: "Guarantee" },
];

// database_schemas/csv/Credit_Nature.csv
export const CREDIT_NATURE_OPTIONS: LookupOption[] = [
    { code: "11", label: "11 - Current Account Credit", description: "Current Account Credit" },
    { code: "12", label: "12 - Discounts Facilities", description: "Discounts Facilities" },
    { code: "13", label: "13 - Other Short Term Loans", description: "Other Short Term Loans" },
    { code: "21", label: "21 - Housing Loans For Medium Term", description: "Housing Loans For Medium Term" },
    { code: "22", label: "22 - Medium Term Utility Vehicles", description: "Medium Term Utility Vehicles" },
    { code: "23", label: "23 - Other Equipment In Medium Term", description: "Other Equipment In Medium Term" },
    { code: "24", label: "24 - Other Loans For Medium Term", description: "Other Loans For Medium Term" },
    { code: "31", label: "31 - Long Term Housing Loans", description: "Long Term Housing Loans" },
    { code: "32", label: "32 - Long Term Equipment Loans", description: "Long Term Equipment Loans" },
    { code: "33", label: "33 - Other Long Term Loans", description: "Other Long Term Loans" },
    { code: "41", label: "41 - Letter Of Credit", description: "Letter Of Credit" },
    { code: "42", label: "42 - Endorsements & Guarantees", description: "Endorsements,Guarantees,Acceptances" },
    { code: "9999", label: "9999 - Not Applicable", description: "Not Applicable" },
];

// database_schemas/csv/Performance_Class.csv
export const PERFORMANCE_CLASS_OPTIONS: LookupOption[] = [
    { code: "NL", label: "NL - Normal Loans (Standard Performing)", description: "Normal loans" },
    { code: "WL", label: "WL - Watch Loans (Special Mention)", description: "Watch loans" },
    { code: "SL", label: "SL - Substandard Loans (Overdue 90-180d)", description: "Substandards loans" },
    { code: "DL", label: "DL - Doubtful Loans (Overdue 180-360d)", description: "Doubtful loans" },
    { code: "LL", label: "LL - Loss Loans (Overdue >360d / Default)", description: "Loss loans" },
    { code: "WO", label: "WO - Written Off", description: "Written Off" },
];

// database_schemas/csv/Contract_Status.csv
export const CONTRACT_STATUS_OPTIONS: LookupOption[] = [
    { code: "0", label: "0 - Active (Outstanding Balance)", description: "Active" },
    { code: "1", label: "1 - Pre-Matured (Early Settled)", description: "Pre-Matured" },
    { code: "2", label: "2 - Matured (Fully Paid at/after Tenor)", description: "Matured" },
    { code: "3", label: "3 - Applied", description: "Applied" },
    { code: "4", label: "4 - Rejected", description: "Rejected" },
    { code: "6", label: "6 - Write-Off (Charged-Off)", description: "Writeoff" },
];

// database_schemas/csv/transaction_channel.csv
export const TRANSACTION_CHANNEL_OPTIONS: LookupOption[] = [
    { code: "PBI", label: "PBI - Paper Based Instruments / Teller Counter", description: "Paper Based Instruments or Teller" },
    { code: "ATM", label: "ATM - Automated Teller Machine", description: "Automated Teller Machine" },
    { code: "POS", label: "POS - Point of Sale Terminal", description: "Point of Sales" },
    { code: "IB", label: "IB - Internet Banking Portal", description: "Internet Banking" },
    { code: "MB", label: "MB - Mobile Banking Application", description: "Mobile Banking" },
    { code: "MM", label: "MM - Mobile Money Integration (MoMo/Airtel)", description: "Mobile money" },
];

// database_schemas/csv/transaction_type.csv
export const TRANSACTION_TYPE_OPTIONS: LookupOption[] = [
    { code: "C", label: "C - Cash Transaction", description: "Cash" },
    { code: "T", label: "T - Fund Transfer", description: "Transfer" },
    { code: "O", label: "O - Clearing / Interbank Settlement", description: "Clearing" },
    { code: "NA", label: "NA - Not Applicable", description: "Not Applicable" },
];

// Loan Interest Calculation Methods
export const LOAN_INTEREST_METHOD_OPTIONS: LookupOption[] = [
    { code: "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL", label: "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL - Degressive Variable Daily Accrual", description: "Hybrid: Degressive Variable Principal Amortization with Daily Actual/365 Interest Accrual" },
    { code: "DAILY_INTEREST_ACCRUAL", label: "DAILY_INTEREST_ACCRUAL - Daily Accrued Interest (Actual Days / Linear Accrual)", description: "Daily Linear Interest Accrual based on exact elapsed days" },
    { code: "DECLINING_BALANCE", label: "DECLINING_BALANCE - Reducing Balance (Equal Principal)", description: "Equal Principal Amortization" },
    { code: "DEGRESSIVE_VARIABLE", label: "DEGRESSIVE_VARIABLE - Degressive Variable Amortization", description: "Amortissement Dégressif Variable" },
    { code: "AMORTIZED", label: "AMORTIZED - Equal Monthly Annuity (PMT)", description: "Constant Annuity Installment" },
    { code: "FLAT", label: "FLAT - Flat Fixed Rate Interest", description: "Simple Flat Interest" },
];

// Loan Lookup Helpers
export const getRepaymentFrequencyLabel = (code?: string | null): string => {
    if (!code) return "—";
    const mapped: Record<string, string> = {
        "MONTHLY": "MTH - Monthly",
        "DAILY": "DLY - Daily",
        "WEEKLY": "WKY - Weekly",
        "BI_WEEKLY": "FNY - Fortnightly",
        "FORTNIGHTLY": "FNY - Fortnightly",
        "QUARTERLY": "QTR - Quarterly",
        "HALF_YEARLY": "HYR - Half-Yearly",
        "ANNUALLY": "ANN - Annually",
        "BULLET": "BUL - Bullet",
    };
    return mapped[code] || REPAYMENT_FREQUENCY_OPTIONS.find((r) => r.code === code)?.label || code;
};

export const getCollateralTypeLabel = (code?: string | null): string =>
    COLLATERAL_TYPE_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getCreditCategoryLabel = (code?: string | null): string =>
    CREDIT_CATEGORY_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getCreditNatureLabel = (code?: string | null): string =>
    CREDIT_NATURE_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getPerformanceClassLabel = (code?: string | null): string =>
    PERFORMANCE_CLASS_OPTIONS.find((p) => p.code === code)?.label || code || "—";

export const getContractStatusLabel = (code?: string | null): string =>
    CONTRACT_STATUS_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getTransactionChannelLabel = (code?: string | null): string =>
    TRANSACTION_CHANNEL_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getTransactionTypeLabel = (code?: string | null): string =>
    TRANSACTION_TYPE_OPTIONS.find((t) => t.code === code)?.label || code || "—";

export const getInterestMethodLabel = (code?: string | null): string => {
    if (!code) return "—";
    const mapped: Record<string, string> = {
        "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL": "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL - Degressive Variable Daily Accrual",
        "DEGRESSIVE_DAILY_ACCRUAL": "DEGRESSIVE_DAILY_ACCRUAL - Degressive Variable Daily Accrual",
        "DEGRESSIVE_VARIABLE_DAILY": "DEGRESSIVE_VARIABLE_DAILY - Degressive Variable Daily Accrual",
        "DAILY_INTEREST_ACCRUAL": "DAILY_INTEREST_ACCRUAL - Daily Accrued Interest (Actual Days)",
        "DAILY_ACCRUED_INTEREST": "DAILY_ACCRUED_INTEREST - Daily Accrued Interest (Actual Days)",
        "DAILY_ACCRUAL": "DAILY_ACCRUAL - Daily Interest Accrual",
        "SIMPLE_DAILY_INTEREST": "SIMPLE_DAILY_INTEREST - Simple Daily Interest",
        "DECLINING_BALANCE": "DECLINING_BALANCE - Reducing Balance (Equal Principal)",
        "DEGRESSIVE_VARIABLE": "DEGRESSIVE_VARIABLE - Degressive Variable",
        "AMORTIZED": "AMORTIZED - Equal Monthly Annuity (PMT)",
        "FLAT": "FLAT - Flat Fixed Rate Interest",
    };
    return mapped[code] || LOAN_INTEREST_METHOD_OPTIONS.find((m) => m.code === code)?.label || code || "—";
};

// ============================================================
// RELATIONSHIP & FAMILY LOOKUPS (relationship.csv)
// ============================================================
export const RELATIONSHIP_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Spouse", description: "Spouse" },
    { code: "2", label: "2 - Husband", description: "Husband" },
    { code: "3", label: "3 - Wife", description: "Wife" },
    { code: "4", label: "4 - Father", description: "Father" },
    { code: "5", label: "5 - Mother", description: "Mother" },
    { code: "6", label: "6 - Son", description: "Son" },
    { code: "7", label: "7 - Daughter", description: "Daughter" },
    { code: "8", label: "8 - Brother", description: "Brother" },
    { code: "9", label: "9 - Sister", description: "Sister" },
    { code: "10", label: "10 - Grandfather", description: "Grandfather" },
    { code: "11", label: "11 - Grandmother", description: "Grandmother" },
    { code: "12", label: "12 - Grandson", description: "Grandson" },
    { code: "13", label: "13 - Granddaughter", description: "Granddaughter" },
    { code: "14", label: "14 - Uncle", description: "Uncle" },
    { code: "15", label: "15 - Aunt", description: "Aunt" },
    { code: "16", label: "16 - Cousin", description: "Cousin" },
    { code: "17", label: "17 - Nephew", description: "Nephew" },
    { code: "18", label: "18 - Niece", description: "Niece" },
    { code: "19", label: "19 - Father-in-law", description: "Father-in-law" },
    { code: "20", label: "20 - Mother-in-law", description: "Mother-in-law" },
    { code: "21", label: "21 - Brother-in-law", description: "Brother-in-law" },
    { code: "22", label: "22 - Sister-in-law", description: "Sister-in-law" },
    { code: "23", label: "23 - Self", description: "Self" },
    { code: "24", label: "24 - Bank Related Party", description: "Direct or indirect relationship with bank" },
    { code: "25", label: "25 - Non-Related Party", description: "Non Related Party" },
];

// database_schemas/csv/Education.csv
export const EDUCATION_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - PhD / Doctorate", description: "PHD" },
    { code: "2", label: "2 - Master's Degree", description: "Masters" },
    { code: "3", label: "3 - Bachelor's Degree", description: "Bachelors Degree" },
    { code: "4", label: "4 - Diploma (A1 / A2 Level)", description: "Diploma (A2 or A1 level)" },
    { code: "5", label: "5 - Below A2 Level", description: "School attendance below A2 level" },
    { code: "6", label: "6 - High School", description: "High School" },
    { code: "7", label: "7 - Primary School", description: "Primary School" },
    { code: "8", label: "8 - Below Primary", description: "Below Primary" },
];

// database_schemas/csv/Staff_Status.csv
export const STAFF_STATUS_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Active", description: "Active" },
    { code: "2", label: "2 - Suspended", description: "Suspended" },
    { code: "3", label: "3 - Resigned Voluntarily", description: "Resigned Voluntarily" },
    { code: "4", label: "4 - Terminated", description: "Terminated" },
    { code: "5", label: "5 - Retired", description: "Retired" },
    { code: "6", label: "6 - Deceased", description: "Deceased" },
    { code: "7", label: "7 - Probation", description: "Probation" },
    { code: "8", label: "8 - End of Contract", description: "End of Contract" },
    { code: "9", label: "9 - Disability", description: "Disability" },
    { code: "10", label: "10 - Resigned Under Investigation", description: "Resigned under investigation" },
    { code: "11", label: "11 - Dismissed", description: "Dismissed" },
    { code: "12", label: "12 - Deleted", description: "Deleted" },
];

// database_schemas/csv/Card_Type.csv
export const CARD_TYPE_OPTIONS: LookupOption[] = [
    { code: "DC", label: "DC - Debit Card", description: "Debit Card" },
    { code: "CC", label: "CC - Credit Card", description: "Credit Card" },
    { code: "PC", label: "PC - Prepaid Card", description: "Prepaid Card" },
    { code: "SC", label: "SC - Smart Card", description: "Smart Card" },
    { code: "AC", label: "AC - ATM Only Card", description: "ATM Only Card" },
];

// database_schemas/csv/Residents_Flag.csv
export const RESIDENTS_FLAG_OPTIONS: LookupOption[] = [
    { code: "R", label: "R - Resident", description: "Resident" },
    { code: "NR", label: "NR - Non-Resident", description: "Non - Resident" },
];

// database_schemas/csv/Regime.csv
export const REGIME_OPTIONS: LookupOption[] = [
    { code: "B", label: "B - Imports (Standard)", description: "Imports" },
    { code: "C", label: "C - Imports (Custom)", description: "Imports" },
    { code: "E", label: "E - Exports (Standard)", description: "Exports" },
    { code: "X", label: "X - Exports (Special)", description: "Exports" },
    { code: "R", label: "R - Re-Exports", description: "Re - Exports" },
    { code: "S", label: "S - Temporary Exports (Suspensive)", description: "Temporary Exports(SUSPENSIVE)" },
    { code: "NA", label: "NA - Not Applicable", description: "NOT APPLICABLE" },
];

// database_schemas/csv/Trust_Account_Flag.csv
export const TRUST_ACCOUNT_FLAG_OPTIONS: LookupOption[] = [
    { code: "T", label: "T - Trust Account", description: "Trust Account Flag" },
    { code: "E", label: "E - E-Money Platform", description: "E-Money Platform" },
    { code: "NA", label: "NA - Not Applicable", description: "Not Applicable" },
];

// database_schemas/csv/fx_client_flag.csv
export const FX_CLIENT_FLAG_OPTIONS: LookupOption[] = [
    { code: "F", label: "F - Forex House / Bureau", description: "Forex House" },
    { code: "O", label: "O - Other Client", description: "Other Client" },
];

// database_schemas/csv/Insider_Type.csv
export const INSIDER_TYPE_OPTIONS: LookupOption[] = [
    { code: "1", label: "1 - Associates", description: "Associates" },
    { code: "2", label: "2 - Affiliates", description: "Affiliates" },
    { code: "3", label: "3 - Directors (Board Members)", description: "Directors (Board Members)" },
    { code: "4", label: "4 - Officers / Executives", description: "Officers/Names" },
    { code: "5", label: "5 - Shareholders / Beneficial Owners", description: "Shareholders/Names" },
    { code: "9999", label: "9999 - Not Applicable", description: "Not Applicable" },
];

// database_schemas/csv/Bounce_Cheque_Reason.csv
export const BOUNCE_CHEQUE_REASON_OPTIONS: LookupOption[] = [
    { code: "01", label: "01 - Account Closed", description: "Account Closed" },
    { code: "02", label: "02 - Account Transferred", description: "Account Transferred" },
    { code: "03", label: "03 - Bank Stamp Required", description: "Bank Stamp required" },
    { code: "04", label: "04 - Body and Figures Differ", description: "Body and figures differ" },
    { code: "05", label: "05 - Cannot Trace", description: "Cannot trace" },
    { code: "06", label: "06 - Change Not Initiated", description: "Change not initiated" },
    { code: "07", label: "07 - Clearing Bank Unidentified", description: "Clearing bank unidentified" },
    { code: "08", label: "08 - Counterfeit Item", description: "Counterfeit item" },
    { code: "09", label: "09 - Domicile Incorrect", description: "Domicile incorrect" },
    { code: "10", label: "10 - Domicile Required", description: "Domicile required" },
    { code: "11", label: "11 - Drawer Deceased", description: "Drawer deceased" },
    { code: "12", label: "12 - Forged Endorsement", description: "Forged endorsement" },
    { code: "13", label: "13 - Funds Frozen", description: "Funds frozen" },
    { code: "14", label: "14 - Funds Not Cleared", description: "Funds not cleared" },
    { code: "20", label: "20 - NSF (Non-Sufficient Funds)", description: "NSF(No Sufficient Funds)" },
    { code: "21", label: "21 - Payment Stopped", description: "Payment stopped" },
    { code: "24", label: "24 - Post / Stale Date", description: "Post/stale date" },
    { code: "29", label: "29 - Signature Required", description: "Signature(s) required" },
    { code: "30", label: "30 - Signature Unauthorized", description: "Signature(s) unauthorised" },
];

// Additional Helper Functions
export const getRelationshipLabel = (code?: string | null): string =>
    RELATIONSHIP_OPTIONS.find((r) => r.code === code)?.label || code || "—";

export const getEducationLabel = (code?: string | null): string =>
    EDUCATION_OPTIONS.find((e) => e.code === code)?.label || code || "—";

export const getStaffStatusLabel = (code?: string | null): string =>
    STAFF_STATUS_OPTIONS.find((s) => s.code === code)?.label || code || "—";

export const getCardTypeLabel = (code?: string | null): string =>
    CARD_TYPE_OPTIONS.find((c) => c.code === code)?.label || code || "—";

export const getResidentsFlagLabel = (code?: string | null): string =>
    RESIDENTS_FLAG_OPTIONS.find((r) => r.code === code)?.label || code || "—";

export const getInsiderTypeLabel = (code?: string | null): string =>
    INSIDER_TYPE_OPTIONS.find((i) => i.code === code)?.label || code || "—";

// Loan Repayment Payment Flow (Waterfall Allocation Hierarchy)
export const LOAN_PAYMENT_FLOW_OPTIONS: LookupOption[] = [
    {
        code: "PENALTIES_INTEREST_PRINCIPAL",
        label: "Penalties → Fees → Interest → Principal (Standard Banking Waterfall)",
        description: "Late penalties & charges are cleared first, followed by fees, accrued interest, and principal reduction."
    },
    {
        code: "FEES_PENALTIES_INTEREST_PRINCIPAL",
        label: "Fees → Penalties → Interest → Principal",
        description: "Administration and processing fees cleared first, then late penalties, accrued interest, and principal."
    },
    {
        code: "INTEREST_PRINCIPAL_PENALTIES",
        label: "Interest → Principal → Penalties → Fees (Client Friendly)",
        description: "Accrued interest and monthly principal settled before any penalty charges."
    },
    {
        code: "PRINCIPAL_INTEREST_PENALTIES",
        label: "Principal → Interest → Penalties → Fees (Rapid Principal Reduction)",
        description: "Principal debt is retired first to rapidly minimize outstanding loan exposure."
    }
];

export const getPaymentFlowLabel = (code?: string | null): string =>
    LOAN_PAYMENT_FLOW_OPTIONS.find((p) => p.code === code)?.label || (code ? code.replace(/_/g, " → ") : "Penalties → Fees → Interest → Principal");



